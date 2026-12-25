"""GPT-SoVITS v5 引擎封装 + 切换 + 合成缓存。

关键知识点（TTS_infer_pack/TTS.py）：
- v5 变体（v5turbo / v5dev）每个是一个 `TTS` 实例，vits 权重不同，t2s 都是 s1v3.ckpt；
- `TTS.run()` 返回 `(sample_rate, int16 ndarray)`；
- 换一次模型（s1v3.ckpt 155MB + s2G* 766MB + vocoder 58MB + 底模）在 8GB 卡上**同一时间只驻留一个**；
  切换 = 卸载旧的再加载新的；
- cwd 要进 upstream/（预训练模型路径相对 cwd），upstream 与 upstream/GPT_SoVITS 都要进 sys.path
  （避免 webui/api 相对导入报错），server.py 里已提前加过一次。
"""

from __future__ import annotations

import gc
import os
import sys
import threading
import time
from pathlib import Path

import torch

from .config import REQUIRED_VRAM_MB, Settings, VARIANTS
from .errors import Gsv5Error


_SMI_LOCK = threading.Lock()
_SMI_TTL_S = 2.0
_SMI_CACHE: dict = {"ts": 0.0, "value": None}


def free_vram_mb(*, force: bool = False) -> int | None:
    now = time.monotonic()
    with _SMI_LOCK:
        if not force and _SMI_CACHE["ts"] > 0.0 and (now - _SMI_CACHE["ts"]) < _SMI_TTL_S:
            return _SMI_CACHE["value"]

    value: int | None = None
    try:
        import subprocess

        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=10,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if out.returncode == 0:
            value = int(out.stdout.strip().splitlines()[0])
    except Exception:
        value = None

    if value is None:
        try:
            free, _total = torch.cuda.mem_get_info()
            value = int(free / 1024 / 1024)
        except Exception:
            value = None

    with _SMI_LOCK:
        _SMI_CACHE["ts"] = time.monotonic()
        _SMI_CACHE["value"] = value
    return value


class Gsv5Engine:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.lock = threading.Lock()
        self.loaded_variant: str | None = None
        self.loaded_at: float | None = None
        self.loading_variant: str | None = None
        self.tts_pipeline = None

    def status(self) -> dict:
        return {
            "loaded": self.loaded_variant is not None,
            "variant": self.loaded_variant,
            "loading": self.loading_variant is not None,
            "loading_variant": self.loading_variant,
            "loaded_at": self.loaded_at,
            "required_vram_mb": REQUIRED_VRAM_MB.get(self.loaded_variant) if self.loaded_variant else None,
            "vram_free_mb": free_vram_mb(),
        }

    def ensure_upstream_on_path(self) -> None:
        """sys.path 注入（防多次注入）：坑 69 同源，直接合成也要能 import，指回 warmup 等。"""
        upstream = str(self.settings.upstream_dir)
        gpt_sovits = str(self.settings.upstream_dir / "GPT_SoVITS")
        # 上游 TTS.py / sv.py 在 import 时用 os.getcwd() 拼 GPT_SoVITS 相对路径
        # （BigVGAN、sv 权重、eres2net），cwd 不在 upstream 时 v5 加载会报
        # No module named 'ERes2NetV2'，随后相对权重路径也会失效。
        os.chdir(upstream)
        for path in (upstream, gpt_sovits, os.path.join(gpt_sovits, "eres2net")):
            if path not in sys.path:
                sys.path.insert(0, path)

    def _variant_ready(self, variant: str) -> None:
        if variant not in VARIANTS:
            raise Gsv5Error("BAD_VARIANT", f"未知 v5 变体：{variant}，可选：{'/'.join(VARIANTS)}", status=400)
        ready = self.settings.weights_ready()
        vits_key = f"s2G{variant}.pth"
        if not ready.get(vits_key) or not ready.get("s1v3.ckpt") or not ready.get("vocoder.pth"):
            raise Gsv5Error(
                "WEIGHTS_MISSING",
                f"v5 权重缺失：{variant} 需要的底模未就绪",
                hint="从 HF lj1995/GPT-SoVITS 的 gsv-v5-pretrained 下载，参见阶段 36 文档。",
                status=503,
            )

    def load(self, variant: str) -> dict:
        self._variant_ready(variant)
        with self.lock:
            if self.loaded_variant == variant and self.tts_pipeline is not None:
                return {"loaded": True, "variant": variant, "reused": True}

            device = self.settings.device
            req_mb = REQUIRED_VRAM_MB.get(variant, 3072)
            start_t = time.time()
            self.loading_variant = variant
            try:
                # 切换变体时必须先释放旧模型再做显存准入检查，避免自己占的显存把自己拦住
                if self.tts_pipeline is not None:
                    self._release_locked()

                if device == "cuda" and torch.cuda.is_available():
                    free_mb = free_vram_mb(force=True)
                    if free_mb is not None and free_mb < req_mb:
                        raise Gsv5Error(
                            "VRAM_INSUFFICIENT",
                            f"显存不足：当前空闲 {free_mb} MB，加载 GPT-SoVITS {variant} 需要约 {req_mb} MB。",
                            hint="请关闭其它占显存程序，或卸载其它模型常驻。",
                            status=503,
                        )

                self.ensure_upstream_on_path()
                from TTS_infer_pack.TTS import TTS, TTS_Config

                # 上游 TTS_Config 只接受 dict/str；version 必须是具体变体名（不接受 "custom"），
                # 且必须放在 "custom" 键下，否则会被回落到 v2 默认配置。
                cfg = TTS_Config(
                    {
                        "custom": {
                            "device": device,
                            "is_half": (device == "cuda"),
                            "version": variant,
                            "t2s_weights_path": "GPT_SoVITS/pretrained_models/s1v3.ckpt",
                            "vits_weights_path": self.settings.variant_weights_path(variant),
                            "cnhuhbert_base_path": "GPT_SoVITS/pretrained_models/chinese-hubert-base",
                            "bert_base_path": "GPT_SoVITS/pretrained_models/chinese-roberta-wwm-ext-large",
                        }
                    }
                )
                self.tts_pipeline = TTS(cfg)
                self.loaded_variant = variant
                self.loaded_at = time.time()
            except Gsv5Error:
                self._release_locked()
                raise
            except Exception as e:
                self._release_locked()
                raise Gsv5Error("LOAD_FAILED", f"加载 v5 变体 {variant} 失败：{e}", status=500) from e
            finally:
                self.loading_variant = None

            load_sec = round(time.time() - start_t, 2)
            return {"loaded": True, "variant": variant, "reused": False, "load_sec": load_sec}

    def unload(self) -> dict:
        with self.lock:
            self._release_locked()
            return {"loaded": False, "variant": None}

    def _release_locked(self) -> None:
        self.tts_pipeline = None
        self.loaded_variant = None
        self.loaded_at = None
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    def synthesize(self, payload: dict) -> list[tuple[int, bytes, int]]:
        """合成并返回 (sample_rate, wav_bytes(int16 ndarray)) 分段列表供调用方拼合。"""
        with self.lock:
            if self.tts_pipeline is None:
                raise Gsv5Error("ENGINE_NOT_LOADED", "模型尚未加载", hint="请先调用 POST /v1/warmup。", status=409)

            variant = payload.get("variant") or self.loaded_variant or "v5turbo"
            default_steps = 4 if variant == "v5turbo" else 32
            sample_steps = int(payload.get("sample_steps") or default_steps)

            req = {
                "text": payload.get("text") or "",
                "text_lang": payload.get("text_lang") or "zh",
                "ref_audio_path": payload.get("ref_audio_path") or "",
                "prompt_text": payload.get("prompt_text") or "",
                "prompt_lang": payload.get("prompt_lang") or "zh",
                "sample_steps": sample_steps,
                "speed_factor": float(payload.get("speed_factor") or 1.0),
                "seed": int(payload.get("seed") or -1),
            }

            chunks = []
            for sr, data in self.tts_pipeline.run(req):
                data_bytes = data.tobytes()
                chunks.append((sr, data_bytes, len(data_bytes)))
            return chunks
