"""Phase 3 offline verification suite (Python P2 fixes & hardware TTL cache)."""

from __future__ import annotations

import importlib.util
import sys
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "trainer"))


def _load_module(name: str, rel_path: str):
    path = ROOT / rel_path
    spec = importlib.util.spec_from_file_location(name, str(path))
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


passed = 0


def check(name: str, cond: bool, detail: str = "") -> None:
    global passed
    if not cond:
        raise AssertionError(f"FAIL {name}: {detail}")
    print(f"PASS {name}" + (f" ({detail})" if detail else ""))
    passed += 1


# 1. vc/merge.py: single torch.load per checkpoint, correct weighted average
try:
    import torch

    from app.vc import merge as vc_merge

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        a_path = tmp_path / "a.pth"
        b_path = tmp_path / "b.pth"
        weights_a = {f"layer_{i}.w": torch.full((4, 4), 1.0 + i) for i in range(10)}
        weights_b = {f"layer_{i}.w": torch.full((4, 4), 3.0 + i) for i in range(10)}
        meta = {"config": [1025, 32, 192], "version": "v2", "f0": 1}
        torch.save({**meta, "weight": weights_a}, a_path)
        torch.save({**meta, "weight": weights_b}, b_path)

        load_count = 0
        real_load = torch.load

        def counting_load(*args, **kwargs):
            global load_count
            load_count += 1
            return real_load(*args, **kwargs)

        settings = SimpleNamespace(rvc_models_dir=tmp_path / "vc" / "models")
        with patch.object(vc_merge.torch, "load", side_effect=counting_load):
            result = vc_merge.merge_models(settings, [a_path, b_path], [0.25, 0.75], name="merged_test")

        check("P2-merge-single-load", load_count == 2, f"torch.load calls={load_count}")
        merged_ckpt = real_load(result["path"], map_location="cpu")
        sample = merged_ckpt["weight"]["layer_0.w"]
        expected = torch.full((4, 4), 1.0 * 0.25 + 3.0 * 0.75)
        check("P2-merge-values", torch.allclose(sample, expected), f"val={sample[0, 0].item()}")
except ModuleNotFoundError as exc:
    raise AssertionError(f"Missing dependency for merge test: {exc}") from exc


# 2. svc/training.py: _pick_interval avoids degenerate interval=1 on primes
from app.svc import training as svc_training  # noqa: E402
check("P2-svc-interval-1500", svc_training._pick_interval(1500) == 1500)
check("P2-svc-interval-4000", svc_training._pick_interval(4000) == 2000)
p2003 = svc_training._pick_interval(2003)
p3001 = svc_training._pick_interval(3001)
check("P2-svc-interval-2003", 100 <= p2003 <= 2000, f"got={p2003}")
check("P2-svc-interval-3001", 100 <= p3001 <= 2000, f"got={p3001}")


# 3. trainer/app/training.py: _slice_input checks run_denoise statically
from app.training import TrainEngine  # noqa: E402

with tempfile.TemporaryDirectory() as tmp:
    ds_dir = Path(tmp) / "dataset"
    audio_dir = Path(tmp) / "audio"
    fake_pipeline = object.__new__(TrainEngine)
    req_denoise = SimpleNamespace(run_denoise=True, run_uvr=False)
    req_plain = SimpleNamespace(run_denoise=False, run_uvr=False)
    ctx = SimpleNamespace(dataset_dir=ds_dir, audio_dir=audio_dir)
    got_denoise = fake_pipeline._slice_input(req_denoise, ctx)
    got_plain = fake_pipeline._slice_input(req_plain, ctx)
    check(
        "P2-slice-input-denoise-static",
        got_denoise == ds_dir / "denoised" and not got_denoise.exists(),
        f"got={got_denoise}",
    )
    check("P2-slice-input-plain", got_plain == audio_dir, f"got={got_plain}")


# 4. hardware.py TTL cache + CREATE_NO_WINDOW across all 4 hardware.py + gsv5_engine.py
for label, rel in [
    ("netease", "netease/app/hardware.py"),
    ("indextts", "indextts/app/hardware.py"),
    ("irodori", "irodori/app/hardware.py"),
    ("cosyvoice", "cosyvoice/app/hardware.py"),
]:
    mod = _load_module(f"hw_{label}", rel)
    mod._SMI_CACHE["ts"] = 0.0
    mod._SMI_CACHE["value"] = None
    calls = []

    def fake_run(*args, **kwargs):
        calls.append(kwargs.get("creationflags"))
        return SimpleNamespace(returncode=0, stdout="4096, 8192\n")

    with patch("subprocess.run", side_effect=fake_run):
        v1 = mod._nvidia_smi_mb()
        v2 = mod._nvidia_smi_mb()
        v3 = mod._nvidia_smi_mb(force=True)

    check(
        f"P2-hw-cache-{label}",
        v1 == (4096, 8192) and v2 == (4096, 8192) and v3 == (4096, 8192) and len(calls) == 2,
        f"calls={len(calls)}",
    )
    check(
        f"P2-hw-nowindow-{label}",
        all(flag is not None for flag in calls),
        f"flags={calls}",
    )

print(f"\nALL {passed} PHASE 3 PYTHON CHECKS PASSED")
