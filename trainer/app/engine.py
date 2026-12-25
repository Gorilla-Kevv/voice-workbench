"""引擎注册表：同一张显卡上多个模型的互斥调度。

本机是 8GB 级别的消费级显卡（实测 RTX 4060 Laptop，8.6GB），而我们要在它上面跑
四套模型：GPT-SoVITS、RVC、DDSP-SVC，外加 UVR5 分离。任何两套同时常驻都必然 OOM ——
这不是保守估计，是现有 GPT-SoVITS 训练链路已经踩过的坑（`api.py` 里训练前会先
`pipeline.unload()`）。

因此这里的规则只有一条：**同一时刻只准一个引擎持有显存**。

- `acquire()` 是唯一的入口：它会先卸掉当前引擎，再让新引擎上场；
- 各引擎通过 `register_unloader()` 登记「怎么释放自己」，注册表不关心细节；
- 训练期间拒绝一切推理引擎（沿用现有语义：训练要独占显卡）；
- 显存准入沿用 `queue.free_vram_mb()`，宁可多等一会儿也不让任务跑到一半 OOM。

这样两个新板块（RVC / DDSP-SVC）与原有的 GPT-SoVITS 之间不需要互相知道对方的存在，
只需要都经过这里。
"""

from __future__ import annotations

import threading
import time
from typing import Callable, Dict, List, Optional

from .config import Settings
from .queue import AdmissionError, free_vram_mb

__all__ = ["EngineInfo", "EngineHandle", "EngineRegistry"]


class EngineInfo:
    """一个引擎的静态描述。"""

    def __init__(
        self,
        name: str,
        label: str,
        required_mb: int,
        description: str = "",
        training: bool = False,
    ) -> None:
        self.name = name
        self.label = label
        #: 派发前要求的最低可用显存；0 表示不做准入（例如纯 CPU 的环节）
        self.required_mb = required_mb
        self.description = description
        #: 训练类引擎上场期间，推理类引擎一律拒绝
        self.training = training

    def to_dict(self) -> dict:
        return {
            "name": self.name,
            "label": self.label,
            "required_mb": self.required_mb,
            "description": self.description,
            "training": self.training,
        }


#: 四个引擎的静态清单。
#:
#: `required_mb` 取的是「能跑起来」的量级，不是模型文件大小 —— 滑窗推理的激活值
#: 往往比权重本身还大（BS-RoFormer 尤其明显，按 2~4GB 预留）。宁可估高：
#: 估高的代价是提前拒绝并给出提示，估低的代价是任务跑到一半 OOM。
ENGINES: Dict[str, EngineInfo] = {
    "sovits": EngineInfo(
        "sovits", "GPT-SoVITS", 3072, "本地语音合成与训练（既有链路）", training=False
    ),
    "rvc": EngineInfo(
        "rvc", "RVC 语音变声", 2560, "语音变声：HuBERT 特征 + 检索索引增强", training=False
    ),
    "svc": EngineInfo(
        "svc", "DDSP-SVC 歌声转换", 3072, "歌声转换：DDSP 合成器 + Rectified Flow", training=False
    ),
    "uvr5": EngineInfo(
        "uvr5", "UVR5 音源分离", 4096, "人声/伴奏分离、去混响、去回声", training=False
    ),
    "asr": EngineInfo(
        "asr", "ASR 语音转文本", 2048, "语音转文本：FunASR / faster-whisper，含逐字打标", training=False
    ),
    "train": EngineInfo(
        "train", "模型训练", 6144, "训练独占显卡期间拒绝一切推理", training=True
    ),
}

#: 训练引擎的别名：不同板块的训练都归到同一个"显卡被训练占着"的状态
_TRAINING_ALIASES = {"sovits_train": "train", "rvc_train": "train", "svc_train": "train"}


def canonical(name: str) -> str:
    """把 `rvc_train` 之类的名字归一到注册的引擎名。"""
    return _TRAINING_ALIASES.get(name, name)


def _invalidate_vram_cache() -> None:
    try:
        from .runtime import invalidate_vram_cache  # noqa: PLC0415

        invalidate_vram_cache()
    except Exception:  # noqa: BLE001 - 单测 stub 场景下 runtime 可能不存在
        pass


class EngineHandle:
    """一次引擎占用的句柄。推荐用 `with` 或显式 `release()`。"""

    def __init__(
        self,
        registry: "EngineRegistry",
        name: str,
        reason: str,
        keep_resident: bool = False,
    ) -> None:
        self._registry = registry
        self.name = name
        self.reason = reason
        self.keep_resident = keep_resident
        self.acquired_at = time.time()
        self.released = False

    def release(self, unload: Optional[bool] = None) -> None:
        if not self.released:
            should_unload = (not self.keep_resident) if unload is None else bool(unload)
            self._registry.release(self.name, unload=should_unload)
            self.released = True

    def __enter__(self) -> "EngineHandle":
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.release()

    def to_dict(self) -> dict:
        return {
            "engine": self.name,
            "reason": self.reason,
            "held_s": round(time.time() - self.acquired_at, 1),
            "keep_resident": self.keep_resident,
        }


class EngineRegistry:
    """引擎互斥调度器。全局唯一，挂在 `api.Context` 上。

    分离三个独立状态：
    - `_resident`：当前常驻显存的推理引擎（跨请求保留，切其它引擎时自动卸载）；
    - `_in_use_engine` / `_in_use_count`：当前正在执行中的引擎与引用计数（防并发互拆）；
    - `_training_engine`：当前独占显卡的训练引擎（仅在准入通过后置位，绝不因失败死锁）。
    """

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._lock = threading.RLock()
        self._active: Optional[str] = None
        self._resident: Optional[str] = None
        self._in_use_engine: Optional[str] = None
        self._in_use_count: int = 0
        self._reason: str = ""
        self._since: float = 0.0
        self._unloaders: Dict[str, Callable[[], None]] = {}
        self._training_engine: Optional[str] = None

    # ---------- 登记 ----------

    def register_unloader(self, name: str, unloader: Callable[[], None]) -> None:
        """登记某引擎的释放逻辑（卸载模型 + `torch.cuda.empty_cache()`）。"""
        with self._lock:
            self._unloaders[canonical(name)] = unloader

    # ---------- 占用 ----------

    def acquire(
        self,
        name: str,
        reason: str = "",
        required_mb: Optional[int] = None,
        keep_resident: bool = False,
        already_loaded: bool = False,
    ) -> EngineHandle:
        """获取引擎。被占用且无法让位时抛 `AdmissionError`。

        `required_mb`：按请求参数的显存需求；None 回落到 `ENGINES[name].required_mb`。
        `keep_resident`：句柄释放时保留模型常驻显存（切其它引擎或显式 unload 才卸载）。
        `already_loaded`：调用方确认该模型已在显存中时跳过重复显存准入检查。
        """
        name = canonical(name)
        info = ENGINES.get(name)
        if info is None:
            raise AdmissionError("ENGINE_UNKNOWN", "未知引擎：%s" % name, retryable=False)

        with self._lock:
            if self._training_engine:
                raise AdmissionError(
                    "GPU_BUSY_TRAINING",
                    "训练正在占用显卡，无法启动%s。等训练结束或取消后重试。" % info.label,
                    retryable=True,
                    retry_after_s=20,
                )

            if self._in_use_count > 0 and self._in_use_engine != name:
                holder_label = (
                    ENGINES[self._in_use_engine].label
                    if self._in_use_engine in ENGINES
                    else str(self._in_use_engine)
                )
                raise AdmissionError(
                    "ENGINE_BUSY",
                    "%s 正在执行中，无法切换到%s。请等待当前任务完成后重试。" % (holder_label, info.label),
                    retryable=True,
                    retry_after_s=5,
                )

            if info.training:
                if self._in_use_count > 0:
                    raise AdmissionError(
                        "ENGINE_BUSY",
                        "显卡正被其它任务占用，无法启动%s。请等待完成后重试。" % info.label,
                        retryable=True,
                        retry_after_s=5,
                    )
                # 先请走常驻推理引擎并刷新显存读数，再做准入校验；
                # 准入失败时绝不置 _training_engine，避免永久死锁。
                self._unload_resident_and_active_locked()
                _invalidate_vram_cache()
                self._check_vram_locked(info, required_mb)
                self._training_engine = name
                self._active = name
                self._in_use_engine = name
                self._in_use_count = 1
                self._reason = reason
                self._since = time.time()
                return EngineHandle(self, name, reason, keep_resident=False)

            # 推理引擎：切换时卸掉前一个常驻/活跃引擎
            switched = False
            if self._resident and self._resident != name:
                self._unload_engine_locked(self._resident)
                self._resident = None
                switched = True
            if self._active and self._active != name:
                self._unload_engine_locked(self._active)
                self._active = None
                switched = True
            if switched:
                _invalidate_vram_cache()

            if not already_loaded:
                self._check_vram_locked(info, required_mb)

            self._active = name
            self._in_use_engine = name
            self._in_use_count += 1
            if keep_resident:
                self._resident = name
            self._reason = reason
            self._since = time.time()
            return EngineHandle(self, name, reason, keep_resident=keep_resident)

    def _check_vram_locked(self, info: EngineInfo, required_mb: Optional[int] = None) -> None:
        """显存准入。未知剩余显存（返回 None）时放行，交由 torch 自己报错。"""
        if required_mb is None:
            required_mb = info.required_mb
        if required_mb <= 0:
            return
        free = free_vram_mb()
        if free is None:
            return
        need = required_mb + self.settings.vram_reserve_mb
        if free < need:
            raise AdmissionError(
                "VRAM_INSUFFICIENT",
                "可用显存 %d MB 不足以加载%s（需要约 %d MB）。" % (free, info.label, need),
                hint=(
                    "显存被别的进程占着（常见是浏览器/游戏/桌面美化工具，或本项目已加载的其它模型）。"
                    "先试试：① 关掉占用显卡的程序；② 在本页面点「卸载模型」释放本项目占用的显存；"
                    "③ 若仍不够，用任务管理器的「性能 → GPU」看是谁在占。"
                ),
                retryable=True,
                retry_after_s=10,
            )

    def release(self, name: str, unload: bool = True) -> None:
        name = canonical(name)
        with self._lock:
            if self._in_use_engine == name and self._in_use_count > 0:
                self._in_use_count -= 1
            if self._training_engine == name:
                self._training_engine = None
            if self._in_use_count == 0:
                if self._in_use_engine == name:
                    self._in_use_engine = None
                if self._active == name:
                    self._active = None
                    self._reason = ""
                    self._since = 0.0
                if unload:
                    self._unload_engine_locked(name)
                    if self._resident == name:
                        self._resident = None
                    _invalidate_vram_cache()

    def _unload_engine_locked(self, name: str) -> None:
        unloader = self._unloaders.get(name)
        if unloader is not None:
            try:
                unloader()
            except Exception:  # noqa: BLE001 - 卸载失败也要把状态清掉，否则永远占着
                pass

    def _unload_resident_and_active_locked(self) -> None:
        seen = set()
        for target in (self._active, self._resident):
            if target and target not in seen:
                self._unload_engine_locked(target)
                seen.add(target)
        for name in list(self._unloaders.keys()):
            if name not in seen:
                self._unload_engine_locked(name)
                seen.add(name)
        self._active = None
        self._resident = None
        self._reason = ""
        self._since = 0.0

    def unload_all(self) -> None:
        """释放一切。用于服务关闭与「手动释放显存」按钮。"""
        with self._lock:
            self._unload_resident_and_active_locked()
            self._in_use_engine = None
            self._in_use_count = 0
            self._training_engine = None
            _invalidate_vram_cache()

    # ---------- 状态 ----------

    @property
    def active(self) -> Optional[str]:
        return self._active

    @property
    def resident(self) -> Optional[str]:
        return self._resident

    def status(self) -> dict:
        free = free_vram_mb()
        with self._lock:
            active = self._active
            return {
                "active": active,
                "active_label": ENGINES[active].label if active in ENGINES else None,
                "resident": self._resident,
                "reason": self._reason,
                "held_s": round(time.time() - self._since, 1) if self._since else 0.0,
                "training": self._training_engine,
                "free_vram_mb": free,
                "reserve_mb": self.settings.vram_reserve_mb,
                "engines": [info.to_dict() for info in ENGINES.values()],
                "registered_unloaders": sorted(self._unloaders),
            }

    def snapshot(self) -> dict:
        """/health 用的精简版。"""
        status = self.status()
        return {
            "active": status["active"],
            "active_label": status["active_label"],
            "resident": status["resident"],
            "training": status["training"],
            "free_vram_mb": status["free_vram_mb"],
        }

    def describe_blockers(self) -> List[str]:
        """把「为什么现在用不了」说清楚，供 /health 的 hints 使用。"""
        with self._lock:
            if self._training_engine:
                return ["显卡正被训练任务占用，推理与分离请求会被拒绝，直到训练结束或取消"]
            return []
