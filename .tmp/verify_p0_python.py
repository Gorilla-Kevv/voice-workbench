# -*- coding: utf-8 -*-
"""阶段一 P0 止血专项离线验证（Python 侧：P0-4 / P0-5 / P0-6 / P0-7 / P0-8 / P0-9 / P0-10 / P0-11）。

使用整合包 py3.9 运行，不加载 GPU 模型、不触碰真实 voicelib/ 与 models/。
    GPT-SoVITS-v2pro-20250604/runtime/python.exe .tmp/verify_p0_python.py
"""

from __future__ import annotations

import ast
import importlib.util
import io
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
passed = 0
failed = []


def check(name: str, cond: bool, detail: str = "") -> None:
    global passed
    if cond:
        passed += 1
        print("PASS", name)
    else:
        failed.append((name, detail))
        print("FAIL", name, detail)


def load_module_from(name: str, rel_path: str):
    spec = importlib.util.spec_from_file_location(name, str(ROOT / rel_path))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def ensure_trainer_on_path() -> None:
    trainer_dir = str(ROOT / "trainer")
    if trainer_dir not in sys.path:
        sys.path.insert(0, trainer_dir)


def main() -> None:
    ensure_trainer_on_path()
    tmp_root = Path(tempfile.mkdtemp(prefix="vw-p0-py-"))
    try:
        # ---------------- P0-4: trainer voices.py 损坏拒写 + 外部路径保护 ----------------
        from app.errors import BadRequestError, SovitsError
        from app.sovits.voices import VoiceLibrary

        vlib_dir = tmp_root / "voicelib"
        vlib_dir.mkdir(parents=True, exist_ok=True)
        index_path = vlib_dir / "voices.json"
        lib = VoiceLibrary(vlib_dir)

        # 损坏 JSON 时写入必须抛 VOICELIB_INDEX_CORRUPT 且不覆盖原文件
        corrupt = '[{"id":"half'
        index_path.write_text(corrupt, encoding="utf-8")
        try:
            lib.create(name="x", prompt_text="", prompt_lang="zh", content=b"RIFF", filename="a.wav")
            check("P0-4a voices.py 损坏索引拒写", False, "未抛异常")
        except SovitsError as exc:
            check(
                "P0-4a voices.py 损坏索引拒写",
                exc.code == "VOICELIB_INDEX_CORRUPT"
                and index_path.read_text(encoding="utf-8") == corrupt
                and not (vlib_dir / "voices.json.lock").exists(),
                str(exc),
            )

        # 恢复为空数组，验证外部后缀拦截与 replace_audio 不删外部文件
        index_path.write_text("[]", encoding="utf-8")
        bad_env = tmp_root / ".env"
        bad_env.write_text("KEY=1", encoding="utf-8")
        try:
            lib.create(name="bad", prompt_text="", prompt_lang="zh", external_path=str(bad_env))
            check("P0-4b voices.py 拒绝非音频外部路径", False, "未抛异常")
        except BadRequestError as exc:
            check("P0-4b voices.py 拒绝非音频外部路径", "不支持的音频格式" in str(exc), str(exc))

        ext_wav = tmp_root / "ext_orig.wav"
        ext_wav.write_bytes(b"RIFF-EXT")
        v = lib.create(name="ext", prompt_text="", prompt_lang="zh", external_path=str(ext_wav))
        lib.replace_audio(v.id, b"RIFF-NEW", "new.wav")
        check("P0-4c voices.py replace_audio 保留外部原文件", ext_wav.is_file())

        # ---------------- P0-5: gsv5 全部路由非 async def ----------------
        gsv5_src = (ROOT / "gsv5" / "app" / "api.py").read_text(encoding="utf-8")
        tree = ast.parse(gsv5_src)
        route_nodes = []
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                for dec in node.decorator_list:
                    if isinstance(dec, ast.Call) and isinstance(dec.func, ast.Attribute):
                        if dec.func.attr in ("get", "post", "put", "delete", "patch"):
                            route_nodes.append(node)
        async_routes = [n.name for n in route_nodes if isinstance(n, ast.AsyncFunctionDef)]
        check(
            "P0-5 gsv5 全部路由均为同步 def（不阻塞事件循环）",
            len(route_nodes) == 6 and not async_routes,
            f"routes={len(route_nodes)}, async={async_routes}",
        )

        # ---------------- P0-6: irodori _BUSY_LOCK 单一所有权无双释放 ----------------
        # 静态 + 行为双检：用独立假模块模拟 worker 异常后并发请求 B 拿到锁，请求 A 不得释放 B 的锁
        synth_src = (ROOT / "irodori" / "app" / "synth.py").read_text(encoding="utf-8")
        engine_irodori_src = (ROOT / "irodori" / "app" / "engine.py").read_text(encoding="utf-8")
        check(
            "P0-6a irodori run_synthesis 异常不再在 _run_with_watchdog 外二次 release_busy",
            synth_src.count("engine.release_busy()") == 3
            and 'if error.code != "IRODORI_TIMEOUT":' not in synth_src,
            f"count={synth_src.count('engine.release_busy()')}",
        )
        # 行为验证：真实导入 irodori.app.engine & synth（stub torch/irodori_tts），
        # 确认 worker 抛错后若 B 立刻拿锁，A 重抛异常绝不会释放 B 的锁。
        fake_iro_pkg = types.ModuleType("irodori_app_test")
        fake_iro_pkg.__path__ = [str(ROOT / "irodori" / "app")]
        sys.modules["irodori_app_test"] = fake_iro_pkg
        iro_engine = load_module_from("irodori_app_test.engine", "irodori/app/engine.py")
        iro_synth = load_module_from("irodori_app_test.synth", "irodori/app/synth.py")
        orig_locked = iro_synth._run_synthesis_locked
        b_acquired = threading.Event()
        try:
            def boom(*args, **kwargs):
                raise RuntimeError("boom-in-worker")
            iro_synth._run_synthesis_locked = boom
            assert iro_engine.try_acquire_busy() is True
            try:
                iro_synth._run_with_watchdog(
                    types.SimpleNamespace(timeout_sec=5.0, downgrade_steps=20),
                    types.SimpleNamespace(text="テスト"),
                    {},
                    object(),
                )
            except RuntimeError:
                pass
            # worker 退出后锁应已释放，且可被 B 再次获取
            check("P0-6c irodori worker 异常退出后锁被正确释放一次", iro_engine.try_acquire_busy() is True)
            iro_engine.release_busy()

            # 模拟：worker finally 释放后，B 抢在请求线程重抛前拿到锁
            def boom_then_b_acquires(*args, **kwargs):
                raise RuntimeError("boom-race")
            iro_synth._run_synthesis_locked = boom_then_b_acquires
            orig_rel = iro_engine.release_busy
            def release_and_b_takes():
                orig_rel()
                if not b_acquired.is_set():
                    assert iro_engine.try_acquire_busy() is True
                    b_acquired.set()
            iro_engine.release_busy = release_and_b_takes
            assert orig_rel or True
            assert iro_engine.try_acquire_busy() is True
            try:
                iro_synth._run_with_watchdog(
                    types.SimpleNamespace(timeout_sec=5.0, downgrade_steps=20),
                    types.SimpleNamespace(text="テスト"),
                    {},
                    object(),
                )
            except RuntimeError:
                pass
            # B 持有的锁绝不能被请求 A 解开（因此第三方尝试 acquire 必须返回 False）
            third_party = iro_engine._BUSY_LOCK.acquire(blocking=False)
            check("P0-6d irodori worker 异常时请求线程不误解并发 B 持有的锁", b_acquired.is_set() and not third_party)
            if third_party:
                iro_engine._BUSY_LOCK.release()
            iro_engine.release_busy = orig_rel
            if b_acquired.is_set():
                iro_engine.release_busy()
        finally:
            iro_synth._run_synthesis_locked = orig_locked
        check(
            "P0-6b irodori release_busy 使用 try/except RuntimeError 替代竞态 locked()",
            "except RuntimeError:" in engine_irodori_src and "_BUSY_LOCK.locked()" not in engine_irodori_src,
        )

        # ---------------- P0-7: netease R2T2 worker 异常退出立即唤醒 _pending ----------------
        r2t2_mod = load_module_from("netease_r2t2_test", "netease/app/r2t2.py") if False else None
        # netease/app/r2t2.py 有相对导入 `from .config import Settings`，构造临时父包导入
        fake_pkg = types.ModuleType("netease_app_test")
        fake_pkg.__path__ = [str(ROOT / "netease" / "app")]
        sys.modules["netease_app_test"] = fake_pkg
        cfg_stub = types.ModuleType("netease_app_test.config")
        cfg_stub.Settings = object
        sys.modules["netease_app_test.config"] = cfg_stub
        r2t2_mod = load_module_from("netease_app_test.r2t2", "netease/app/r2t2.py")

        mgr = r2t2_mod.R2T2Manager(settings=types.SimpleNamespace(resolved_r2t2_model="m", resolved_r2t2_python="p", r2t2_backend="transformers"))
        # 模拟一个立刻退出 EOF 的假进程
        class FakeProc:
            def __init__(self):
                self.stdout = io.StringIO("")
                self.stdin = io.StringIO()
                self.pid = 99999
            def poll(self):
                return 137

        mgr._proc = FakeProc()
        wait_ev = threading.Event()
        mgr._pending["req-1"] = wait_ev
        t0 = time.monotonic()
        mgr._read_loop()
        elapsed = time.monotonic() - t0
        res = mgr._results.get("req-1", {})
        check(
            "P0-7 netease R2T2 worker 退出立即唤醒 _pending 并写入 WORKER_EXITED",
            wait_ev.is_set() and res.get("code") == "WORKER_EXITED" and elapsed < 1.0,
            f"set={wait_ev.is_set()}, res={res}, elapsed={elapsed:.3f}s",
        )

        # ---------------- P0-8: training.py run_asr=True 保留 ASR 清单路径 ----------------
        from app.training import TrainEngine

        train_src = (ROOT / "trainer" / "app" / "training.py").read_text(encoding="utf-8")
        check(
            "P0-8 training.py _inline_import 仅在 not request.run_asr 时覆写 train.list",
            "if not request.run_asr:\n                context.list_path = context.dataset_dir / \"train.list\"" in train_src
            or "if not request.run_asr:\r\n                context.list_path = context.dataset_dir / \"train.list\"" in train_src,
        )

        # ---------------- P0-9: RVC LoRA 合并数学正确性（Linear / Conv1d / ConvTranspose1d / weight_norm） ----------------
        import torch
        import torch.nn as nn
        from app.vc import lora

        torch.manual_seed(42)

        def verify_layer(layer: nn.Module, x: torch.Tensor, label: str) -> None:
            wrapper = lora.LoRALayer(layer, lora.LoRAConfig(rank=4, alpha=8.0))
            nn.init.normal_(wrapper.lora_b.weight, std=0.05)
            wrapper.eval()
            with torch.no_grad():
                y_lora = wrapper(x)
                delta = wrapper.merged_weight_delta()
                ok = lora._apply_delta_to_module(wrapper.base, delta, sign=1.0)
                y_merged = wrapper.base(x)
                err = (y_lora - y_merged).abs().max().item()
                lora._apply_delta_to_module(wrapper.base, delta, sign=-1.0)
                y_unmerged = wrapper(x)
                err_un = (y_lora - y_unmerged).abs().max().item()
            check(
                f"P0-9 {label} merge/unmerge 误差 < 1e-4",
                ok and err < 1e-4 and err_un < 1e-4,
                f"ok={ok}, err={err:.6e}, err_un={err_un:.6e}",
            )

        verify_layer(nn.Linear(16, 12, bias=False), torch.randn(2, 16), "Linear")
        verify_layer(nn.Conv1d(16, 12, kernel_size=1, bias=False), torch.randn(2, 16, 10), "Conv1d(k=1)")
        verify_layer(nn.Conv1d(16, 12, kernel_size=5, padding=2, bias=False), torch.randn(2, 16, 10), "Conv1d(k=5)")
        verify_layer(nn.ConvTranspose1d(16, 12, kernel_size=16, stride=4, padding=6, bias=False), torch.randn(2, 16, 8), "ConvTranspose1d(k=16)")

        # export_merged_checkpoint 确实改动权重且兼容奇数中文文件名
        class ToyNet(nn.Module):
            def __init__(self):
                super().__init__()
                self.conv = nn.Conv1d(128, 128, kernel_size=3, padding=1, bias=False)
                self.wn = nn.utils.weight_norm(nn.Conv1d(128, 128, kernel_size=3, padding=1, bias=False))

        toy = ToyNet()
        base_ckpt = {"config": [1], "version": "v2", "f0": 1, "weight": {k: v.clone() for k, v in toy.state_dict().items()}}
        lora.inject_lora(toy, lora.LoRAConfig(rank=4, alpha=8.0, min_dim=64))
        for m in toy.modules():
            if isinstance(m, lora.LoRALayer):
                nn.init.normal_(m.lora_b.weight, std=0.1)
        out_pth = tmp_root / "测试音色甲.pth"  # 奇数个中文字符（5个）
        merged_count = lora.export_merged_checkpoint(base_ckpt, toy, out_pth, info_note="test")
        loaded = torch.load(str(out_pth), map_location="cpu")
        changed_conv = not torch.allclose(loaded["weight"]["conv.weight"], base_ckpt["weight"]["conv.weight"])
        changed_wn = not torch.allclose(loaded["weight"]["wn.weight_v"], base_ckpt["weight"]["wn.weight_v"])
        check(
            "P0-9 export_merged_checkpoint 真实修改权重与 weight_norm 且支持奇数中文路径",
            merged_count == 2 and changed_conv and changed_wn,
            f"merged={merged_count}, changed_conv={changed_conv}, changed_wn={changed_wn}",
        )

        # ---------------- P0-10 & P0-11: EngineRegistry 重构 ----------------
        import app.queue as qmod
        orig_free = qmod.free_vram_mb
        import app.engine as eng_mod
        orig_eng_free = eng_mod.free_vram_mb
        free_state = {"val": 2000}
        eng_mod.free_vram_mb = lambda: free_state["val"]
        qmod.free_vram_mb = lambda: free_state["val"]
        try:
            reg = eng_mod.EngineRegistry(types.SimpleNamespace(vram_reserve_mb=512))
            events = []
            reg.register_unloader("sovits", lambda: events.append("unload:sovits"))
            reg.register_unloader("rvc", lambda: events.append("unload:rvc"))

            # P0-10: 训练显存准入失败后不锁死 _training_engine
            free_state["val"] = 4000  # 够 sovits(3584)，不够 train(6656)
            try:
                reg.acquire("train", reason="too-big")
                check("P0-10a train 显存不足应抛 AdmissionError", False)
            except qmod.AdmissionError as exc:
                check("P0-10a train 显存不足应抛 AdmissionError", exc.code == "VRAM_INSUFFICIENT")

            # 随后 sovits 必须能正常 acquire（绝不能报 GPU_BUSY_TRAINING）
            h_sov = reg.acquire("sovits", reason="infer", keep_resident=True)
            check("P0-10b train 准入失败后 sovits 不被死锁", h_sov.name == "sovits" and reg.status()["training"] is None)

            # P0-11a: 执行互斥：sovits 执行中并发切 rvc 必须抛 ENGINE_BUSY（不得强拆）
            try:
                reg.acquire("rvc", reason="conflict")
                check("P0-11a 并发跨引擎请求抛 ENGINE_BUSY", False)
            except qmod.AdmissionError as exc:
                check("P0-11a 并发跨引擎请求抛 ENGINE_BUSY", exc.code == "ENGINE_BUSY")

            # P0-11b: keep_resident=True release() 不卸载模型
            events.clear()
            h_sov.release()
            check(
                "P0-11b keep_resident=True 释放后保留常驻不卸载",
                "unload:sovits" not in events and reg.resident == "sovits" and reg.active is None,
                f"events={events}, resident={reg.resident}, active={reg.active}",
            )

            # P0-11c: 空闲切去 rvc 自动卸载旧常驻 sovits
            h_rvc = reg.acquire("rvc", reason="switch", keep_resident=True)
            check(
                "P0-11c 切换引擎时自动卸载旧常驻 sovits",
                "unload:sovits" in events and reg.resident == "rvc",
                f"events={events}, resident={reg.resident}",
            )
            h_rvc.release()
        finally:
            eng_mod.free_vram_mb = orig_eng_free
            qmod.free_vram_mb = orig_free

        # 确认 vc/training.py 不再包含 shutil.copy2(base, merged_path) 假合并
        vc_train_src = (ROOT / "trainer" / "app" / "vc" / "training.py").read_text(encoding="utf-8")
        check(
            "P0-9 vc/training.py 移除 shutil.copy2 假合并底模",
            "shutil.copy2(str(base), str(merged_path))" not in vc_train_src,
        )

    finally:
        shutil.rmtree(tmp_root, ignore_errors=True)

    print()
    if failed:
        print("FAILED:", len(failed), failed)
        sys.exit(1)
    print("ALL %d P0 PYTHON CHECKS PASSED" % passed)


if __name__ == "__main__":
    main()
