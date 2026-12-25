# -*- coding: utf-8 -*-
"""阶段二 P1 专项离线验证（Python 侧）。

    GPT-SoVITS-v2pro-20250604/runtime/python.exe .tmp/verify_p1_python.py
"""

from __future__ import annotations

import ast
import importlib.util
import io
import json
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


def main() -> None:
    trainer_dir = str(ROOT / "trainer")
    if trainer_dir not in sys.path:
        sys.path.insert(0, trainer_dir)

    # 1. trainer/app/api.py: /v1/annotations/audio 位于 /{job_id} 之前 + SeparationError/CoverError 注册
    api_src = (ROOT / "trainer" / "app" / "api.py").read_text(encoding="utf-8")
    idx_audio = api_src.find('@app.get("/v1/annotations/audio"')
    idx_job = api_src.find('@app.get("/v1/annotations/{job_id}"')
    check("P1-Py1 /v1/annotations/audio 定义在 /{job_id} 之前", 0 < idx_audio < idx_job, f"audio={idx_audio}, job={idx_job}")
    check(
        "P1-Py2 SeparationError 与 CoverError 均注册异常处理器",
        "@app.exception_handler(_SeparationError)" in api_src and "@app.exception_handler(_CoverError)" in api_src,
    )

    # 2. sovits/worker/server.py: _stdin_reader 在主循环忙于任务时可立即处理 interrupt
    fake_worker_pkg = types.ModuleType("sovits_worker_test")
    fake_worker_pkg.__path__ = [str(ROOT / "trainer" / "app" / "sovits" / "worker")]
    sys.modules["sovits_worker_test"] = fake_worker_pkg
    proto_mod = load_module_from("sovits_worker_test.protocol", "trainer/app/sovits/worker/protocol.py")
    ws_mod = load_module_from("sovits_worker_test.server", "trainer/app/sovits/worker/server.py")

    stopped_flag = threading.Event()
    sent_messages = []

    class DummyHolder:
        def stop(self):
            stopped_flag.set()
            return True

    srv = ws_mod.Worker.__new__(ws_mod.Worker)
    srv._holder = DummyHolder()
    srv._write_lock = threading.Lock()
    srv._out = io.StringIO()
    srv._queue = __import__("queue").Queue()
    srv._stop = False
    srv._send = lambda msg: sent_messages.append(msg)
    srv._log = lambda _txt: None

    # 喂入一条 slow_task 和一条 interrupt；即使没有人消费 _queue，interrupt 也必须立刻被处理
    lines = [
        proto_mod.encode(proto_mod.request("m1", "slow_task", {})).decode("ascii"),
        proto_mod.encode(proto_mod.request("m2", "interrupt", {})).decode("ascii"),
    ]
    srv._stdin_reader(lines)
    queued_first = srv._queue.get_nowait()
    queued_eof = srv._queue.get_nowait()
    check(
        "P1-Py3 sovits worker _stdin_reader 立即执行 interrupt 且不阻塞排队消息",
        stopped_flag.is_set()
        and any(m.get("id") == "m2" and m.get("result", {}).get("stopped") is True for m in sent_messages)
        and queued_first.get("method") == "slow_task"
        and queued_eof is None,
        f"stopped={stopped_flag.is_set()}, sent={sent_messages}",
    )

    # 3. routers/{uvr,vc,svc}.py wait=True 走 to_thread & 取消抛 CancelledError
    uvr_src = (ROOT / "trainer" / "app" / "routers" / "uvr.py").read_text(encoding="utf-8")
    vc_src = (ROOT / "trainer" / "app" / "routers" / "vc.py").read_text(encoding="utf-8")
    svc_src = (ROOT / "trainer" / "app" / "routers" / "svc.py").read_text(encoding="utf-8")
    check("P1-Py4 uvr/vc/svc 同步模式使用 asyncio.to_thread", "await asyncio.to_thread(" in uvr_src and vc_src.count("await asyncio.to_thread(") >= 2 and svc_src.count("await asyncio.to_thread(") >= 3)
    check("P1-Py5 vc/svc 取消分支抛出 CancelledError", 'return {"job_id": job.id, "cancelled": True}' not in vc_src and 'return {"job_id": job.id, "cancelled": True}' not in svc_src)

    # 4. gsv5/app/api.py & errors.py & indextts/app/errors.py
    gsv5_api_src = (ROOT / "gsv5" / "app" / "api.py").read_text(encoding="utf-8")
    check(
        "P1-Py6 gsv5 /v1/synth 比对目标变体且 /health 含 pid 与 vram",
        "if ENGINE.loaded_variant != variant:" in gsv5_api_src and '"pid": os.getpid()' in gsv5_api_src and '"vram": {' in gsv5_api_src,
    )
    gsv5_err = load_module_from("gsv5_err_test", "gsv5/app/errors.py")
    ind_err = load_module_from("ind_err_test", "indextts/app/errors.py")
    check("P1-Py7 gsv5/indextts Error 默认 status=400 且 retryable=False", gsv5_err.Gsv5Error("X", "m").status == 400 and gsv5_err.Gsv5Error("X", "m").to_body()["error"]["retryable"] is False and ind_err.IndexTtsError("X", "m", "h").status == 400)

    # 5. cosyvoice/app/synth.py: instruct2 不强制 prompt_text + _resolve_voice 回填 prompt_text
    cosy_pkg = types.ModuleType("cosy_app_test")
    cosy_pkg.__path__ = [str(ROOT / "cosyvoice" / "app")]
    sys.modules["cosy_app_test"] = cosy_pkg
    cosy_err = load_module_from("cosy_app_test.errors", "cosyvoice/app/errors.py")
    cosy_cfg = load_module_from("cosy_app_test.config", "cosyvoice/app/config.py")
    cosy_eng = load_module_from("cosy_app_test.engine", "cosyvoice/app/engine.py")
    cosy_synth = load_module_from("cosy_app_test.synth", "cosyvoice/app/synth.py")
    with tempfile.TemporaryDirectory() as td:
        vdir = Path(td)
        (vdir / "voices.json").write_text(
            json.dumps([{"id": "v1", "name": "demo", "audio_path": str(vdir / "a.wav"), "prompt_text": "你好世界"}]),
            encoding="utf-8",
        )
        res_v = cosy_synth._resolve_voice(types.SimpleNamespace(voicelib_dir=vdir), "v1")
        check("P1-Py8 cosyvoice _resolve_voice 回填 prompt_text", res_v.get("prompt_text") == "你好世界", str(res_v))
    cosy_src = (ROOT / "cosyvoice" / "app" / "synth.py").read_text(encoding="utf-8")
    check("P1-Py9 cosyvoice 仅 zero_shot 要求 prompt_text", 'if payload.mode == "zero_shot" and not effective_prompt:' in cosy_src)

    # 6. irodori/app/synth.py: 拦截 ../evil speaker_id 路径穿越
    iro_pkg = types.ModuleType("iro_p1_test")
    iro_pkg.__path__ = [str(ROOT / "irodori" / "app")]
    sys.modules["iro_p1_test"] = iro_pkg
    iro_err = load_module_from("iro_p1_test.errors", "irodori/app/errors.py")
    load_module_from("iro_p1_test.config", "irodori/app/config.py")
    load_module_from("iro_p1_test.engine", "irodori/app/engine.py")
    iro_synth = load_module_from("iro_p1_test.synth", "irodori/app/synth.py")
    try:
        iro_synth.resolve_reference(
            types.SimpleNamespace(data_dir=ROOT / ".tmp"),
            types.SimpleNamespace(speaker_id="../evil", ref_clips=[], ref_voice=None, ref_path=None),
        )
        check("P1-Py10 irodori 拦截路径穿越 speaker_id", False, "未抛异常")
    except iro_err.IrodoriError as exc:
        check("P1-Py10 irodori 拦截路径穿越 speaker_id", exc.code == "SPEAKER_ID_INVALID", exc.code)

    # 7. netease/app/r2t2_worker.py: stream_delta 带 id + load_wav_16k 重采样方向
    r2t2_w_src = (ROOT / "netease" / "app" / "r2t2_worker.py").read_text(encoding="utf-8")
    check(
        "P1-Py11 r2t2_worker stream_delta 带 id 且重采样步长 sr / TARGET_SR",
        '"id": request_id,' in r2t2_w_src and "step = sr / TARGET_SR" in r2t2_w_src,
    )

    print()
    if failed:
        print("FAILED:", len(failed), failed)
        sys.exit(1)
    print("ALL %d P1 PYTHON CHECKS PASSED" % passed)


if __name__ == "__main__":
    main()
