# HANDOFF

> 交付文档。供新会话接手使用，遵循 `token-efficient-agent-workflow` 规范：只记结论、决策与坑，不复述历史。
> 代码仓库是唯一真实的上下文来源，本文件只是索引。

## 项目

- **路径**：`F:\schoolCompWorks\clone\ttstool`
- **名称**：本地语音工作台（voice-workbench）
- **定位**：**纯本地部署**。线上旧版本在独立仓库维护，本仓库不涉及任何线上部署配置。
- **外部 Agent 使用指南**：`docs/AGENT-GUIDE.md`（能力发现 / Open API / CLI / 显存互斥 / 共享红线；只借用模型能力时先读它）。

### 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 `app/` | React 19 + TypeScript + Vite 7 + Tailwind CSS 3 + shadcn/ui（Radix） |
| 网关 `server/` | Node 18 + Express 4 + TypeScript（tsx 运行） |
| 模型服务 `trainer/` | Python 3.9（整合包自带 `runtime/python.exe`）+ FastAPI + Uvicorn |
| 网易模块 `netease/` | **主服务**：本机 py3.12 独立 venv + torch 2.7.0+cu126 + FastAPI；端口 9882，`npm run dev` 自动拉起。R2T2 离线转写走**第二解释器** `netease/r2t2-venv`（qwen-asr 钉死 transformers==4.57.6 与 TTS venv 互斥；阶段 41，launcher 自动探测） |
| GPT-SoVITS | **辅助服务**（训练链 + 批量合成仍靠它）：Python 3.9 整合包 + FastAPI；端口 9881 |
| IndexTTS `indextts/` | 第四个运行时之一：独立 venv + FastAPI；端口 9883 |
| GPT-SoVITS v5 `gsv5/` | **第五个运行时**（阶段 36）：`gsv5/.venv`（**py3.12 + torch 2.7.1+cu128**）+ FastAPI；端口 **9885**，`npm run dev:gsv5` 拉起。上游 main 只读 clone 在 `gsv5/upstream/`；v5 权重 `gsv5/upstream/GPT_SoVITS/pretrained_models/gsv-v5-pretrained/`（s2Gv5dev/s2Gv5turbo/vocoder）+ s1v3.ckpt hardlink 共享整合包；端点 `/health` `/v1/catalog` `/v1/warmup|unload` `/v1/synth`；`GSV5_DEVICE=cpu` 可显式 CPU。**纯推理底模**（上游无 v5 训练配置，训练仍走整合包 v2ProPlus） |
| Irodori-TTS `irodori/` | **日语特化**（阶段 30 已落地：环境 / 推理链路 / 长尾护栏 / 长参考 / S1+S2 训练 + **30-6 训练编排与 30-7 前端已上线**）：独立 venv（**py3.12 + torch 2.10.0+cu128**）+ FastAPI；端口 9884 |
| CosyVoice3 `cosyvoice/` | **第六个运行时**（阶段 48）：`cosyvoice/.venv`（**py3.10 + torch 2.3.1+cu121**）+ FastAPI；端口 **9886**，`npm run dev:cosyvoice` 拉起。上游只读 clone 在 `cosyvoice/upstream/CosyVoice`；权重 `cosyvoice/models/Fun-CosyVoice3-0.5B/`（12 项 / 5.05GB，ModelScope）；端点 `/health` `/v1/catalog` `/v1/warmup|unload` `/v1/synth`；Windows 加载补丁（`torch.load`→cpu / ONNX provider 回落）在 `app/engine.py`。**只接推理，不接训练**（0.5B 全量微调显存账 >13GB + Linux DeepSpeed）。**权重已就位**（2026-11-10 下载并逐文件校验：12 项 / 5.05GB，`cosyvoice/models/Fun-CosyVoice3-0.5B/`，gitignore）；**三模式真机冒烟通过**（零样本 / instruct2 四川话 / 跨语种日语，24kHz），**实测 RTF 4.5~6.2**（8GB 卡；短句可用、长文不实用）；导入期依赖与 `<|endofprompt|>` 两个真 bug 见坑 117 |
| 模型 | GPT-SoVITS v2ProPlus（本地 GPU）、MiMo（云端 API）、Confucius4-TTS / R2T2（本地，需自行下载权重）、Irodori v4.1-Small（日语，int4 推理档 + bf16 训练基座）、CosyVoice3-0.5B（方言/多语种，24kHz） |

### 运行环境路径（新会话直接照抄，别重新找）

| 运行时 | 解释器 / 入口 |
| --- | --- |
| GPT-SoVITS | `GPT-SoVITS-v2pro-20250604/runtime/python.exe`（整合包自带） |
| 网易 | `netease/.venv/Scripts/python.exe`（**必须用它**，整合包 python 缺 `confuciustts`） |
| **R2T2 离线** | `netease/r2t2-venv/Scripts/python.exe`（py3.12 + torch 2.7.0+cu126；qwen-asr 钉死 transformers==4.57.6 与 TTS venv 互斥，故独立 venv——阶段 41，launcher 自动探测，权重 `netease/models/Confucius4-R2T2/` 4.1GB） |
| IndexTTS | `indextts/.venv/`（`scripts/indextts.mjs` 会自己找） |
| **Irodori** | `irodori/.venv/Scripts/python.exe`；权重在 `irodori/models/`、上游代码在 `irodori/upstream/`（都在 gitignore 里）；清单 `irodori/weights.manifest.json` **进版本库** |
| **GPT-SoVITS v5** | `gsv5/.venv/Scripts/python.exe`（py3.12+cu128）；入口 `scripts/gsv5.mjs`（:9885）；体检 `npm run gsv5:check` |
| **CosyVoice3** | `cosyvoice/.venv/Scripts/python.exe`（py3.10+cu121）；入口 `scripts/cosyvoice.mjs`（:9886）；体检 `npm run cosyvoice:check`（含**导入冒烟**，见坑 117）；权重 `npm run cosyvoice:weights`（`--parallel N --limit-kbps N --urls-only`，支持 Range 续传）。⚠️ venv 由 uv 建、**没有 pip**，装包用 `uv pip install --python <venv python>` |
| uv（建 venv 用） | `C:\Users\kevin\.local\bin\uv`；⚠️ **缓存默认在 `D:\AI_Cache\uv`，沙箱里写不进去** → 先 `export UV_CACHE_DIR=<工作区内>` |

### 分支

- 当前：`feature/vc-svc`（阶段 40~44 本地提交，未推送远端）
- 主分支：`main`
- 远程：`https://github.com/Gorilla-Kevv/voice-workbench.git`

## 目标

### 已达成

1. GPT-SoVITS 官方能力移植：推理、训练、批量合成、音色库、权重管理
2. 保留并打通 MiMo 云端链路，两套模型通过 Provider 抽象共存
3. 训练流水线对齐官方 WebUI（12 阶段），含 UVR5 人声分离、切分、ASR、格式化、GPT/SoVITS 训练
4. 全站术语提示系统（100 条术语 + 右侧官方流程指引）
5. 新增板块：ASR 语音转文本、语音变声(RVC)、歌声转换(DDSP-SVC)（由并行工作产出）
6. 网易模块（Confucius4-TTS / R2T2）：第二个 Python 运行时 `netease/` + 前端「网易模块」两个页面，与现有链路完全共存
7. Irodori-TTS：第四个 Python 运行时 `irodori/`，日语特化克隆与 Speaker Inversion 固化训练，长尾护栏与多片段长参考
8. GPT-SoVITS v5：第五个 Python 运行时 `gsv5/`，上游 main 核心源码与双变体（v5turbo / v5dev）零样本推理底模接入，SettingsPage 服务卡与侧栏状态卡全链路贯通
9. CosyVoice3：第六个 Python 运行时 `cosyvoice/`，Fun-CosyVoice3-0.5B 推理接入（9 语言 + 18 中文方言 / 自然语言 instruct），含 Windows 加载补丁与独立 py3.10 venv
10. AI 声音知识图谱与规范导出包：`knowledge-atlas/` Linear 风格交互门户与 `knowledge-export/` 规范手册包，知识收集整合工作流 `knowledge-inbox/`
11. DDSP-SVC 训练入口（阶段 44）：两段式 `preprocess → train_reflow` 编排、数据/时长约束、最终权重补存、产物 `.pt + config.yaml` 归位、前端训练卡与共用训练结果卡
12. GPT-SoVITS 本地合成迁移与 `.pth` 单权重（阶段 45）：通用合成固定 MiMo，本地合成与权重选择（零样本 / 只选 `.pth` / 成对）迁到批量合成页；音色库与 `/v1/weights` 接受纯 `.pth`，worker 缺一侧时显式配同版本预训练底模；设置页只保留 MiMo API Key
13. Irodori 语气提示 + IndexTTS 分段情感（阶段 46）：Irodori 日语页明示 emoji 语气标记（🤭/😮‍💨/😆/😭/🥱）并改为插入光标；IndexTTS 新增 `/v1/synth/segments` 与「单段 / 分段情感」编辑器，每段独立预设情感 + 强度，服务端逐段生成并拼接（段间停顿 + 5ms 淡入淡出）；设置页 GPT-SoVITS 卡新增「包含能力」列表（RVC/DDSP-SVC/ASR/UVR5 状态 + 单独卸载/全部卸载）
14. UVR5 保持生产、PyMSS 试迁移已否决（阶段 47 / 47补1）：曾完成独立 py3.12 runtime + bridge/check/train_cli + 9 模型清单与 `PymssEngine` 全套适配；**用户耳听确认 4_HP-Vocal 杂声多，且 8GB 显存下 UVR5 更优**，生产代码已回滚为纯 UVR5（无 `UVR_BACKEND`/`pymss_*`），`pymss/` 仅保留未接入的实验记录；`engine.unload_all` 的真 bug 修复保留

### 非目标

- 不做线上部署（Docker / 云托管 / GitHub Pages 均已移除）
- 不改动官方整合包 `GPT-SoVITS-v2pro-20250604/` 下任何一行代码
- 不为不支持的能力做「静默降级」（宁可报清晰的错误）

## 结构

### 关键目录

| 目录 | 职责 |
| --- | --- |
| `app/src/pages/` | 18 个页面：通用合成、批量合成、音色设计、声音克隆、音色库、产出记录、训练、语音变声、歌声转换、语音转文本、网易合成、网易转写、IndexTTS 合成、Irodori 日语合成、Irodori 训练、GPT-SoVITS v5、CosyVoice3 合成、设置 |
| `app/src/lib/providers/` | Provider 抽象：`mimo`（云端）、`gpt-sovits`（本地）、`selfhosted`（自定义） |
| `app/src/lib/voices.ts` | 音色库客户端（`/api/voicelib/*`，网关托管、跨模型通用；含浏览器端音频时长探测） |
| `app/src/lib/netease.ts` | 网易模块客户端（`/api/netease/*`，含 NDJSON 流式转写解析） |
| `app/src/lib/sovits.ts` | 本地服务客户端（含 NDJSON 流式解析、音频地址映射） |
| `app/src/lib/glossary.ts` | 术语表（100 条），含 `term/definition/impact/example` |
| `app/src/lib/flowGuide.ts` | 官方推荐流程（8 步，固化官方原话与数值） |
| `app/src/components/features/` | `TermTip`（术语提示）、`FlowGuide`（流程指引）、`ResultPanel`、`ErrorBoundary` 等 |
| `server/src/routes/sovits.ts` | 反向代理（必须挂在 `express.json()` **之前**，否则 multipart / 流式透传失效） |
| `server/src/routes/netease.ts` | 网易模块透明反代（同上挂载顺序；**无 supervisor**，opt-in 不拉起） |
| `server/src/services/sovits.ts` | 托管 Python 服务：探活、解释器探测、日志环形缓冲 |
| `trainer/app/sovits/` | 与官方代码的直连层：`bootstrap`（定位+sys.path）、`catalog`（能力清单，唯一常量源）、`pipeline`（**跨进程代理**）、`synth`（请求翻译 + 异常归一）、`voices`（音色库） |
| `trainer/app/sovits/worker/` | **官方管线 worker 子进程**（见 `docs/ENGINE-ISOLATION.md`）：`protocol`（行协议+stdout 隔离）、`server`（请求循环 + interrupt 读线程）、`client`（主进程侧拉起/心跳/退避重启）、`__main__`（按文件路径启动的入口） |
| `trainer/app/svc/training.py`（阶段 44） | **DDSP-SVC 训练编排**：语料扫描/9:1 划分/`duration < 最短片段` 校验/绝对路径 config/预处理缓存计数守卫/自适应存档与日志/最终权重补存/`model_*.pt + config.yaml` → `models/ddsp-svc/<name>/`。两个子进程薄包装 `train_preprocess.py` / `train_entry.py` 负责 embedded Python 的 sys.path、上游 `DotDict` 的 Windows spawn、CPU `torch.load` 与 torch 2.0 兼容 shim（见坑 89~94） |
| `trainer/app/` | `training.py`（12 阶段编排）、`batch.py`、`inference.py`、`annotations.py`（清单读写）、`jobs.py`、`queue.py` |
| `trainer/tools/uvr_cli.py` | UVR5 非交互封装（调官方 `vr.py`/`mdxnet.py`，不改官方代码） |
| `netease/` | **第二个 Python 运行时**（py≥3.10）：`server.py`、`app/tts_engine.py`（Confucius4-TTS 直连）、`app/r2t2.py` + `app/r2t2_worker.py`（R2T2 子进程 worker，vLLM 需 main 环境）、`app/engine.py`（引擎互斥）。上游 API 漂移只改 `tts_engine.py` / `r2t2_worker.py` 两个薄文件 |
| `indextts/` | **第三个 Python 运行时**（uv 环境在 `upstream/.venv`，py3.11 + torch 2.8 cu128）：`server.py`、`app/{config,hardware,errors,indextts_engine,api}.py`。上游 `upstream/` 是 `git clone --depth 1` 的官方仓库（不改一行），权重在 `upstream/checkpoints/`（5.11 GB，ModelScope 下载）。端点：`/health`、`/v1/catalog`、`/v1/pipeline|warmup|unload`、`/v1/synth`（multipart：text/lang/file 或 ref_path/duration_factor/emo_vector/emo_file/emo_alpha）。上游 API 漂移只改 `indextts_engine.py` 一个薄文件 |
| `irodori/` | **第四个 Python 运行时**（venv 在 `irodori/.venv`，py3.12 + torch 2.10 cu128）：`server.py`、`app/{config,hardware,errors,inventory,windecode,api,engine,catalog,synth}.py`。`engine.py` 懒加载（上游 `get_cached_runtime` 单实例缓存）+ 显存准入（已加载跳过）+ 合成互斥；`catalog.py` 的 emoji 表**从上游源码 ast 解析**（不 import torch/gradio）；`synth.py` 收口日语校验 / 服务端切句 ≤25 字/段 / 参考三形态互斥。上游 `upstream/{Irodori-TTS,dacvae}/` 只读（tarball 来源锁定）；权重 `models/`、清单 `weights.manifest.json` 进版本库。端点：`/health`、`/v1/catalog|warmup|unload|synth|speakers`。上游 API 漂移只改 `engine.py`（RuntimeKey/SamplingRequest 映射）一个薄文件 |
| `gsv5/` | **第五个 Python 运行时**（阶段 36）：venv 在 `gsv5/.venv`（py3.12 + torch 2.7.1 cu128），FastAPI 端点 `/health` `/v1/catalog` `/v1/warmup|unload` `/v1/synth`；纯推理底模（v5turbo 4 步 / v5dev 32 步）；`scripts/gsv5.mjs` launcher |
| `cosyvoice/` | **第六个 Python 运行时**（阶段 48）：venv 在 `cosyvoice/.venv`（py3.10 + torch 2.3.1 cu121），FastAPI 端点 `/health` `/v1/catalog` `/v1/warmup|unload` `/v1/synth`；`engine.py` 懒加载 + 显存准入 + 合成互斥 + **Windows 两个补丁**（`torch.load` 强制 CPU 再逐张量上卡 / ONNX provider 回落）；`synth.py` 收口三模式（zero_shot / cross_lingual / instruct2）与音色库解析；`scripts/cosyvoice.mjs` launcher；权重清单 `weights.manifest.json` 进版本库 |
| `knowledge-atlas/` | **AI 声音知识图谱 Web 交互门户**（阶段 37 建，**阶段 39 视觉重构为「知识总簿 · 年鉴体」**：纸面双色印刷、墨蓝卷首横幅、卷次总目 + 双栏密排 + 连续条号 apparatus、无阴影 hairline 深度；规范见其 `DESIGN.md`）；三大一等视图（篇目 / 术语速查 / 工具资源）、全局搜索（逐卷计数徽章）、hash 路由；核心数据源 `js/data.js` |
| `knowledge-export/` | **Markdown 规范手册包**（阶段 37）：`build.js` 编译脚本从 `data.js` 导出 10 份规范手册，对齐 `aiPaintingKownledge` 体系 |
| `knowledge-inbox/` | **知识收集缓存与整合流程**（阶段 37）：手动收集物放此目录（gitignore），五步整合流程（分析文件→产出报告→验证可行性→横向对比→整合进 data.js→重新编译） |
| `voicelib/` | **音色库共享存储**（仓库根，不进版本库）：`voices.json` + `voices/<id>.<ext>`。网关（`server/src/services/voiceLibrary.ts`）与 trainer（`app/sovits/voices.py`）读写同一份，位置由 `VOICES_LIB_DIR` 统一覆盖。曾住 `trainer/.data/`，阶段 26补7 迁出（旧索引改名 `.migrated-to-voicelib` 保留） |

### 入口文件

- 前端：`app/src/main.tsx` → `App.tsx`
- 网关：`server/src/index.ts`
- 模型服务：`trainer/server.py`（**会自动判断解释器有无 torch，没有就用整合包的 `runtime/python.exe` 重新执行自己**）
- 网易服务：`netease/server.py`（**不自举解释器**——解释器不对就直接报错，见 `netease/README.md`）
- 一键启动：根目录 `start.bat`（网易服务不进 start.bat，opt-in：`npm run dev:netease`）

### 核心接口

- 后端统一响应：成功 `{ ok: true, ... }`；失败 `{ ok: false, error: { code, message, retryable, hint } }`
- `hint` 是给**使用者**的下一步动作，前端必须展示而不只是展示 `message`
- 主要端点：`/health`、`/v1/catalog`、`/v1/uvr/models`、`/v1/weights`、`/v1/voices`、`/v1/tts`、`/v1/tts/stream`、`/v1/tts/batch`、`/v1/train`、`/v1/train/plan`、`/v1/annotations/{job_id}`、`/v1/jobs`
- **对外能力网关（阶段 43）**：`GET /api/capabilities`（13 项推理能力发现：id/kind/可用性/loaded/显存门槛指针/端点指引）与 `GET /api/open/v1/models`（OpenAI 形状）；统一调用 `POST /api/open/v1/audio/{speech,transcriptions,convert,singing-convert,separate}`——`{model: 能力id或别名, text|audio_path|voice_id, params(白名单透传), format, focus?, timeout_ms}`。**上游结构化错误原样透传**（引擎忙 409 vs 429 的差异是文档的一部分），网关只补 `OPEN_RUNTIME_UNREACHABLE`；撞显存默认不让位，`focus:true` 才仲裁。参考音频差异（谁原生认 voice_id / 谁只认路径）已被网关吸收——`confucius4-tts`/`indextts-2.5` 传 voice_id 时网关用 `voiceLibrary.getVoiceAudioPath()` 折算。契约全文 `docs/OPEN-API.md`；app 层错误体的 `hint` 自阶段 43 起进入全局契约（AppError.hint）
- **ASR 权重/运行时就绪与 SenseVoice（阶段 44补2）**：trainer 新增轻量 `GET /v1/asr/readiness`
  （`resident_model_status`：`weights_ready/weights_source/weights_path/weights_hint/
  runtime_ready/runtime_hint/vram_required_mb`），`/v1/asr/catalog` 返回同一字段；
  固定模型缺权重或 SenseVoice venv 缺失时在 `engines.acquire()` **之前**返回
  503 `WEIGHTS_MISSING` / `SENSEVOICE_RUNTIME_MISSING`。`/api/capabilities` 的 ASR 项
  `available = 运行时可达到 && weights_ready===true && runtime_ready!==false`（状态缺失也 false），
  并新增 `weights_ready/weights_source/runtime_ready`。SenseVoice 跑在
  `trainer/sensevoice-venv` 常驻 worker（`SENSEVOICE_PYTHON` 可覆盖），权重 897MB、
  门槛 1536MB、无 size/VAD、`use_itn=False` 逐字；显式 `model` 的 backend/语种优先于后端级
  语言清单（不再出现 backend/model 错配）。
- 网易服务端点（经网关 `/api/netease/*` 透传）：`/health`、`/v1/netease/catalog`、
  `/v1/netease/engines/{acquire,release}`、`/v1/confucius/{pipeline,warmup,unload,tts}`、`/v1/r2t2/*`
  —— `/health` **永远 200**，「服务活着」与「模型可用」是两件事（后者在 `engines.*.installed` 里）。
  R2T2 的 `/v1/r2t2/transcribe`：**离线模式（`stream=false`）Windows 原生可用**（transformers 后端 +
  r2t2-venv，阶段 41；净占 ~5.5 GB，长音频 worker 内按 240s 分段，响应带 `segments`）；
  流式（`stream=true`）仍 vLLM-only 需 WSL2；时间戳需 forced aligner，未接入（报干净错误）。
- IndexTTS 端点（经网关 `/api/indextts/*` 透传）：`/health`（同 netease 哲学，永远 200）、
  `/v1/catalog`（语种/滑杆范围/情感维度/**准入门槛**——门槛真源在服务端，坑 19）、
  `/v1/pipeline`、`/v1/warmup`、`/v1/unload`、`/v1/synth`（multipart，返回 base64 音频）
- Irodori 端点（经网关 `/api/irodori/*` 透传，阶段 30-2）：`/health`（永远 200；`loaded` 现在接引擎真值）、
  `/v1/catalog`（emoji 56 个 × 官方释义、caption 预设、步数档 `[20,40]` 默认 20、仅 `ja`、
  `max_ref_seconds=120` —— **前端不要自己抄一份**）、`/v1/warmup`（`?blocking=false` 后台加载；
  **已加载直接返回不拦**）、`/v1/unload`（回报 `freed_mb`）、`/v1/speakers`、
  `/v1/synth`（JSON body：`text/caption/num_steps/schedule/seed/duration_scale` +
  参考三选一 `ref_voice`（音色库 id）/`ref_path`/`speaker_id`（互斥）；返回 base64 PCM_16 WAV。
  **长尾护栏（阶段 30-3）**：响应带 `steps_requested`/`steps_used`/`retried`/`downgraded_at_segment`/
  `timeout_sec`；超时 504 `IRODORI_TIMEOUT` 带 `details.retry_suggestion.num_steps`；
  护栏参数在 catalog 的 `guard` 段 —— 前端不要写死 20 / 180）。
  错误码：`NO_JA_ONLY` / `REF_REQUIRED` / `REF_CONFLICT` / `REF_TOO_SHORT` / `VOICE_NOT_FOUND` /
  `TEXT_TOO_LONG` / `VRAM_INSUFFICIENT`(503) / `ENGINE_BUSY`(409，含「上一次仍在收尾」) /
  `ENGINE_LOAD_FAILED`(503) / `IRODORI_TIMEOUT`(504)
- Irodori 训练端点（阶段 30-5/30-6/30-7 **均已落地**，经 `/api/irodori/*` 透传）：
  `POST /v1/train/plan`（**只体检不执行**：三步状态 + 数据诊断 + 步数档/估时 + batch 推荐预览）、
  `POST /v1/train/upload`（multipart + zip，落 `<data_dir>/uploads/<dataset_id>/`）、
  `POST /v1/train/prepare`（入队跑 S1+S2，返回 job；**与推理互斥**，入队前会卸载常驻模型、
  结束后 `release_idle_vram()` 归还 allocator 缓存）、
  `POST /v1/train`（**S3，30-6 已落地**：`plan→train→save→register` 四阶段 job；
  入队前卸载推理模型 + 按 **batch 分档**的准入；自动 batch 探测可显式 `batch` 跳过）、
  `POST|GET /v1/train/auto_batch`（默认按空闲显存给启发式推荐，`probe=1` 才真跑两步量峰值）、
  `GET /v1/train/datasets`、`GET /v1/jobs[/:id]`、`POST /v1/jobs/:id/cancel`（终态幂等）。
  产物：`<data_dir>/trainings/<dataset>-<job>/checkpoint_final.speaker.safetensors`
  → 复制到 `<data_dir>/speakers/<speaker_id>.speaker.safetensors`（`/v1/synth` 的 `speaker_id` 直接认它）
  → 可选登记进音色库的 `speaker_embeds`。
  训练错误码：`TRAIN_MANIFEST_EMPTY`(422，**守卫一**) / `TRAIN_NO_SOURCE` / `TRAIN_MULTI_SOURCE` /
  `TRAIN_NO_DATA` / `DATASET_ID_INVALID` / `DATASET_NOT_FOUND` / `JOB_CANCELLED` / `JOB_NOT_FOUND` /
  `METADATA_BROKEN` / `CODEC_LOAD_FAILED`(503)
- DDSP-SVC 训练端点（trainer 原生，经网关 `/api/sovits/*` 透传；阶段 44）：
  `POST /v1/svc/train/plan`（**只体检**：语料条数/最短片段/时长约束/F0 依赖/预训练权重/
  步数与存档间隔/显存/产物目录）、`POST /v1/svc/train`（`JobKind.SVC_TRAIN` 入训练池；
  产物 `model_*.pt + config.yaml` 同目录落到 `models/ddsp-svc/<name>/`）。
  `device=cpu` 是零显存排障通道（子进程隐藏 CUDA，fp32，很慢）；GPU 走
  `engines.acquire("svc_train")`（别名→train，6144MB 静态门槛）。任务取消会终止整棵进程树。
- 音色库端点（网关原生 `/api/voicelib/*`，阶段 26补7，**不依赖任何 Python 服务**；
  阶段 30-4 追加片段端点 `POST|PATCH|DELETE /:id/ref-clips[/:index]` 与
  `GET /:id/ref-clips/:index/audio`，字段契约见 `server/src/services/voiceLibrary.ts` 的兼容铁律）：
  `GET /`、`GET /:id`、`GET /:id/audio`、`POST /`（原始字节体 + 查询参数元数据）、`POST /source`、
  `PATCH /:id`、`POST /:id/audio`、`DELETE /:id`；trainer 的 `/v1/voices*` 保留且读写同一份数据（坑 27）
- GPU 进程端点（`/api/resources/gpu-processes`，阶段 26补9）：GET 列进程（pid + 显存读数，WDDM 拿不到为 null）；
  `POST /gpu-processes/kill {pid}` **手动停止**——护栏：pid 须在强刷后的 nvidia-smi 快照里、
  系统关键进程名单与网关自身一律拒绝；界面入口是 ResourceBudget 的「显存监控」小窗（右键行 → 停止）

### 数据模型

- 前端契约：`app/src/types/sovits.ts`（与后端 `trainer/app/models.py` 一一对应）
- 网易契约：`app/src/types/netease.ts`（与后端 `netease/app/models.py` 一一对应，**改一边必改另一边**）
- IndexTTS 契约：`app/src/types/indextts.ts`（与后端 `indextts/app/api.py` 返回一一对应，同上规矩）
- **结果列表底座**：`app/src/hooks/useResultStack.ts` + `app/src/components/features/ResultStack.tsx`
  —— 所有模块的结果栏都走这两个；别在某个页面再自造单值结果 state（见坑 18）
- **文件/文件夹拖拽底座**：`app/src/hooks/useFileDrop.ts`
  —— 全站 13 处上传点都展开它的 `rootProps`（含 `accept` 过滤、`input.files` 回填、目录递归）；
  新增上传入口请复用它，别再手写一遍 dragover/drop（见坑 25）
- **资源预估底座**：`app/src/lib/resources.ts` + `app/src/components/features/ResourceBudget.tsx`
  —— 显存门槛**只从服务端取**（trainer `/v1/engines`、`netease /health`），前端只留兜底常量；
  内存由网关 `/api/health` 的 `host` 提供（见坑 19）
- 持久化：
  - 音色库：仓库根 `voicelib/`（网关与 trainer 共享，跨模型通用，见坑 27）
  - 服务端：`trainer/.data/`（outputs、jobs、experiments、uploads）；
    `irodori/.data/`（**jobs** 任务表、**uploads** 训练语料、**datasets** 整备产物 manifest+latents、
    **speakers** 30-6 的 `.speaker.safetensors`）
  - 浏览器：`localStorage`（设置）+ `sessionStorage`（训练/批量会话）+ IndexedDB（历史）

## 决策与坑

### 已做决策（含原因）

| 决策 | 原因 |
| --- | --- |
| **本地引擎选型（阶段 27–28）：GPT-SoVITS 不迁 Genie-TTS；dots.tts 试点已作废；日语走 Irodori** | 阶段 27 源码核查 + 本机实测双重否掉 Genie：它没有任何情感参数（与 GSV 同靠参考音频），无训练、无 `top_k/temperature/seed/speed`、只支持 V2/V2ProPlus，实测 CPU RTF 0.85 反而慢于 GPU 的 0.46；它唯一真实收益是**零显存 + 7.5s 冷启动**，属于「备援第四服务」范畴而非架构替换。dots.tts 的 `<emo>` 编辑实测有效（F0 106→222.8、`<rate>` 精度 ±2%）但需两段式 + q8 净占 ~6.3GB，**用户 10.08 裁决"Genie-TTS 与 dots.tts 弃用，不考虑了"**。接力评估的 Irodori-TTS（阶段 28）在"情感明显操控"这条诉求上实测最强且最快（emoji/caption 有量化差异、int4 6 步 RTF 0.121），代价是仅日语 + 男声 emoji 失效 + Windows 依赖链（坑 33） |
| 模型管线**常驻内存**，不每次 subprocess 调 CLI | 官方 `inference_cli.py` 每次重加载 4 个模型（约 1 分钟），本地试听不可用 |
| Python 服务生命周期交给**启动编排器**（concurrently），不由网关托管 | 网关在 dev 下被 `tsx watch` 重启，若托管 Python 会连带重启（改一行代码等 40 秒重加载） |
| 网关代理用 `node:http` + `pipe` 而非 `fetch` | 音频上传（multipart）与流式（NDJSON）需要原始字节流，pipe 天然支持 |
| 官方能力清单只写一处：`trainer/app/sovits/catalog.py` | 版本/语种/预训练权重映射散落各处会导致升级时漏改 |
| 错误响应必须带 `hint` | 只报 `message` 用户无从下手（实测：用户对着「不支持合成语种 undefined」完全懵） |
| 渲染错误用错误边界兜底 | React 渲染抛错会卸载整棵树 → 纯白页面，无信息 |
| 术语提示：桌面悬浮 / 触屏点击 | Radix Tooltip 在触摸设备体验不可靠（悬浮不存在） |
| 资源站入口：顶栏常驻「资源库」**下拉面板**（26补7 常驻 → 26补9 面板化） | https://res.acgnai.top/ 等调研结果收进 `lib/resourceHub.ts`（五分类 20 条，已核实/未核实标记）；点开是滚动展开栏，音色库页右侧 1/3 内嵌同一份数据。旧版散落三处页内的形态已废。外部链接一律新窗口 + `noopener noreferrer` |
| 音色库导航独立成组（阶段 26补9） | 「音色库 · 跨模型共享 → 音色库管理」不再挂在 GPT-SoVITS 组下（存储早已跨模型，挂在下面继续误导）；GPT-SoVITS 组的训练入口改名「音色微调训练」保留——**改名区分，不是删入口** |
| **音色库独立于 GPT-SoVITS：共享存储 `voicelib/` + 网关托管接口**（阶段 26补7） | 音色库曾住在 trainer :9881 里，而 GPT-SoVITS 默认停用 —— IndexTTS / 网易页选一段参考音频竟要把整个 GPT-SoVITS 拉起来。现在数据在仓库根 `voicelib/`，常驻的网关直接供 `/api/voicelib`；trainer 同读一份，合成/批量按 voice_id 解析不受影响。时长/采样率改由浏览器探测（Node 无 soundfile），迁移由网关首访触发（旧索引改名保留） |
| 网易合成默认档位 **balanced**（非官方默认） | 官方默认 `num_beams=3` 会让 T2S 自回归跑三条候选（约 3 倍代价），是本机「慢」的主因之一；`balanced=(1,18)` 明显更快。档位定义在 `netease/app/routers/confucius.py::QUALITY_PRESETS`，要回官方默认选 `quality` |
| **第二套本地 TTS（IndexTTS-2.5）定位为「补充」** | 0.8B / BF16 / 官方 RTF 0.2065（4090 数据），**阶段 26 本机实测：暖态 RTF ≈ 2.2，显存被抢时 5~14；常驻实测约 5.3 GB（远超 2~3 GB 估计）**。独有价值是**情感向量 / 拼音注音 / 语速倍率**这类精细可控。但它只有 5 语种，跨语种弱于网易 → 不抢主服务位置。已全链路接入（服务 + 网关透传 + 前端页 + 资源管控，`docs/INDEX-TTS-INTEGRATION.md` 阶段 0~2 完成） |
| **主力模型不由我们预设**，交给「启动预加载选择」 | 用户 2026-10 裁决：网易 vs IndexTTS 谁当主力由**使用测试**决定。所以不做硬编码默认，改为开机时让用户选一个模型预加载（显存一次只够一个）。实现见 `server/src/services/preload.ts` + `StartupPreloadDialog`；新增模型只需往 `MODELS` 账本加一项 |
| 预加载顺序 **先让位 → 再检查 → 最后加载** | 反过来会因为另一套还占着显存导致检查必然失败，还会误导用户以为卡太小。这个顺序写在 `preload.ts` 的注释里 |
| 网易模块**不进 Provider 抽象**、独立成 `netease/` 运行时 | 上游要求 py≥3.10 + torch≥2.5 + cu≥12.6，与 trainer 的 py3.9/torch2.0 互斥（`MODERN-TTS-FEASIBILITY.md` 已论证）；它是本地引擎不是云端 BYOK，塞进 Provider 抽象反而要特化密钥态 |
| R2T2 走**子进程 worker**（stdin/stdout JSON 行协议） | vLLM 引擎要求 `__main__` 环境启动（上游 README 明确警告）；worker 自成主进程规避，还能用 `NETEASE_R2T2_PYTHON` 独立解释器解决依赖冲突 |
| **官方 GPT-SoVITS 管线移入独立 worker 进程**（2026-11，方案 B） | 官方 `AR/modules/activation.py` 在 **import 期**执行 `F.multi_head_attention_forward = <patch>`，改的是 torch 模块级单例 —— **整理 sys.path、摘 sys.modules 都救不了**，只能靠进程边界。踩到的坑是 RVC 变声报 `NameError: _in_projection`（补丁函数漏了这个名字，而 fairseq `MultiheadAttention` 恰好走那条分支）。顺带把 `bootstrap.install()` 的永久 `os.chdir` 也关了进去。**对外契约零变化**：`pipeline.py` 变同签名代理，`api.py`/`inference.py` 调用点一行未改；`/health` 只追加 `worker_alive`/`worker_error`/`worker_pid` 三个字段。完整设计与 139 项验证见 `docs/ENGINE-ISOLATION.md` |
| `bootstrap.install()` 加 `chdir=False` 默认参数，**`sys.path` 注入仍在主进程** | `os.chdir` 是会话级的、会改变主进程的相对路径语义，必须搬走；但 `sys.path` 得留 —— UVR5 / ASR 的脚本通道要 `from tools.uvr5.vr import ...`。只有 `worker/server.py::main()` 传 `chdir=True` |
| worker **按文件路径**启动，不用 `-m app.sovits.worker` | 整合包解释器是 embedded distribution（`runtime/python39._pth`），**完全忽略 `PYTHONPATH`** 且不给 `-m` 提供 `sys.path[0]` —— 用 `-m` 会以「No module named 'app'」死在我们的代码之前。按路径启动时 Python 会把该文件所在目录放进 `sys.path`，项目根由 `__main__.py` 自己补 |
| worker **懒启动**（第一次进入推理才拉） | 服务启动时不拉起，免得拖慢 `/health` 探活与前端首屏；`--warmup` 可提前摊掉首载的 24 s |
| **IPC 超时必须长于业务锁等待上限** | 同步路 330 s（> `SYNC_LOCK_WAIT_S=300`），否则 worker 健康地排队时会被主进程误判成超时。流式不设总超时，改逐块软超时（首块 120 s / 之后每块 30 s，出块即续期） |
| worker 崩溃**不自动重载模型**，只退避重启 | 冷启动 30~90 s + 2~4 GB 显存，自动重载会把「worker 反复崩」放大成「服务器反复 OOM」。退避 1/2/4/8/16/32/60 s，连续失败 5 次停止自动重启 |
| 退避窗口内的重试**等待**而不是立刻 503 | 「崩溃后马上重试」是最正常的行为；退避的目的是防 OOM 放大，不是拒绝对外服务。上限 10 s，超过才报错 |
| 网易两引擎**进程内互斥**，跨进程显存协调暂不做 | 8 GB 卡同时常驻 GPT-SoVITS + 1.3B LLM 本就不现实；先靠加载前空闲显存检查 + 明确报错兜底 |
| ~~网易模块 opt-in~~ **已改为主服务**（2026-10） | 免转写克隆 + 14 语种是日常合成的最优路径；`npm run dev` 现在会拉起它，网关仍**无 supervisor**（只转发不托管生命周期） |
| `dev:netease` 走 `--skip-if-missing` | 主服务也要照顾「没装权重」的机器：没 `netease/.venv` 或端口已被占用时安静跳过，不再崩掉一个 dev 窗格 |
| 网易不可用时**明确报错 + 给切换入口**，不自动回落 | 沿用现网哲学：不静默降级。页面给出「改用 GPT-SoVITS 批量合成」按钮，用户自己决定 |
| **跨运行时资源仲裁**：网关做仲裁器，只作用于自有服务 | trainer / netease / indextts 的引擎互斥互相看不见（跨进程）。仲裁器（`server/src/services/arbiter.ts`）在开跑前卸载**其余所有端**的常驻模型，并带心跳复检。**硬边界**：只向 `SOVITS_URL` / `NETEASE_URL` / `INDEXTTS_URL` 三个回环地址发请求（非回环直接拒绝），不扫描进程、不 kill PID —— 用户要求的「绝不触及系统外进程」落在代码里。**例外（阶段 26补9）**：显存监控小窗的 `POST /gpu-processes/kill` 可以杀外部进程，但只杀**用户亲眼选中**的 pid（快照核对 + 系统关键进程拒绝），与仲裁器的自动行为无关 |
| **GPT-SoVITS 默认停用**，生命周期交给网关按需拉起（2026-10） | 8 GB 显存装不下两套常驻模型；报错里让用户「先关掉 GPT-SoVITS」却没有入口可以关，等于给了个做不到的建议。`npm run dev` 不再拉起它，用户在设置里开；代价是 `tsx watch` 重启网关时子进程一起回收（开关是开的会自动再拉起） |
| TTS 默认 **fp16**，且只转三个大户（T2S / S2A / w2v-bert） | 上游全 fp32 约 7.5 GB，8 GB 卡必 OOM；BigVGAN / CAMPPlus 只占 0.45 GB / 几十 MB，留 fp32 反而避开两处 dtype 冲突（见坑 15） |
| 上游推理配置**不直接用**，复制成绝对路径副本再交给上游 | `inference_config.yaml` 里 `tokenizer_path` / `w2v_stat` 是相对路径、按 CWD 解析；服务从项目根启动就会找不到 |
| 权重下载**自己写脚本**，不用 `huggingface-cli download --local-dir` | 上游只认 HF 缓存（坑 13），且需要按实测速度在 ModelScope / 代理 / 直连之间选路（坑 14） |
| **Irodori 推理链路的四条小决策（阶段 30-2 / 30-3）** | ① **校验顺序 = 请求校验 → 显存准入 → 互斥**：改了请求就能修好的错（路径写错/非日语）不该被显存状态挡住；② **catalog 常量从上游源码 ast 解析**（emoji 全集在 `duration.py`、官方释义在 `gradio_emoji_palette.py`），不 import torch/gradio，上游升级自动跟随；③ **并发合成一律 409 拒绝而非排队**：8GB 卡排队第二条也是显存抖动，让调用方自己串行；④ **长尾护栏只做「段间降步 + 放弃收尾」，不做「超时后自动重跑整条」**：`sample_rf` 的循环没有任何回调 hook，跑起来的 CUDA 采样杀不掉，重跑会与孤儿抢上游 `_infer_lock`；整条重跑交给客户端按钮 |

### 已知坑（重要，改代码前先看）

1. **`start.bat` 必须存成 GBK / ANSI，且不能 `chcp 65001`**
   cmd 解析 bat 时会按字节 seek（`goto` / `call` / `for /f` 都会触发），UTF-8 多字节中文会让偏移算错，表现为某些行被从中间截断执行（`call :check_port` 变成 `eck_port`、`echo` 前缀被吃掉）。转码方式见 `.gitignore` 同目录说明，编辑后务必保持 ANSI。

2. **PowerShell 的 `$HOME`、`$PID` 是只读自动变量**
   用作变量名会直接报错。本项目脚本里已改用 `$SovitsHome`、`$targetPid`。

3. **`AudioPreDeEcho._path_audio_` 的 `vocal` / `ins` 参数顺序与 `AudioPre` 相反**
   官方源码注释「3个VR模型vocal和ins是反的」。`uvr_cli.py` 一律用**关键字参数**调用来规避。

4. **`tools/uvr5/vr.py` 用相对导入**（`from lib.lib_v5 import ...`）
   必须把 `tools/uvr5` 放进 `sys.path` 才能 import。

5. **Python 3.9 限制**
   - Pydantic 模型里不能写 `X | None`，必须 `Optional[X]`
   - `asyncio.Queue` 在 **构造时绑定事件循环** → 必须在 FastAPI lifespan 内创建，服务启动前建好会永远停在 `queued`

6. **前端弹窗重复触发的根因**
   `useSynthesis` 返回展开字面量（每次渲染新对象），而「已等待 N 秒」计时器每秒 setState → 依赖整个 controller 的 effect 每秒重跑 → toast 每秒弹一次。**依赖必须写成具体的 `controller.error`**。

7. **模型版本大小写**
   前端 model id 是小写（`gpt-sovits-v2proplus`），服务端版本名是混合大小写（`v2ProPlus`）。直接把后缀当版本名会报「未知模型版本」。现已双向处理：前端 `fields.version` 优先 + 大小写不敏感匹配，服务端 `catalog.resolve_version()` 归一化。

8. **`FormData.append(name, undefined)` 会写入字符串 `"undefined"`**
   音色库的 `prompt_lang` 曾因此入库成脏数据，导致每次合成都报「不支持合成语种 undefined」。写入端与读取端现在都做归一化（`normalize_prompt_lang`），历史脏数据会在服务启动时自动纠正并落盘。

9. **BS-RoFormer 在本机不可用**
   整合包里有权重但缺同名 `.yaml`，被模型扫描标为 `available=false`。官方推荐它是人声分离首选，本机只能先用 HP2 / HP5。

10. **`tools/denoise-model/` 是空目录**
    现有「语音降噪」阶段依赖的 FRCRN 模型不在本地（会尝试联网下载）。UVR5 的 DeEcho / ONNX 去混响模型在本地，可替代。

11. **训练顺序与官方建议相反**
    ~~我们是 `s1(GPT) → s2(SoVITS)`~~ **已修复（阶段 6）**：现为 `s2 → s1`（官方顺序）。
    「训完 SoVITS 重新提取语义 Token」评估过、不需要 —— `3-get-semantic.py` 用官方底模
    （`pretrained_s2G`）提取语义 Token，GPT 训练不依赖 SoVITS 微调产物。详见 `training.py` 模块注释。

12. **R2T2 的可用性要分两层说（2026-10 修正，之前判错了）**
    原结论「Windows 装不了 vLLM → R2T2 整个不可用」**过重**，实际是：
    - `pyproject.toml:67-69` 默认依赖 `qwen-asr[vllm]`（所以官方两条路都是 Linux：
      `INFER_MODE` 只有 `stream_vllm/onetime_vllm`；Docker 用 `qwenllm/qwen3-asr`）；
      但 **extra 可拆** —— 装 `qwen-asr==0.0.6`（纯 Python wheel，`py3-none-any`，Windows 可装，
      已验证下载）就走 transformers 后端；
    - `r2t2/r2t2_asr.py:23` `from qwen_asr.inference.qwen3_asr import Qwen3ASRModel`，
      `:189` `class R2T2ASRModel(Qwen3ASRModel)` —— **继承**，transformers 后端天然可用；
    - 但 `:267/352/527/621/802` 有 **5 处** `if self.backend != "vllm": raise ValueError(...)`
      → **流式被代码写死成 vLLM-only**。
    所以：**离线转写 Windows 原生可行**（我们没接，是判死刑导致的损失）；
    **流式转写 Windows 原生不可能**，只能 WSL2 / Docker。
    8 GB 卡上跑这条路径的已知代价（他人实测）：显存槛 ~5.5/6.5 GB、`SEGMENT_LENGTH=240` 外层切块、
    `MAX_INFERENCE_BATCH_SIZE=1`（默认 32 会爆 KV cache）、首 token 慢（torch 分配池未预热，
    预热一条空音频可规避）。
    官方 README 写明 `_, text = asr.streaming_transcribe(seg, state, max_new_tokens=4)`
    —— **增量文本在返回值的第二个元素**，不是从 `state` 读；定稿是 `finish_streaming_transcribe(state)`
    之后读 `state.text`。`r2t2_worker.py` 已按此改（`_coerce_text()` + `_state_text()` 兜底）。
    **已接入（阶段 41）**：离线转写走 transformers 后端 + 独立解释器 `netease/r2t2-venv`
    （qwen-asr 钉死 transformers==4.57.6，与 TTS venv 的 4.52.4 互斥 —— 这就是独立 venv 的原因），
    worker 按 8 GB 口径落地：`max_inference_batch_size=1`、bf16（不支持退 fp16）、
    **外层 240 s 分段**、加载后静音预热、时间戳明确报错。真机转写验证见 PROGRESS 阶段 41。
    ⚠️ 流式仍 vLLM-only：Windows 没有发行包，本机这条链路要 WSL2 / Docker 才能跑。

13. **Confucius4-TTS 的权重只能走 HF 缓存**
    `confuciustts/cli/inference.py` 里 T2S / S2A 是硬编码 `hf_hub_download(repo_id, filename)`、
    CAMPPlus 同理，本地 `netease/models/Confucius4-TTS/` 放得再全也没用 —— 它照样会重新下载。
    所以权重探测查的是 **HF 缓存**（`_hf_cached()`），下载脚本会把文件按 `blobs/` + `snapshots/` +
    `refs/` 铺进去并用真实 etag 命名。改这条之前先看 `netease/README.md`「权重落在哪」。

14. **`hf-mirror` 与本版 huggingface_hub 不兼容**
    上游把 huggingface_hub 钉在 0.36.2，它对 `hf-mirror` 的 HEAD 请求拿到 **308 Permanent Redirect**
    （`requests.head` 默认不跟随），表现为 `LocalEntryNotFoundError`。
    实测链路速度：ModelScope 6~11 MB/s > 本机代理 2 MB/s > 直连 0.2 MB/s（还会撞 Xet CDN 的 SSL 错）。
    `scripts/download_netease_weights.py` 按这个顺序自动选路，`--proxy` 可指定代理。

15. **fp16 不能只调 `.half()`**
    上游不指定 dtype 全 fp32（约 7.5 GB，8 GB 卡必 OOM），但它有五处**硬编码 fp32 输入**
    会立刻让半精度模型炸（`RuntimeError: expected scalar type Float but found Half` =
    半精度模块收到 fp32 输入）：w2v 的 `input_features`、semantic_mean/std、参考 mel、
    CAMPPlus 风格向量，以及 `DummyPositionEmbedding.forward` 里写死的 `dtype=torch.float32`
    （它替换了 GPT2 的 wpe，zeros 一加就把整条序列抬回 fp32）。
    `tts_engine._enable_fp16()` 只转三个大户（T2S / S2A / w2v-bert），BigVGAN 与 CAMPPlus 留 fp32，
    再用薄包装把这几处边界对齐。改动前先读那段注释。

16. **写盘前必须把音频压成 float32**
    fp16 精度下上游返回的可能是 float16 数组，`soundfile` 不认 float16，会报
    `Format not recognised`。`tts_engine.generate()` 里统一 `np.asarray(..., dtype=np.float32)`。

17. **Windows 下 `torch.cuda.mem_get_info` 看不见别的进程占的显存（已修）**
    实测同一时刻：**torch 报 7099 MB 空闲，nvidia-smi 只报 2238 MB**（三次采样稳定，差 4.9 GB）。
    WDDM 下 cudaMemGetInfo 是「本进程的虚拟视图」，浏览器 / 模拟器 / GPT-SoVITS 占的全都不算进去。
    **后果**：准入检查形同虚设 —— nvidia-smi 只剩 2.6 GB 时空闲检查照样放行，模型靠抖动真加载起来了，
    然后第一条合成跑了 **378 秒**（正常 RTF 2.0~2.5，那条 RTF 49）。
    **已修**：`netease/app/hardware.py` 的 `vram_mb()` 改用 nvidia-smi 的 `memory.free`，
    torch 的读数保留在 `torch_free_mb` 做对照；两者差 >1 GB 时，报错文案直接说
    「有 N MB 被**其它进程**占用」。nvidia-smi 不可用时退回 torch。
    **trainer 侧已同步改**（2026-10 拍板）：`trainer/app/runtime.py::free_vram_mb()`
    同样改为 nvidia-smi 优先 → 退回 torch，并新增 `vram_free_mb_torch` 对照字段
    （引擎准入 / 队列准入 / `/health` 都随之变准）。实测：改前报 7099 MB，
    改后报 2550 MB ≈ nvidia-smi 的 2544 MB。
    ⚠️ 副作用：门槛数值（训练 6144 等）原本按乐观口径定，现在判定**更严格** ——
    这符合 trainer 自己的哲学（宁可多等，也不让任务跑到一半 OOM），但行为确实变了。

18. **结果不能再用单值 state 存，统一走 `useResultStack`**
    旧写法是「一个页面一个 `result` state，新的来了直接覆盖」，而且 `useSynthesis` 还会
    **顺手把上一条的 Blob 地址 revoke 掉**，连历史记录都救不回来。现在所有结果栏都走
    `useResultStack`（push/remove/clear，默认 12 条），只在**淘汰或用户显式删除**时才释放资源。
    三个容易踩的点：
    - `App.tsx` 按导航键**条件渲染页面**，切走就卸载 → 结果必须落在模块级缓存或 sessionStorage，
      不能只活在组件里（hook 已经处理，别绕过它自己写 state）；
    - Blob / ObjectURL 类结果**不能**配 `serialize`（刷新后地址必然失效）；
    - 预览用的 Blob 地址（例如变声页的源音频）会被下次选文件回收，入栈时要**另开一个快照地址**。

19. **资源预估的门槛值必须在服务端，前端只留兜底常量**
    各引擎的显存门槛是 `trainer` 引擎注册表里的数据（训练 6144 / UVR5 4096 / SoVITS 3072 …），
    网易 TTS 的门槛在 `netease/app/tts_engine.py::REQUIRED_VRAM_MB`。前端若另写一份，
    改了后端不改前端就会给出**错误的预估**，比不给预估更糟。
    `app/src/lib/resources.ts` 的顺序是：服务端值 → 兜底常量（注释里标了来源与实测依据）。
    内存例外：三个进程同机，**只有网关看得到全貌**，所以由网关 `/api/health` 的 `host` 提供。

20. **`express.json()` 挂载顺序现在管三条代理**
    `/api/sovits`、`/api/netease` 与 `/api/indextts` 都挂在 `express.json()` 之前（index.ts 内有注释）。新增代理路由时
    再犯「multipart/NDJSON 被 body-parser 消费」的老错，症状是上传与流式全部 400/空体。

21. **音色库的 `audio_path` 是服务端磁盘路径，不能当 URL 用**
    `resolveAudioUrl(voice.audio_path)` 会拼出 `/api/sovits/F:/…/xxx.mp3` → 404。
    可访问的地址只有试听那条：`/v1/voices/{id}/audio`（音色库页与网易合成页现都走它）。
    **同一处还有第二个坑**：`catch (e) { if (e instanceof RequestError) ... }` 会把
    fetch 层的普通 Error 静默吞掉，表现为「按钮闪一下、什么都没发生」——
    失败必须一律转成带 `hint` 的结构化错误再展示（阶段 23 已在网易合成页修）。

22. **`/v1/weights` 的 `default` 与 `pretrained` 必须是同一口径的路径**
    设置页权重面板拿 `default.*` 作下拉的选中值、拿 `pretrained.*` 作选项值；
    一个绝对一个相对时 Radix 匹配不上，**两个下拉框显示为空白**（看起来像「没有权重」）。
    现两边都是 `installation.path()` 的绝对形式。

23. **GPT-SoVITS 的 `enabled` 开关在进程就绪之前就已落盘**
    `setEnabled(true)` 先写 `server/.data/sovits-service.json` 再 `ensureStarted()`，
    而 Python 侧冷启动要数十秒。所以任何「看到 enabled 就认为没事了」的逻辑都会误判 ——
    `SovitsServiceNotice` 现在必须同时看 `starting`（本页正在开启就先留着给进度）。

24. **显存准入门槛按推理精度分档（已修，2026-10）**
    nvidia-smi 口径改对之后（坑 17），6144 MB 这个**按 fp32 估的**门槛套在默认 fp16 上，
    等于把 8 GB 卡的主服务锁死 —— Windows 桌面（MyDockFinder / explorer / webview）常驻就吃掉
    2.9~5 GB，GPT-SoVITS 一启动预加载再占约 1.8 GB，空闲常年只有 1~3 GB。
    现 `netease/app/tts_engine.py::required_vram_mb(precision)`：fp16 → **5120**（实测峰值 4.9 GB），
    fp32 → 6144 原值；预热与合成两条准入路径、`/health` 的 `tts_required_vram_mb`、
    catalog 的 `required_vram_mb` 都按实际精度取值（坑 19：真源在服务端，前端只有兜底常量）。
    ⚠️ 分档只是不再按错口径拦人，**不等于这台机器一定跑得起来**：桌面把卡占满时空闲仍不足 5 GB，
    得用户自己关占显存的程序。R2T2 的准入仍用 `REQUIRED_VRAM_MB = 6144`，本次未动。

25. **拖拽导入必须走 `app/src/hooks/useFileDrop.ts`，别各自写 onDrop**
    三个容易漏的点（阶段 24 踩过）：
    - **文件夹只能靠 `webkitGetAsEntry`**：`dataTransfer.files` 对目录只给一个 0 字节壳，
      里面有什么要 `createReader().readEntries()` **分批读到返回 0 条为止**（一次不一定返全）。
    - **拖完要回填 `input.files`**（`applyFilesToInput`）：原生控件靠它显示文件名，
      不回填就一直写着「未选择任何文件」，看着像没成功。
    - **`dragleave` 要用深度计数器**：指针掠过子元素会反复触发，直接置 false 会让高亮狂闪。
    `AppShell` 上有一层全局 `preventDefault` 兜底 —— 落在上传区之外的误拖，浏览器默认会
    把整个 SPA 导航走（表单状态全丢）。新增上传点只要展开 `rootProps` 就自动带上过滤与回填。

26. **IndexTTS 的显存画像与「自己拦自己」的准入 bug（阶段 26 实测）**
    - 0.8B / BF16 **实际常驻约 5.3 GB**（nvidia-smi 加载前后差值），不是官方口径能推出来的 2~3 GB
      —— 准入门槛已按此校准为 **5500**（阶段 40，坑 79；原 3072 在 6 GB 极限卡上会放进假死）。
    - 准入检查必须**先看模型是否已常驻，已加载就跳过** —— 否则模型加载后空闲显存必然低于门槛，
      合成会被**自己的常驻显存**拦死（VRAM_INSUFFICIENT，正是坑 24 在网易侧修过的同款问题）。
    - warmup 首跑约 4 分钟，**大头是上游对辅助模型的 ModelScope → hf-mirror 网络探测超时**，
      权重其实全在本地（探测失败后回退读本地），真·加载仅约 10 秒。断网机器上会更久。
      ⚠️ 阶段 40 核查：上游只在 `checkpoints/hf_cache/{w2v-bert-2.0,bigvgan,campplus_cn_common.bin}`
      **缺目录/缺文件时**才触发 `ensure_models_available()` 网络探测——现权重齐了这条已自然消失；
      再遇慢 warmup 先查这三个路径在不在，别急着改代码。
    - RTF 对「当时有多少程序在抢显存」极度敏感：暖态 2.2，桌面占满时 5~14。对比网易（稳态 2.0~2.5）
      时**必须在同一台机、同一种桌面状态下测**，不然结论会错。

27. **音色库是两份进程共写的同一份 JSON（阶段 26补7）**
    网关（Node）与 trainer（Python）都读写 `voicelib/voices.json`。规矩只有一条：
    **任何一次 persist 之前必须先看到磁盘上的最新表** —— trainer 侧 `VoiceLibrary._refresh()`
    按 mtime 在每次读写前刷新，网关侧干脆每次操作都重读文件。绕过这条（比如给 trainer 加缓存表）
    会让 trainer 把网关侧新增的音色**整表覆盖丢**。
    另外两点：迁移（`trainer/.data` → `voicelib/`）只由网关首访触发，只跑 trainer 不跑网关的机器
    会看到空库（旧索引改名 `.migrated-to-voicelib` 保留，起一次网关即恢复）；
    音频时长/采样率由**浏览器**探测后随创建请求带上（Node 没有 soundfile），curl 直连时可为空。

28. **跨引擎测量的两条协议铁律 + Genie-TTS 没有情感控制（阶段 27 实测）**
    做引擎对比时踩到两个会让结论失真的坑，下次直接照这条来：
    ① **响度阈值必须自适应**。各引擎输出电平差一个量级（网易峰值可到 0.9，GPT-SoVITS 常出 0.02），
      用绝对 rms 阈值会把「轻声但有效」的合成判成静音——第一版就把三个正常样本误报成退化。
      正确做法：阈值取该文件 90 分位帧能量的 25%。
    ② **参考音频必须配它自己的转写**。给音色库原声喂 IndexTTS 句子的文本，GPT-SoVITS 会输出
      20+ 秒近静音——那是 prompt 文本错配，不是引擎坏了，别把它当缺陷写进报告。
    ③ 一条事实核查结论，省得再调研：**Genie-TTS 完全没有情感控制**（全仓库只有 README 注释提到
      「参考音频用于情感克隆」，机制与 GPT-SoVITS 相同），它是 GPT-SoVITS 的 ONNX CPU 推理器 +
      权重转换器，无训练、无 `top_k/temperature/seed/speed`、只支持 V2/V2ProPlus，且版本靠 `.pth`
      体积 >150MB 猜（我们的 `s2Gv2Pro.pth` 155MB 会被误判）。`jieba_fast` 在 PyPI 从未发过 wheel
      → Windows `pip install genie-tts` 必挂；`import genie_tts` 缺资源时会同步 `input()` 阻塞，
      并在 GBK 控制台直接崩在导入期。评估与本机实测数据见 `docs/GENIE-DOTSTTS-EVALUATION.md`，
      基准脚本与音频样本在仓库外 `F:\schoolCompWorks\clone\_bench\`。

29. **GPT-SoVITS 的 MHA 补丁会污染同进程的 RVC（变声必崩）**
    `GPT_SoVITS/AR/modules/activation.py:14` 在 **import 期**执行
    `F.multi_head_attention_forward = multi_head_attention_forward_patched`，
    把 torch 的多头注意力全局换成它的 KV-cache 版。而补丁文件
    `AR/modules/patched_mha_with_cache.py` 只 import 了 `_in_projection_packed`，
    **漏了 `_in_projection`** —— 后者只在 `use_separate_proj_weight=True`（q/k/v 投影分开传）
    分支被用到。GPT-SoVITS 自己的 AR 走 packed 分支碰不到，所以官方链路上永远不暴露；
    RVC 的内容编码器是 **fairseq 的 HuBERT**（`infer/modules/vc/utils.py::load_hubert`），
    正好走 separate 分支 → 变声一开始就 `NameError: name '_in_projection' is not defined`。
    **修法（官方整合包零改动）**：`trainer/app/torch_compat.py::ensure_mha_patch_complete()`
    往补丁函数的 `__globals__` 补回该名字（torch 2.0.0 里在 `torch/nn/functional.py:4790`，
    缺失时回退到等价的三次 `F.linear`）。三处调用点：`vc/bootstrap.prepare_env()`、
    `vc/pipeline.VcEngine._context()`（**每次**变声前——补丁可能是 RVC 之后才被装上的，
    只在初始化补一次不够）、`svc/bootstrap.ensure_import_path()`。
    排障出口：`GET /v1/vc/catalog` 的 `mha_patch` 字段（`patched` / `in_projection_bound`）。
    验证脚本 `trainer/.tmp/check_mha_patch.py`（整合包 python 跑，能复现 NameError 并验证修复）。
    教训：三个上游共用**一个进程**时，"全局 monkey patch" 是隐性耦合，排查时先看
    `F.multi_head_attention_forward.__module__` 这类被换掉的全局对象。
    **已根治（2026-11，方案 B）**：GPT-SoVITS 现跑在独立 worker 进程里，补丁不再出那个进程，
    主进程的 `F.multi_head_attention_forward` 始终是原生实现。`torch_compat` **保留**
    （仍是对「未来某个引擎又打补丁」的兜底），但 RVC 路径已不再依赖它。
    见 `docs/ENGINE-ISOLATION.md`。

30. **worker 的 stdout 会被官方 `print` 污染**
    `TTS.py` 里有 `print(f"first_package_delay: ...")`、`print("%.3f\t%.3f\t...")` 等调试输出。
    worker 用 stdout 跑 JSON-lines 协议，这些 print 会插进协议流里把行撕开。
    **修法**：`protocol.isolate_stdout()` —— `os.dup(1)` 存下真 stdout 作为协议私有通道，
    再把 fd1 `dup2` 到 stderr，最后 `sys.stdout = sys.stderr`。于是官方 print 和日志
    统统走到 stderr（由主进程加 `[sovits-worker]` 前缀转发），协议通道干净。
    这是「必须踩一次才会想到」的坑：只重定向 `sys.stdout` 不够，C 层 fd 也得换。

31. **整合包解释器是 embedded distribution，忽略 `PYTHONPATH`**
    整合包里 `runtime/python39._pth` 内容只有 `python39.zip` / `.` / `import site` 三行。
    后果有二：(1) **完全忽略 `PYTHONPATH`**；(2) 不给 `-m` 提供 `sys.path[0]`。
    所以 `python -m app.sovits.worker` 会以「No module named 'app'」死在我们的代码之前
    —— 连错误都传不出来，对外表现只是「worker 启动超时（300 秒内未收到 ready）」。
    **修法**：按**文件路径**启动 `[python, "-u", "<abs>/__main__.py"]`，
    `__main__.py` 里自己把项目根 `sys.path.insert(0, ...)`。诊断方法：
    打印 `sys.path[:8]` + `cat runtime/python39._pth`。

32. **状态镜像的读取顺序会导致「服务撒谎」**
    `Pipeline.status()` 里若先把 `payload = self.state.to_dict()` 取好、**再**刷新 worker
    存活状态，返回的就是一帧过期快照 —— worker 刚猝死时 `loaded` 还是 `True`，
    `/health` 谎报「已就绪」，前端显示绿色，用户一点合成立刻 503。
    **修法**：(a) 刷新必须在 `to_dict()` **之前**；(b) 把「worker 死 → 模型没了」
    收口成 `PipelineState.mark_worker_lost()` 一个方法，供 `status()` /
    `_raise_worker_gone()` / `unload()` 三处共用（原来三处各自手改字段，漏一处就退化）。
    注意不能只靠发请求时才纠正 —— worker 自己猝死时没人发请求，
    只有读线程看到 EOF，必须让 `/health` 这条读路径负责纠正。

33. **Irodori-TTS 若要接入：Windows 三个必踩坑（阶段 28 本机实测）**
    ① **`prepare_manifest.py` 在 Windows 会静默空转**：datasets 的 Audio 解码走 torchcodec，
      cu128 索引没有 Windows wheel → 结果是 `seen=16 written=0 skipped_audio=16`、**退出码 0、
      manifest 0 字节**（上游 issue #40 的本地复现）。任何训练前必须断言 manifest 行数 > 0，
      否则会"跑一整晚训练了个空数据集"。绕法已验证可用：直接用
      `irodori_tts.codec.DACVAECodec.encode_file()` 编 latent，按官方 schema 手写 JSONL。
    ② **`torchaudio.load` 在本机直接 ImportError**（torch≥2.9 把它整个委托给 torchcodec），
      而读参考音/编 latent 都走这条路。基准脚本用 `_bench/shim/sitecustomize.py` 换成 soundfile；
      正式接入应在自己的服务里显式用 soundfile/ffmpeg，别依赖 torchaudio.load。
    ③ **emoji 情感控制对男声基本无效**（复现 issue #9）：同一批 emoji 打在男声参考音上，
      F0 全锁在 110.3–111.9Hz（跨度 1.6Hz）。我们音色库是男声 ⇒ UI 文案只能承诺"节奏与插入音"，
      不能写"男声情感操控"。另：⏩/🐢/👂 三条在女声上也没兑现（语速 5.25≈基线 5.26、能量没降）。
    附带：`dacvae` 与 `silentcipher` 是 **git-only 依赖**（PyPI 没有），github.com 直连不通时走
    codeload tarball；`sample_rf` 有**偶发长尾**（实测 89.17s 合成 4.96s，只在某个 seed 复现，
    降到 20 步即绕开）→ 服务侧必须有超时 + 重试。全部数据见 `docs/IRODORI-TTS-EVALUATION.md`。

34. **DDSP-SVC 的 `.pt` 不是自包含的：必须配同目录 `config.yaml`（阶段 27补4 实测）**
    RVC 的 `.pth` 自带版本/采样率信息，DDSP-SVC 的 `.pt` **只是纯权重** —— 采样率、编码器
    （`contentvec768l12tta2x`）、F0 提取器、`block_size` 全在同目录的 `config.yaml` 里。
    少一个都加载不了。这决定了三件事：① 导入入口**必须同时收两个文件**（只收 `.pt` 会得到
    一个「看得见、选不了」的幽灵条目）；② `catalog.list_models()` 把无 config 的标 `available=False`
    并给 hint；③ **删除必须成对删**（只删 `.pt` 会留下孤儿 config）。
    另一个连带坑：DDSP-SVC 官方导出的权重**几乎都叫 `model.pt`**，真正区分音色的是
    **所在目录名**（`<expdir>/model.pt`）——`describe_model()` 因此改成「在自有子目录时用目录名当 id」，
    否则多模型会在下拉框里挤成一堆 `model`，且 `id` 不唯一会让 `/models/load` 的 `model_key` 解析命中错条目。

35. **删模型端点要加「边界检查」，不能只按 id 删（阶段 27补4）**
    `DELETE /v1/svc/models` 的 `model` 参数接受「id / name / 绝对路径」三态（与 `/models/load` 口径一致），
    但**路径形态必须做归属校验**：只有落在 `catalog.model_dirs()` 之内的文件才允许删。
    否则一个传错路径的请求就能删掉用户任意位置的 `.pt`。实测：传 `vendor/rvc/.../not-ours.pt`
    会返回 `ok=False` + 明确理由，且文件原封不动。

36. **`audio/io.py::save()` 有两个独立缺陷，都是「照搬旧习惯」造成的（阶段 27补5，2026-10）**
    用户主诉「音频增益过大，全部失真」，根因在**第一个**；排查时又撞见**第二个**。

    **① 整数输入被强转 float32 → 100% 削波成方波。**
    RVC 的 `vc_single()` 返回的是**已缩放到 ±32768 的 int16**
    （`vendor/rvc/infer/modules/vc/pipeline.py` 末尾 `(audio_opt * max_int16).astype(np.int16)`）。
    原写法 `np.asarray(data, dtype=np.float32)` 把 `24351` 交给 soundfile ——
    而 soundfile 的**浮点约定是 [-1, 1]**，于是单样本直接顶满量程。
    实测对照：int16 原样写 absmax=0.7431 / 削波 0.00%；强转 float32 后 absmax=1.0000 / 削波 **100.00%**。
    修法：`np.issubdtype(array.dtype, np.floating)` **分流** —— 浮点规整成 float32，整数保留原 dtype。

    **② 多声道数组被 `.T` 转置 → libsndfile 直接拒绝。**
    `soundfile >= 0.12` 的 `sf.write` 要 **frames-first**（`(N, channels)`）；
    老版 librosa 习惯的 `(channels, frames)` 已经不认。原来的 `array.T` 对单声道 `(N,)` 无影响
    （`ndim == 1` 不转置），但立体声 `(N, 2)` 会被转成 `(2, N)` = **2 帧 × 80000 声道**，
    报 `LibsndfileError: Format not recognised`。变声主路径是单声道，所以这个坑一直没暴露。
    修法：删掉转置，只 `np.ascontiguousarray`；`ndim > 2` 明确抛 `AudioError`。
    回归锁：`.tmp/verify_vc_audio.py`（10 项，含「channels-first 必被拒绝」与「旧写法必 100% 削波」两条反证）。

37. **FastAPI 端点的 `payload: Any` 必须显式写 `Body(default=None)`（阶段 27补5）**
    裸 `def f(payload: Any)` 会被 FastAPI 当成**必需的 query 参数**，
    前端发 JSON body 就报 `422 VALIDATION_ERROR: query.payload Field required`。
    踩中的 7 个端点：`/v1/vc/merge`、`/v1/vc/train/plan`、`/v1/vc/train`
    （`routers/vc.py`）与 `/v1/asr/plan`、`/v1/asr/models/load`、`/v1/asr/train/plan`、`/v1/asr/train`（`routers/asr.py`）。

38. **同步端点里 `asyncio.Event()` 会炸：anyio 工作线程没有事件循环（阶段 27补5）**
    FastAPI 把同步端点丢进 anyio 线程池执行，那里没有「当前事件循环」，
    无参 `asyncio.Event()` 内部调 `get_event_loop()` → `RuntimeError: There is no current event loop
    in thread 'AnyIO worker thread'`。表现为「一提交训练就 500」。
    双管齐下修：① `Scheduler.start()` 记 `self._loop = asyncio.get_running_loop()`，
    `submit()` 用 `_make_cancel_event()` 在该 loop 上建 Event
    （3.9 没有 `Event(loop=...)`，构造后重绑 `event._loop`）；② 受影响的端点改 `async def`。

39. **`torch.save(payload, "路径字符串")` 在 Windows 上对中文名有奇偶陷阱（阶段 27补5，最迷惑的一个）**
    torch 的 `PyTorchFileWriter` 在 Windows 上用 **UTF-16** 打开路径，
    文件名里**奇数个非 ASCII 字符**时必然越界一格 →
    `RuntimeError: File ... cannot be opened.`，**偶数个则完全正常**。
    实测「验收二轮_训练_流水线」这个含奇数个中文字符的名字 100% 失败，换个偶数名就过 ——
    与路径长度、目录是否存在都无关，逐字符扫描才确认是奇偶规律。
    **修法：`with open(path, "wb") as h: torch.save(payload, h)`**（走文件对象，绕开字符串路径）。
    已改：`vc/lora.py::save_adapter()`、`vc/merge.py`。

40. **RVC 官方 mel 配置的口径必须照抄 `infer-web.py`，不能从 ckpt 里猜（阶段 27补5）**
    `ckpt["config"]` 的布局（`vendor/rvc/infer/lib/train/process_ckpt.py::savee()`）是：
    `[-1] sampling_rate`、`[-2] gin_channels`、`[-3] spk_embed_dim`、`[-4] upsample_kernel_sizes`（**是 list**）、
    `[-5] upsample_initial_channel`、`[-6] upsample_rates` ——
    **里面根本没有 `hop_length` / `n_mel_channels`**，必须去读官方 `configs/<v1|v2>/<sr>.json` 的 `data` 段。
    目录选择照抄官方 `infer-web.py`：`if version19 == "v1" or sr2 == "40k": config_path = "v1/%s.json"` ——
    **40k 走 v1 目录**（`n_mel_channels=125`、`hop_length=400`），与 v1 的 48k/32k 都不同。
    另一个易错点：config 文件名是 `40k.json` 而 ckpt 里存的是赫兹 `40000`，需要做 `"40000" → "40k"` 归一。
    误用 `cfg[-4]`（`upsample_kernel_sizes`，list）当 hop_size 会报
    `TypeError: int() argument must be ... not 'list'`。

41. **`svc_infer` 的产物路径嵌在 `artifacts.artifacts` 里，`urls` 却在外层（阶段 27补5）**
    前端展示「运行产物 + 本地路径」时最容易在这里漏掉路径。真实落库形状是：
    ```
    { "job_id": ..., "artifacts": { "vocal": "F:\\...\\song_vocal.wav", ... },
      "stages": [...], "urls": { "vocal": "/files/svc/<id>/song_vocal.wav", ... } }
    ```
    成因：`cover.py::run_cover()` 返回 `{"artifacts": {...}, "stages", "elapsed_s"}`，
    `routers/svc.py` 的 runner 直接 `{"job_id": ..., **result, "urls": urls}` 抛给队列。
    而 `vc_infer` 是扁平的（顶层直接 `output` + `urls.output`）—— **两类任务形状不同**。
    所以 `app/src/hooks/useVcRunHistory.ts::collectTracks()` 必须同时看顶层与内层 `artifacts`，
    且只接受「像盘符路径或 `/files/` 开头」的字符串，否则 `sample_rate` / `stages` / `info` 会被误当产物。
    回归锁：`.tmp/verify_run_artifacts.py`（20 项，覆盖 vc_infer 单产物 / 翻唱三轨 / 直接转换 / 四类边界）。

42. **资源预估的「重复扣账」：引擎已加载时不能再算 `空闲 − 需求`（阶段 27补6，2026-10 用户主诉）**
    主诉「网易模型显存空出来，模型已经预热成功加载后，上方检测又显示不够了
    （实际应该是自己的模型在跑，自己把自己检测到了）」。
    **读数没错，是算式错了**：引擎常驻后它自己占的那几 GB 已经反映在 `vram_free` 里，
    `estimateTask()` 再减一次需求就是**把模型自己当成了占用者**。
    实测复现（`loaded=True`、`free=807 MB`、`tts_required_vram_mb=5120`）：
    `807 − 5120 = −4313 → insufficient`，界面显示「还差约 4.3 GB」——与用户截图「还差约 4.8 GB」同量级。
    **修法（`app/src/lib/resources.ts::estimateTask()`）**：`engineLoaded` 时**不做减法**，
    `vram_free < 512` 才降级 `tight`；未加载时保留原算式。
    **字段名三个服务各不相同，别想当然**：
    网易 TTS → `engines.confucius_tts.loaded`；网易 ASR → `engines.r2t2.model_loaded`（**不是 `loaded`**）；
    IndexTTS → `engine.loaded`。
    **联动刷新同样关键**：`ResourceBudget` 原来只在挂载时 `refresh()` 一次，
    而页面挂载时父组件的 `engine` 还是 `null`、预热完成后才变 `true` ——
    只看第一次会永远停在「未加载」的旧算式上。修法是拿
    `loadedKey = ${neteaseTtsLoaded}|${neteaseAsrLoaded}|${indexttsLoaded}` 做 effect 依赖
    （用 `firstLoad` ref 跳过挂载那一次，避免开局打两次请求）。
    回归锁：`.tmp/verify_vram_estimate.py`（11 项：6 条纯算式 + 5 条真实 `/health` 核对）。

43. **`shutdown()` 只杀 `this.child` → 外部实例永远关不掉（阶段 27补6，2026-10 用户主诉「网易进程关不掉，想切换 IndexTTS 无法切换」）**
    服务有**三条启动路径**：① 网关 spawn（`this.child` 有值）；② `npm run dev` 的 concurrently 起的；
    ③ 用户手动 `node scripts/netease.mjs` 起的。②③ 都让 `this.child === null`，
    旧实现「`!child` 就放弃」→ **开关写成了 `enabled: false`，进程却还活着**。
    现场取证：`server/.data/netease-service.json` 是 `enabled: false`，9882 端口 PID 16780 仍 LISTENING，
    切 IndexTTS 时两个服务抢显存。
    **修法**：`shutdown()` 补第二路「**按端口反查 + 项目归属校验**」（`server/src/lib/processOwnership.ts`），
    先杀 `child`、再杀端口上能确认归属的。原界面的「外部实例请去终端 Ctrl+C」是**错误引导**，已改为读 `status.shutdownNote`。
    实测：关闭后显存 **6985 → 1059 MiB**（释放约 5.8 GB），端口释放。
    `sovits.ts` 有**同样的缺陷**（`shutdown()` 也只杀 `child`），已一并修。

44. **进程归属识别：宁可漏杀，不可错杀（阶段 27补6）**
    `lib/processOwnership.ts::classify()` 按可信度从高到低排五条判据：
    ⓪ **服务 `/health` 自报 PID**（最硬，为此给 netease / indextts 的 `/health` 都加了 `pid` 字段）；
    ① 命令行指向 `<root>/scripts/<name>.mjs`；② 项目绝对根路径 + 服务标识词；
    ③ **相对路径形态** `python netease/server.py`（正则必须是 `<hint>/server.py`，不能只凭 `server.py`——太泛会误伤别的项目）；
    ④⑤ 解释器 `ExecutablePath` 落在项目根内 + 服务标识词 / 入口脚本。
    **③ 是实测补的**：命令行 `"...Python312\python.exe" netease/server.py` 既无绝对路径也无 `scripts/`，
    判据 ①② 全命中不了，导致一次关停演练失败（`ours=false` → `stopped:false`）。
    **硬约束：判不了归属的进程一律不动** —— 停错别人的进程比「关不掉」严重得多。

45. **Windows 上必须 `taskkill /t /f`，且注意三代嵌套（阶段 27补6）**
    实测进程树是 `python.exe(监听者) ← python.exe ← node.exe`，真实监听者是**第三代**。
    只杀 node 会留下两个孤儿 python 继续占端口与显存；`child.kill()` 同理杀不干净。
    另注：`"/health` 自报的 `pid` 与 supervisor 的 `status().pid` **不是同一个** ——
    实测 node 包装进程 40640，真正监听的 python 是 38924，正因如此才需要自报 PID 这条判据。
    **调试侧**：Bash 工具跑 `powershell` 拿不到 stdout（安全策略），`wmic` 在 Win11 已移除，
    要用 Win32 API（`ctypes.CreateToolhelp32Snapshot`）或 Node 的 `execFile` 读进程信息。
    **`npx tsx` 脚本 `process.exit(0)` 会把 spawn 的子进程一起带走** ——
    后台起服务必须 `run_in_background=true` 并让脚本挂住（`await new Promise(() => {})`），
    `nohup ... &` 也会随命令结束被回收。

46. **侧栏状态与设置页开关必须共用同一个事实源（阶段 27补7，2026-10 用户主诉）**
    主诉「左侧状态栏显示网易已就绪，但设置页显示未启动，那到底是启动还是没启动？」
    —— 这不是两个 bug，是**同一个状态被两套独立探活各自缓存**：
    * 侧栏只探 `netease /health`（判「权重装了没 / 包能不能 import」），**完全不读 `enabled`**；
    * 设置页读 supervisor 的 `enabled` 与 `reachable`。
    `npm run dev` 用 concurrently **无条件**起 `dev:netease --skip-if-missing`，而 `enabled` 默认 `false`
    —— 所以「进程在跑 + 开关是关的」是**开发模式下的常态**，不是偶发。
    **修法（`app/src/App.tsx`）**：侧栏判定改成两级 —— 先问 supervisor 的 `enabled`
    （用户意图，唯一事实源），`enabled=true` 才去探 `/health` 判 ready / incomplete；
    `enabled=false` 一律 `offline`。设置页的 Badge 也统一到 `enabled && reachable` 口径
    （原来只看 `reachable`），并在 `enabled=false && reachable=true` 时补一句
    「检测到未托管的进程仍在 :9882 上运行」把实情说清。

47. **网关的状态接口必须「读时现探」，不能吐缓存（阶段 27补7）**
    `/api/netease/service` 与 `/api/indextts/service` 原来直接返回 `supervisor.status()`，
    而 `reachable` 只在 supervisor 自己的启动/关停流程里更新过 ——
    网关起来后从没探过就是初始的 `false`。于是出现
    「端口上明明有进程在跑，接口却报 `reachable=false`」，把界面上「未托管进程」的提示也吞掉了。
    修法：GET 处理器 `await supervisor.probe()` 再返回。
    **`/api/sovits/service` 本来就有这一行**（`await sovitsSupervisor.probe()`），
    netease / indextts 是漏网的那个 —— 新增服务接入时记得对齐。

48. **开关切换要广播，否则界面滞后一个轮询周期（阶段 27补7）**
    侧栏探活是 30s（就绪后）/ 10s（未就绪）轮询。用户点了设置页的开关后，
    侧栏要等下一轮才翻转，观感就是「点了没反应」。
    修法：`lib/localService.ts` 导出 `notifyServiceEnabledChanged()`，
    设置页 / 资源卡 / IndexTTS 页在所有 `toggle` 成功后调用；
    `App.tsx` 用一个 `serviceChangedTick` state 订阅 `service-enabled-changed` 事件并放进
    三个探活 effect 的 deps —— 事件一来 effect 重建、旧定时器被 cleanup 回收、立刻重探。

49. **RVC 的 `VC.get_vc(sid)` 拼的是 `f'{weight_root}/{sid}'` —— 嵌套模型加载的关键（阶段 30 / P0）**
    `vendor/rvc/infer/modules/vc/modules.py` 里：
    ```python
    person = f'{os.getenv("weight_root")}/{sid}'
    self.cpt = torch.load(person, map_location="cpu")
    ```
    改前 `pipeline.load()` 传的是 `str(path.name)`（只有文件名），而 `weight_root` 固定为
    模型库根目录 —— 于是**模型在子目录里时拼出来的路径根本不存在**，加载必然失败
    （实测：10/10 嵌套模型全部拼不出路径）。
    **修法（无需改上游）**：加载前把 `weight_root` 与 `index_root` 都设成
    **模型自己所在的目录**，`sid` 仍只传文件名：
    ```python
    os.environ["weight_root"] = str(path.parent)
    os.environ["index_root"] = str(path.parent)
    self._vc.get_vc(str(path.name))
    ```
    `index_root` 同理 —— 官方 `get_index_path_from_model()` 在它下面递归找 `.index`。

50. **多根搜索时，`find_model` 必须「逐根先精确后递归」，不能「所有根先精确再统一递归」（阶段 30 / P0）**
    错误写法（每根都只试相对路径，全部试完再统一递归）：
    ```python
    for root in roots:                     # ← 先跑完所有根的精确匹配
        if (root / name).is_file(): return root / name
    for root in roots:                     # ← 才轮到递归
        ...
    ```
    后果：`.data/vc/models/lenai.pth`（扁平、低优先级根）会抢在
    `models/RVC语音模型/MYGO全员/乐奈/lenai.pth`（嵌套、高优先级根）之前命中 ——
    用户在新根或嵌套目录里放的同名模型**永远选不中**。
    正确写法是**逐根闭环**：在同一个根里先试精确路径、再递归匹配，都不中才换下一根。

51. **换扫描根必须同时保留「兼容读取的旧位置」，且网关与引擎两侧的根列表要逐一对应（阶段 30 / P0）**
    直接换根会让既有模型全部「消失」（用户会以为数据丢了）。
    定为三根并存：`models/rvc/`（规范，写入根）→ `models/RVC语音模型/`（用户的组织方式）
    → `trainer/.data/vc/models/`（旧根）。
    **两侧必须对齐** —— 实测网关只配 1 个旧根时它看到 10 个、trainer 看到 18 个，
    结果是「引擎能加载但界面看不见」的错位；补齐后两侧都是 18。
    配置入口：trainer 用 `Settings.rvc_model_search_dirs`（`RVC_MODEL_DIRS` 可覆盖），
    网关用 `MODEL_CATEGORIES[].legacy_dirs`。

52. **路径边界检查要把「路径 == 根本身」算在界内（阶段 31 / P1）**
    `assertInsideCategory` 里写成 `relative !== '' && !startsWith('..')` 是错的：
    `path.relative(root, root)` 返回 `''`，于是**根本身被判成越界** ——
    实测后果是「把扁平旧根里的模型迁走」这种合法操作被自己的安全检查全部拒掉
    （8 个模型报「路径不在任何搜索目录内」）。
    正确写法：`relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))`。

53. **迁移要按「模型的文件」搬，不能按「目录」搬（阶段 31 / P1）**
    扁平布局下多个模型共用一个目录，若按目录整体搬，会把同目录里别的模型一起卷走。
    正确做法是只搬 `model.files` + 该模型自己的 sidecar。
    （配套设计：`ModelEntry.single_model_dir` 决定 sidecar 放目录级 `.meta.json`
     还是 `<stem>.meta.json` —— 否则同目录多模型会共用一份元数据、互相覆盖显示名。）

54. **Windows Git Bash 的 curl 会把 UTF-8 命令行参数转成 GBK 再发送（阶段 31 / P1 实测）**
    用 `curl -d '{"name":"改名后"}'` 测接口，中文在服务端会变成 `U+FFFD` 替换字符
    （3 个汉字 → 6 个 `\xef\xbf\xbd`），看起来像服务端编码 bug，**其实是测试工具的锅**。
    另：URL 里放未编码的中文会让 Node 的 HTTP 解析器直接回 **400 且无 body**（不是业务错误）。
    → 手工测接口请用 Python `urllib` + 显式 UTF-8 编码；前端 `fetch`/`URLSearchParams` 本身没问题。
    回归脚本已按此实现（`.tmp/verify_model_manage.py`）。

55. **任务产物里的 `urls.<key>` 是「服务内相对路径」，直接塞给 `<audio src>` 必然 404（阶段 32 / P2）**
    `/v1/jobs` 回的是 `/files/vc/<job>/converted.wav`，浏览器要的是 `/api/sovits/files/...`。
    vite 只代理 `/api`，网关根下也没有 `/files` 挂载 —— 所以**必须过 `resolveAudioUrl()` 补前缀**。
    阶段 27补5 的 `RunResultCard` 当时是直接用的原始值（同一条链路上的坑 27 复发），
    现在 `collectTracks()`（`@/lib/jobArtifacts.ts`）统一收口，变声 / 翻唱 / 产出记录页共用后一并修复。
    实测：`HEAD /api/sovits/files/vc/<job>/converted.wav` → 200 `audio/wav`。

56. **「历史记录」≠「全部产出」：本地引擎的产物根本不在 IndexedDB（阶段 32 / P2）**
    MiMo 的合成走浏览器库（IndexedDB），而 RVC / DDSP-SVC / GPT-SoVITS / UVR5 / ASR 的产物
    一律落在服务端 `trainer/.data/jobs/*.json`。**不是没记录，只是没有页面去读它。**
    `GET /v1/jobs` 不带 `kind` 就返回全部类型（`limit` 上限 200），产出记录页的数据源一直是现成的。

57. **注册表 id 与引擎 id 是两套，不能直接混用（阶段 33 / P3）**
    注册表用「按目录派生的稳定 id」，而 RVC 引擎 `find_model()` 认的是**主权重文件名的茎**。
    实测比对：`/v1/vc/catalog` 的 13 个 id 与注册表主权重茎集合**完全一致（diff=0）**，
    所以变声页用 `engineKeyOf()` 派生回引擎 key 即可 —— **不要**把注册表 id 直接传给引擎端点。
    DDSP-SVC 反过来：它的 load 收**绝对路径**，直接用 `files[role=primary].abs`。

58. **RVC 全量训练（`mode=full`）改前是「必挂」的，三个独立失败点（阶段 29）**
    ① `train.py::get_hparams()` 无条件读 `logs/<exp>/config.json`，而我们**从不生成**；
    ② 底模写死 `assets/pretrained_v2/f0G32k.pth`，本机**只有 40k**（`f0G40k` 69.7MB / `f0D40k` 136.3MB）；
    ③ 官方命令里的 `-sw` 我们没传，`-l` / `-c` 被写死。
    现在：`write_train_config()` 按官方规则（`v1` 或 `40k` → `configs/v1/<sr>.json`）生成配置；
    `resolve_pretrained()` 找不到底模就**不带 `-pg/-pd`**（官方做法，等于从零训）而不是拼不存在的路径。

59. **采样率 × 版本不是任意组合：40k 必须配 v1（阶段 29）**
    官方 `infer-web.py:555` 的硬性规则：`version=="v1" or sr=="40k"` → `configs/v1/<sr>.json`。
    本机 `configs/` 实际只有 **v1: 32k/40k/48k、v2: 32k/48k** —— 所以 `v2 + 40k` 是非法组合。
    预检 `training.preflight()` 会在**入队前**拦掉（`/v1/vc/train` 直接 400），plan 接口返回同样的结论。
    另外：**本机现成可跑的只有 40k + v1**（32k / 48k 没底模，会从零训练）。

60. **换数据源之前先确认「旧位置」已被注册表读到，否则模型会凭空消失（阶段 33 / P3）**
    DDSP-SVC 的模型一直放在 `trainer/.data/svc/models` 与 `models/checkpoints/ddsp`
    （引擎侧 `svc/bootstrap.py::model_dirs()`），而注册表只扫 `models/ddsp-svc/` ——
    直接换源的话 `total` 从 1 变 0。已给该类别补两根兼容根（RVC 在 P0 踩过同一个坑，坑 51）。
    **下一个要接数据源的类别，先跑一遍 `GET /api/models?category=<key>` 与引擎目录比对数量。**

61. **RuntimeSupervisor 的 flag 文件缺失时会 fallback 到 `defaultEnabled`（阶段 30-2 实测）**
    `server/.data/<id>-service.json` 不存在 ≠ 停用 —— netease 的默认值是 `true`，
    临时把 flag 移开再起网关，它照样把网易服务拉起来（且 `scripts/netease.mjs` 被 supervisor
    spawn 时**不带** `--skip-if-missing`）。测网关要么保留 flag 原样，要么测完
    `taskkill /t /f` 清理拉起的进程树。另：Git Bash 里 `taskkill /t` 的 `/t` 会被
    MSYS 转成路径 `T:/` 报「无效参数」—— 前面加 `MSYS_NO_PATHCONV=1`。

62. **从上游源码取常量做 ast 解析时，`X: tuple[...] = (...)` 是 `ast.AnnAssign` 不是 `ast.Assign`**
    Irodori 上游的 `ALLOWED_ANNOTATION_EMOJIS` 与 `EMOJI_PALETTE_ITEMS` 都是**带注解赋值**
    （阶段 28 的 56 个 emoji 白名单 + 45 条官方释义就藏在这两处，而这两个模块分别
    `import torch` / `import gradio`，catalog 不能直接 import）。第一版只认 `ast.Assign`
    静默解析出 0 个 emoji —— 回归锁在 `.tmp/verify_irodori_infer.py` A8/A9。
    以后凡是「不 import 上游、直接解析源码拿常量」的场景都用
    `irodori/app/catalog.py::_assign_targets()` 这个双兼容写法。

63. **「超时预算」不能把一次性启动成本算进去（阶段 30-3 实测）**
    Irodori 首次加载模型要 20~30s。第一版把 `engine.load()` 也放在看门狗线程里，
    于是任何小于 30s 的预算都会在**首次请求**假超时 —— 实测 `IRODORI_TIMEOUT=3` 时
    第一次合成在 34.5s 后返回 504「已完成 0/2 段」，看起来像护栏误报，其实是加载吃掉了预算。
    修法：`load()` 移出看门狗（放在 `run_synthesis` 里、线程启动之前）。
    凡是「带墙钟预算的懒加载服务」都要先问一句：这个预算该不该包含加载？

64. **超时放弃请求时，合成权绝不能释放（阶段 30-3 实测）**
    `run_synthesis` 原来用 `except Exception: engine.release_busy()` 兜底，
    而 `IRODORI_TIMEOUT` 也是 Exception 的子类 → 超时返回 504 的**同时把锁放掉了**，
    下一个请求立刻拿到锁、与仍在收尾的孤儿线程一起抢上游 `_infer_lock`（8GB 卡上必然互相拖死）。
    修法：`except IrodoriError` 先判 `code`，超时**不释放**，留给工作线程在段间检查点
    退出时释放。验证锁在 `.tmp/verify_irodori_guard.py` C10（`try_acquire_busy()` 必须返回 False）。

65. **音色库是「两个进程写同一份 JSON」，新增字段必须两侧都认（阶段 30-4 实测）**
    `trainer/app/sovits/voices.py` 的 `_persist()` 是**按字段列表重建 JSON** 的写法，
    而 `_load()` 在发现历史脏数据（如 `prompt_lang` 是字面量 `"undefined"`）时会
    **自动落盘修正**。于是：网关（Node）写进 `voicelib/voices.json` 的新字段，
    只要 GPT-SoVITS 服务启动一次就可能被整体抹掉 —— 用户看到的是「长参考莫名其妙消失」。
    修法：Python 侧 `Voice` 也加这三个字段并全程透传，**缺失时不写键**（别塞 null/空数组，
    那会污染旧记录的磁盘形状）。回归锁在 `.tmp/verify_voicelib_py_compat.py` P8–P12。
    推论：**凡是两个进程共写的索引文件，加字段都要先问「另一边会不会重建它」**。

66. **上游静默跳过的坑，必须换成自己的硬断言（阶段 30-5 实测）**
    `prepare_manifest.py` 在 Windows 上 16/16 全跳过、**退出码 0、产出 0 字节 manifest**
    （torchaudio → torchcodec，cu128 无 Windows wheel）。所以我们自己调
    `DACVAECodec.encode_file()`，并在写完后断言 `written == 待编码条数`，
    不等就抛 `TRAIN_MANIFEST_EMPTY`(422) 且**删掉 `.part` 不留半份**。
    部分失败（18/20）与全失败同等处理 —— 只训一部分的后果和全不训一样是白跑。
    推论：**凡是「上游会静默跳过/静默降级」的批处理，收尾都要有一条自己的计数断言**。

67. **垫片要在**每一条**入口都装，不能只装在主入口（阶段 30-5 实测）**
    windecode 垫片原本只在 `create_app()` 里装。30-5 第一次真机验证时，
    直接调 `traindata.encode_manifest()`（脚本/单测入口）→ `torchaudio.load` 走 torchcodec
    → ImportError → 20/20 全失败（还好守卫一把它拦住了，不然会误判成数据问题）。
    修法：`encode_manifest()` 里**幂等地再装一次**（`install()` 本身幂等）。
    推论：**全局垫片（monkeypatch 类）要在每个「可能成为入口」的函数里兜一次**，
    成本是一次 `if _STATE["checked"]`。

68. **id 要进目录名时，显式拒绝非法字符，别过滤后放行（阶段 30-5）**
    `dataset_id` 会拼进 `datasets/<id>/`。第一版把非法字符过滤掉（`../../evil` → `evil`），
    看着安全，实际是「用户传的 id 和他看到的目录名不一样」，排查时非常坑。
    改成**显式拒绝**并报 `DATASET_ID_INVALID`。zip 上传同理：必须校验解压目标
    `resolve()` 后仍在目标目录内（zip 条目名可以写 `../../`）。

69. **`sys.path` 注入是准入动作，不是「加载模型」的副作用（阶段 30-6 真机踩到）**
    上游源码目录（`upstream/Irodori-TTS`）原来是 `engine.load()` 里顺手挂进 `sys.path` 的。
    于是**一个从未 warmup 过的新起服务**直接跑 `POST /v1/train/prepare` 会报
    `UPSTREAM_MISSING: No module named 'irodori_tts'` —— 30-5 的真机验证没踩到，
    是因为那次之前已经把推理模型加载过一遍。
    **修法**：改成公开的 `engine.ensure_upstream_on_path()`，推理侧与整备侧**各调一次**。
    推论与坑 67 完全同构：**全局副作用（垫片、路径注入、monkeypatch）要在每一条可能的入口都做**，
    不能指望别人先跑过一遍。

70. **manifest 里的 `latent_path` 是「相对 manifest 目录」，不是相对 cwd（阶段 30-6 真机踩到）**
    上游 `dataset.py::_resolve_latent_path()` 明确：非绝对路径就按 `manifest_dir` 拼。
    而训练跑在**另一个进程**里（cwd 未设，继承服务自己的），我第一版按 `Path(...).is_file()`
    从 cwd 判存在性 → 刚整备好的 6 条全被判成「latent 丢失」，报 `TRAIN_NO_DATA`。
    **凡是读 manifest 做校验的地方，都要照抄上游的解析口径**，不要自己猜。

71. **torch 的缓存分配器会把显存抱在手里不还 → 下一步被自己上一步卡住（阶段 30-6 真机实测）**
    整备（S2 加载 DACVAE）跑完后，Python 侧的 codec 对象已经释放，但 allocator 仍 reserved
    约 1.2GB，nvidia-smi 照旧算作占用：空闲从 **5261MB 掉到 4079MB**，紧随其后的训练被
    自己的上一阶段拦在准入门槛外（报错里还会误说成「被其它进程占用」）。
    **修法**：`engine.release_idle_vram()`（gc + `torch.cuda.empty_cache()`），
    在整备任务的 `finally` 里调（成功/失败/取消都覆盖）。
    推论：**8GB 卡上「分阶段的长任务」必须显式归还** —— 分配器的缓存是我们自己的账，
    不能算到用户头上。

72. **训练准入门槛要跟着 batch 走，不能给一个固定值（阶段 30-6）**
    方案 §6.3 原本给训练定了固定的 5120MB（按 batch 8 估）。用它在 batch 1/2 的跑局上拦人，
    就是拿大 batch 的需求去挡小 batch —— 与坑 24「显存门槛要按精度分档」是同一类错误。
    现为 `config.train_required_vram_mb(batch)`：batch 2 → 4630MB、batch 8 → 5410MB
    （阶段 28 净占画像，每样本约 130MB），下限 4200MB（基座本体就约 3GB）。
    推论：**凡是「会随请求参数变化」的资源需求，门槛都得参数化**，固定值只会误伤或放行错。

73. **「同名同形」的两个 JobStore：共用 hook，不共用组件（阶段 30-7）**
    GPT-SoVITS 的 `/v1/jobs` 与 Irodori 的 `/v1/jobs` 字段几乎一样（id/state/progress/logs），
    很容易想「直接复用 `JobPanel`」。但两者的服务不同，且 Irodori 多了业务阶段
    （plan / train / save / register）—— 硬塞进去就得往 `SovitsJob` 上挂一堆可选字段，
    **两边都变脏**。现在的切法是：轮询抽成 `useIrodoriJob` hook（同一个问题，只写一遍），
    面板各写各的（不同的数据，别互相迁就）。
    判据：**「逻辑一样」与「数据一样」是两件事** —— 前者抽函数，后者才共组件。

74. **「重试」要用失败那次的请求，不是当前表单（阶段 30-7）**
    撞长尾后的「重试（降步）」按钮，我第一版是拿当前表单重新构造 payload
    （`synth(suggestedSteps)`）—— 用户在失败后改过文本或参数的话，点「重试」
    会**静默换成一条新请求**，他还以为重试的是刚才那条。
    正确做法：把失败那次的 payload 存下来（`timedOutPayload`），重试时只在它上面改
    服务端建议的那一个字段（`withLowerSteps`）。
    推论：**重试 = 复现失败时的输入 + 最小改动**，不是「再点一次提交」。

75. **服务 id 这类「会拼进 URL」的字符串，要收敛成联合类型（阶段 30-7）**
    `runtimeServiceApi.state('irodori')` 如果写成 `string`，名字拼错只会得到一个 404，
    而且要等运行时才发现。收敛成 `type RuntimeServiceId = 'netease' | 'indextts' | 'irodori'`
    之后，新增第五个服务时**所有调用点一起报错**，改起来是编译期的事。
    同理也适用于「引擎名」「任务档位」这类会拼进路径或当键用的字符串。

76. **外层容器的滚动不能替代内层分组的不可收缩（阶段 30-7补，窄屏实测）**
    侧栏导航窄屏时是横向一排（`overflow-x-auto`），分组 `div` 是行内 flex 项 ——
    它们被压到**比内容还窄**（实测分组 132px、里面两个按钮却要 230px），而按钮自己
    `shrink-0` 不会缩，于是向右溢出、直接画到下一组的按钮上，**所有导航文字叠成一团**。
    修法：分组也加 `shrink-0`，让整条导航以自然宽度横向滚动。
    教训：**「可滚动的外层」管的是整体放不下，「不可收缩的内层」管的是每块自己不变形**，
    两层都要显式声明，缺一个就会出现这种「元素互相叠画」的布局事故。

77. **`AbortSignal.timeout(0)` 不是「不设超时」，是「0ms 后中止」（阶段 30-8 实测）**
    `preload.ts` 三处 warmup（netease / indextts / irodori）写了 `signal: AbortSignal.timeout(0)`，
    注释以为这是「不设超时」。Node 实测：3 秒才响应的请求在 **99ms** 就被 TimeoutError 打断 ——
    也就是说**启动预加载里所有走网络的 warmup 全都必失败**（只有 sovits 走 supervisor 幸免），
    此前没暴露只因预加载一直没被真用过。修法：想要「不设超时」就**不传 `signal`**（fetch 默认无限等待）。
    推论：**超时语义要查文档实证，别按直觉写** —— 想表达「不限时」的参数，写 0 往往是最快的死法。
    另注意 undici fetch 自带 headersTimeout（默认约 300s），warmup 超过它会以另一种方式挂；
    目前最慢的 warmup（indextts ~4min）在界内，若未来有更慢的加载要显式放大。

## 命令

| 用途 | 命令 |
| --- | --- |
| 安装依赖 | `npm run install:all` |
| **一键启动（推荐）** | 双击 `start.bat` |
| 开发模式 | `npm run dev`（并行起：本地模型服务 + 网关 + 前端） |
| 网易模块服务 | **已随 `npm run dev` 自动拉起**；单独重启用 `npm run dev:netease`（需先按 `netease/README.md` 建 venv + 下权重）。**阶段 26补3 起设置页有开关**（`GET/POST /api/netease/service`，网关托管；外部终端起的实例杀不掉进程，但会先卸模型归还显存） |
| GPT-SoVITS 服务 | **默认不启动**（显存留给主服务）；要用训练 / 批量 / 变声 / 翻唱时到**设置页**打开；想随 dev 一起起用 `npm run dev:all` |
| GPT-SoVITS 启停接口 | `GET/POST /api/sovits/service`（`{"enabled":true}`）；开关存在 `server/.data/sovits-service.json` |
| IndexTTS 服务 | `npm run dev:indextts`（第三个 Python 运行时：`indextts/upstream/.venv`，py3.11 + torch 2.8 cu128；端口 **9883**）；体检 `npm run indextts:check`；**阶段 26 起全链路已接入**（网关 `/api/indextts/*` 透传 + 前端「IndexTTS · 情感可控」页）；**设置页开关**（`GET/POST /api/indextts/service`，默认关） |
| IndexTTS 方案文档 | `docs/INDEX-TTS-INTEGRATION.md`（8 阶段计划；阶段 0/1/2 完成于 25，合成实测 + 透传 + 前端 + 资源管控完成于 26） |
| Irodori 服务 | `npm run dev:irodori`（第四个 Python 运行时：`irodori/.venv`，py3.12 + torch 2.10 cu128；端口 **9884**）；体检 `npm run irodori:check`；权重 `npm run irodori:weights`（`-- --training` 下训练档 bf16 2.9GB，**已下载完成**）；**30-2 起推理链路可用**（网关 `/api/irodori/*` 透传 + runtime/arbiter/preload 记账）；**30-7 起设置页有开关**（`GET/POST /api/irodori/service`，supervisor 默认停用）；前端两个页面（日语合成 / 音色固化训练）**已可用**，使用说明见 `docs/IRODORI-INTEGRATION.md`；推理链路验证 `python .tmp/verify_irodori_infer.py [--gateway]`（真合成段需显存 ≥4700MB）；训练链路验证 `python .tmp/verify_irodori_train_s3.py`（离线 68/68）与 `python .tmp/smoke_irodori_s3.py`（真机闭环，需空闲显存 ≥4.7GB） |
| 启动预加载 | `GET /api/preload/catalog`（各模型显存代价 + 当前余量）、`POST /api/preload`（执行）、`PUT /api/preload/preference`；偏好存 `server/.data/preload.json` |
| 网易模块体检 | `npm run netease:check`（或 `python scripts/preflight_netease.py [--allow-missing-asr]`；R2T2 段按后端分口径，子进程探 r2t2-venv 真实导入性） |
| 网易权重下载 | `npm run netease:weights [-- --proxy http://127.0.0.1:7890] [-- --include-r2t2]`（脚本幂等：已就位文件跳过，断点残件 .part 原子落盘——坑 83） |
| R2T2 离线转写 | 回归 `python .tmp/verify_r2t2_offline.py --runtime`（26 项，R5 触发真 load 验导入路径）；真机冒烟 `python .tmp/smoke_r2t2_transcribe.py [audio.wav] [--device cpu]`（GPU 模式内置 6200MB 显存护栏**且在进程内等窗口**，坑 78/114；`--device cpu` 走零显存排障通道 fp32——10.24 已双语实测通过，见坑 87/88）。**GPU bf16 已于 11.09 实测**：load 60s、8.4s 中文轻语 1.5s（RTF 0.18）、峰值净增 ≈6134MB、最低 free 82MB（坑 113） |
| 阶段 49 真机验证四件套 | `.tmp/gpu-verify-20261109/`：`verify_netease_warmup.py`（netease venv，验 `warmup_real` 与首条合成耗时）、`verify_indextts_segments_live.py`（indextts venv，验 5500 门槛 + `/v1/synth/segments`）、`verify_gsv5_live.py`（gsv5 venv，验 v5turbo GPU + unload 一次性成本）、`.tmp/smoke_r2t2_transcribe.py`（整合包 python）。前三者先用 `node scripts/{netease,indextts,gsv5}.mjs` 起服务，跑完脚本内会 unload；**服务要手动停**（gsv5 只 unload 会留 1.5GB，坑 112） |
| ASR 准入门槛回归 | `python .tmp/verify_asr_gate.py`（25 项，参数化表 + 引擎覆盖行为；trainer 真实口径用整合包 python 跑——阶段 42，坑 86） |
| ASR SenseVoice 路由/权重回归 | 整合包 python `.tmp/verify_asr_sensevoice.py`（catalog/readiness、ja 路由、backend/model 冲突、显式模型保护、缺权重 503、伪造本地快照识别、引擎层安全网；不加载模型、不吃显存。权重缺失时 14/14，权重就绪时 **12/12 + 2 SKIP**。阶段 44补2） |
| SenseVoice worker/HTTP 冒烟 | 整合包 python `.tmp/smoke_sensevoice_worker.py`（AsrEngine→新 venv worker，GPU 显存采样）与 `.tmp/smoke_sensevoice_http.py`（load→transcribe→unload，全 200）。真机结果：常驻 +1050 / 峰值 +1099MB，热态 zh/en 0.27~0.29s；需 GPU 空闲，测完自动 unload |
| DDSP-SVC 训练回归 | 整合包 python 跑：`.tmp/verify_svc_train.py`（13 项，真 CPU 训练 + 门槛参数化）/ `.tmp/verify_svc_train_http.py`（9）/ `.tmp/verify_svc_train_job.py`（8）/ `.tmp/verify_svc_train_cancel.py`（3）。脚本用 TestClient，**无需常驻服务**；夹具 `.tmp/svc_train_fixture.py` 自动生成 3/4 秒合成素材（阶段 44） |
| DDSP-SVC GPU 画像 | 整合包 python 跑 `.tmp/smoke_svc_train_gpu.py`（12 条 3.2s 合成素材 / batch 8 / fp16；GPU 预处理+训练+产物加载/转换，旁路采样 nvidia-smi 峰值；需 ≥3GB 空闲，产物落 `trainer/.tmp/ddsp_gpu/` 并移出受管模型库）；调度路径另跑 `.tmp/verify_svc_train_gpu_job.py`（6 项，CUDA + 真实 runner/调度器） |

| 能力网关回归 | `cd server && node_modules/.bin/tsx ../.tmp/verify_open_gateway.mts`（**30 项**，死端口+内置假上游，不吃显存——阶段 43 + 44补2 的 ASR 可用性；契约见 docs/OPEN-API.md） |
| worker 隔离验证（5 个脚本，共 139 项） | 先起服务 `./GPT-SoVITS-v2pro-20250604/runtime/python.exe trainer/server.py --port 19881 --no-open --no-warmup`，然后：`python .tmp/worker_smoke.py`（32 项，任意 py）、`python .tmp/verify_http.py 19881`（51 项）、`python .tmp/verify_recovery.py 19881`（14 项）；另两个用整合包解释器：`.tmp/verify_isolation.py`（12 项）、`.tmp/verify_synthesis.py`（30 项）。**脚本里都清掉了 `http_proxy`**（本机系统代理会拦 127.0.0.1） |
| 只起网关+前端 | `npm run dev:cloud` |
| CLI 单条合成 | `node scripts/say.mjs --model gpt-sovits-v2proplus --voice <id> --text "..." --out out.wav`（stdout 只有 JSON；用 npm 时加 `--silent`；见 `docs/CLI.md`） |
| CLI 批量合成 | `node scripts/say.mjs batch --voice <id> --file lines.txt --out-dir out/batch [--zip]`；`--plan` 只展开，`--sync` 同步等待 |
| 只起本地模型服务 | `npm run dev:sovits` |
| 环境体检 | `npm run sovits:check`（退出码 0 表示就绪） |
| 类型检查 | `npm run typecheck` |
| 前端 lint | `cd app && npx eslint <文件或目录>` |
| 构建 | `npm run build` |
| 生产单端口 | `npm run preview` |
| Python 侧语法自检 | 见 `trainer/.tmp/syntax.py`（若不存在可临时创建，用 `ast.parse` 遍历） |

## 状态

### 当前状态

- `feature/vc-svc` 分支，**已与 `origin/feature/vc-svc` 同步**（2026-11-09 推送至 `b42a60a`）：
  阶段 40~44 的提交 + 阶段 45~49 的三个补提交（`9c9abbf` 实现 / `689a246` 文档与知识库 /
  `b42a60a` .tmp 回归锁入库）全部上远端。此前各阶段文档里「未提交 / 未推送」的表述已失效。
  工作区现只剩 `.tmp` 的本地数据（bench 音频、venv、日志、证据 JSON）与 `.zcode/` 未跟踪。
- `main` 分支停在 `f83d51b`（未包含 vc-svc 功能）
- **阶段 49（11.09）把四条「等显存」的遗留真机验证一次跑完，零生产代码改动**：
  R2T2 GPU bf16（load 60s / RTF 0.18 / 峰值净增 ≈6134MB，最低 free 82MB）、netease `warmup_real`（首条合成 9.64s，
  修前 378s）、IndexTTS 5500 门槛 + `/v1/synth/segments`（逐段和 + gap 与总时长差 0.5ms）、
  gsv5 v5turbo GPU（稳态 RTF 0.246 / 48kHz）；并归档了中文轻语 8 段 CER 基准
  （SenseVoice 29.5% / Paraformer 44.6% / R2T2 23.0%，`docs/ASR.md` §8.5）。
  **同日另一轮（阶段 49补，BY Qoder）**：SenseVoice 富文本 emoji 已在 worker 侧过滤（`app/asr/sensevoice_text.py`，
  情绪 6 + 事件 6 一起剥）；CosyVoice3 权重 5.05GB 以**礼貌模式**（1 连接 @2.5MB/s）下载完成、三种模式真机冒烟通过，
  顺带修掉两个只有真机才暴露的 bug（导入期缺依赖 / `<|endofprompt|>` 硬断言，见坑 117）。
  新增坑 112~116（gsv5 unload 一次性成本 / R2T2 画像口径 / worker 协议编码 / 夹具漂移 / fp16 余量）；
  真机峰值净增（nvidia-smi 采样）：R2T2 **6134MB**、netease 6039MB、IndexTTS 5541MB、gsv5 4039MB。
- 功能可用；本地服务、网关、前端三进程由 `start.bat` 统一拉起
- 术语表 100 条 + 页面接入 74 处
- 官方流程指引（8 步）已接入训练页与合成页
- HANDOFF「下一步」清单已清零（阶段 6）：训练顺序 s2→s1、设置页权重下拉 + E/S 解释、
  切分结果面板（时长降序 + >15s 高亮）、跨语言合成提示、校对文案、补词笔记删除
- 网易模块（阶段 7）已交付：`netease/` 服务骨架 + 网关透传 + 前端两页 + 体检脚本；
  **无权重也能启动并如实报告缺失**；浏览器实测两页渲染与探活状态正常
- **TTS 侧已装好并跑通（阶段 8）**：venv(py3.12) + torch 2.7.0+cu126 + 权重 5.4 GB 已就位；
  `npm run netease:check` 与 `preflight_netease.py --allow-missing-asr` 均退出码 0；
  真跑通过 zh / en 两条合成（RTF 2.0~2.5，常驻 + 峰值显存 4.9 GB）
- **ASR（R2T2）在 Windows 上不可用**：PyPI 上 vllm 只有 Linux wheel，r2t2 的 llama.cpp 后端
  也只有 Linux `.so`。要跑只能上 WSL2 / Docker（镜像 `qwenllm/qwen3-asr`）。
  流式字段已按官方 README 校准（坑 12），但**没有真机验证过**
- **浏览器链路已打通（阶段 8 续）**：`npm run dev` + `npm run dev:netease` 四端口在跑
  （5173 / 8787 / 9881 / 9882）；网关 `/api/netease/*` 透传正常，`/api/netease/health` 返回
  TTS `installed=true / missing=0`、R2T2 `installed=false`（两张状态卡如实显示已就绪 / 待补齐）；
  经网关代理合成一条 200（4.99 s 音频 / 24.36 s）。**GPT-SoVITS 的后台预加载已手动卸掉**
  （`POST /v1/engines/unload` + `/v1/pipeline/unload`）让位，下次用它会自动重新加载
- **浏览器人工走查已做完（阶段 23）**：网易合成页 + 阶段 6 新 UI 逐项点过，修掉 6 处只有实测才会
  暴露的缺陷（音色库取参考音频 404、失败被静默吞掉、`/v1/voices` 无限重试、启动进度 3 秒自消失、
  整页报错时丢掉「直接开启」入口、权重下拉显示空白）；新增坑 21~24
- **全站拖拽导入已就位（阶段 24）**：13 处上传点统一走 `app/src/hooks/useFileDrop.ts`，
  支持文件与**文件夹**（entry API 递归）、按 accept 过滤、回填 `input.files`；
  `AppShell` 加了全局 preventDefault 兜底（误拖不再把 SPA 导航走）；新增坑 25
- **IndexTTS 全链路已接入（阶段 26）**：真实合成实测跑通（中文 + 情感向量 + 经网关 multipart），
  修掉骨架 3 个必挂 bug（坑 26）；`/api/indextts/*` 透传、arbiter/preload/ResourceBudget 三服务化、
  前端「IndexTTS · 情感可控」页（8 维情感向量 / 情感参考音频 / 语速滑杆）全部就位；
  **本机暖态 RTF ≈ 2.2、常驻实测约 5.3 GB** —— 主力归属（vs 网易 2.0~2.5 / 4.9 GB）待用户听感 + 用时拍板
- **设置页已整体重排（阶段 26补2 + 26补3）**：五卡结构「模型与显存（开机预加载，提级到第一张）→
  本地服务（三运行时平铺，**每行都有连接开关**，GPT-SoVITS 高级配置行内展开）→
  云端合成 MiMo（按所选后端条件渲染：选 MiMo 才出现密钥区，选 GPT-SoVITS 只给指引）→ 合成偏好 → 站点信息」；
  「默认使用小米 MiMo」过时文案已清；网关新增 `services/runtime.ts` 托管 netease/indextts 进程生命周期
  （复用外部实例、关不掉时先卸模型并如实提示）
- **音色库已跨模型通用（阶段 26补7）**：数据迁到仓库根 `voicelib/`，网关原生 `/api/voicelib` 托管，
  GPT-SoVITS 停用时 IndexTTS / 网易 / 音色库页照常列音色与取音频（浏览器实测）；trainer 同读一份 +
  mtime 热重载（坑 27）；资源站入口常驻每页右上角
- **音色库页已是完整管理页（阶段 26补8）**：表格列表（名称/类型/语种/时长/大小/导入时间/状态）、
  搜索 + 三重筛选 + 五种排序 + 分页、单条精导弹窗与多文件批量快导（带进度与逐条失败原因）、
  跨页多选 + 批量删除 + 批量导出音频；编辑弹窗支持就地一键转写。纯前端改动，接口未动
- **显存监控小窗 + 导航/资源库收尾（阶段 26补9）**：ResourceBudget 头部「显存监控」→ 进程列表
  （pid/读数/大户高亮/占比条，WDDM 拿不到标「未知」），右键行可停止进程（网关三重护栏）；
  音色库独立成「跨模型共享」导航组、GPT-SoVITS 训练入口改名「音色微调训练」；
  顶栏「资源库」改为调研清单的滚动下拉面板，音色库页右侧 1/3 内嵌同一面板
- **GPT-SoVITS 辅助两页离线不塌页（阶段 26补10）**：训练/批量页删掉「connectionError 整页只留错误卡」的
  提前返回——现在服务停用时页面照常渲染，顶部提示卡 + 内嵌报错条（带「直接开启」与重试）；
  批量页的音色列表走网关共享库，离线也完整可用
- **RVC 变声结果听不了已修（阶段 27补3）**：根因是前端把服务端**绝对路径**`F:\...`交给 `resolveAudioUrl`，
  拼出必然 404 的 `/api/sovits/F:/...`，浏览器拿到零时长音频 → 播放器渲染成灰色禁用。
  新增 `pickArtifactUrl()`（`app/src/lib/sovits.ts`）收口「优先 urls、拦住盘符路径」，
  变声/翻唱两页都改走它；后端同步分支补 `urls`
- **DDSP-SVC 音色加载入口已补（阶段 27补4）**：`SingingConversionPage` 原来**只有一个下拉框**，
  无任何导入途径 —— 后端三个端点（load/unload/upload）其实早就齐了。新增 `SvcModelLibrary`
  组件（照 RVC 页契约）：拖拽或选文件**成对导入 `.pt` + `config.yaml`**、导入即热加载、
  列表标出「当前音色」、缺 config 的条目显示原因并禁用加载；后端补 `DELETE /v1/svc/models`
  （带归属边界检查，越界路径拒删）。顺带修掉 `describe_model()` 的 id 口径 ——
  原来取文件名 `model.pt` 的茎，导致下拉框里全是「model」且 id 不唯一，现改为优先取目录名。
  验证脚本 `.tmp/verify_svc_models.py` 25 项全绿；tsc / eslint / vite build 均通过
- **产出记录页已取代「历史记录」（阶段 32 / P2）**：三源合并 —— 服务端任务
  `GET /v1/jobs`（不带 kind，limit=200，实测 total=45）+ 本地模型 `/api/models/*`
  + 云端 IndexedDB（MiMo）。`collectTracks()` 提到 `@/lib/jobArtifacts.ts` 供 8 种 job kind 共用，
  并统一走 `resolveAudioUrl()` 补网关前缀（新坑 55）。三源各自取数各自报错：
  本地服务停着时只丢第一源，另两源照常显示。侧栏「历史记录」→「产出记录」
  （NavKey 仍是 `history`，`guides.ts` 的 FlowGuide 引用它）。
  **遗留**：浏览器人工走查未做（要跑一次变声 / 翻唱 / 训练各验一条）
- **体验收尾已做到一半（阶段 33 / P3）**：① 类别目录里**不构成模型的散文件**不再被静默丢弃 ——
  注册表新增 `listStrays()`，`GET /api/models?category=` 带出 `strays`，音色库面板列出路径 +
  大小 + 按类别规则生成的修复提示（实测 `no-primary` / `not-recognized` 两条分支都对）；
  ② **变声页 / 翻唱页的模型库**改走 `/api/models`（改名、删除走注册表，卡片补「旧位置 / 疑似重复」徽标）；
  ③ 顺带给 `ddsp-svc` 补了两个兼容旧根（否则换源会让已有音色消失，新坑 58）。
  **遗留**：GPT-SoVITS 的「零样本 / 微调权重」两段式选择器（阶段 34），以及换源后的真机加载验证
- **RVC 训练已与官方 WebUI 对齐（后端部分，阶段 29）**：`full`（全量微调）改前是必挂的 ——
  从不生成 `logs/<exp>/config.json`（`train.py` 无条件读）、底模写死本机没有的 32k、
  官方的 `-sw` 没传且 `-l`/`-c` 被写死。现在：config.json 按官方规则生成（40k 强制 v1）、
  底模按官方口径解析（**本机只有 40k**，32k/48k 按官方做法不带 `-pg/-pd` 并给警告）、
  命令与 `infer-web.py:571` 同构；新增 `preflight()` 预检（`/v1/vc/train` 入队前拦截非法组合）；
  filelist 补齐官方的两行静音样本（`logs/mute/` 本来就齐备）；训练过程逐 epoch + loss 上报。
  验证脚本 `.tmp/verify_vc_train_official.py` **35/35 全绿**。
  **前端入口已补齐（阶段 29补2，10.12）**：变声页独立「训练音色（RVC）」卡，LoRA / 全量两个 Tab；
  全量表单带**提交前预检**（防抖调 `/v1/vc/train/plan`，阻塞项红字、底模缺失只警告）。
  **遗留**：真机冒烟（要起服务走一遍）、MHA 排雷（T6）
- **GPT-SoVITS 已能选自训权重（阶段 34，10.12）**：合成页 `SovitsVoicePicker` 加「零样本（官方底模）/
  微调模型（自训权重）」两段式 —— 微调面板列 `/v1/weights` 的 GPT+SoVITS 对（`trained` 打「自训」徽标）、
  可一键**加载到显存**（`/v1/weights/load` 带 `eager`），`SynthesisPage` 按模式把 `gpt`/`sovits` 塞进
  `providerFields`（零样本走**删键**，避免与设置页默认值合并后残留旧权重）。
  **关键认知**：参考音频在两种模式下都必需（`synth.py::resolve_reference()` 拿不到就报错），
  两段式分的只是「官方底模 vs 自训权重」。**遗留**：真机冒烟
- **Irodori 推理链路已交付（阶段 30-2，10.13 BY ZCode）**：`/v1/catalog|warmup|unload|synth|speakers`
  五端点 + 网关 `/api/irodori/*` 透传 + runtime/arbiter/preload/resources 四处记账全接好；
  emoji 56 个 + 官方释义 45 条从上游源码 ast 解析；合成互斥 409；验证脚本 **31/31**
  （A 基础校验 21 + B 切句 4 + C0 准入 503 + D 网关 5）。
  **C 段真机合成已于 10.13 19:00 补测通过**：`verify_irodori_infer.py` 跑出 39/40
  （六句全 200 / 48kHz / 同 seed 确定 / 并发 409 / unload 归还），唯一失败是 RTF 阈值口径 ——
  阶段 28 的 0.246 是 bench 口径（单进程直调、无 HTTP/base64/切句），服务端口径 0.298 属正常，断言已改 0.35。
- **Irodori 长尾护栏已交付（阶段 30-3，10.13 BY Qoder）**：`synth.py` 两层护栏 ——
  段间外推降步（主）+ 墙钟看门狗 504（兜底）；`engine.py` 加 recovering 标记且**合成权改由工作线程释放**；
  catalog 暴露 `guard`；前端 `lib/irodori.ts` + `types/irodori.ts` 已建（含 `irodoriRetrySuggestion()`）。
  验证 **69/69**（56 假 runtime 单测 + 13 真机：真机降步 200/`retried=true`、超预算 504/`downgraded=true`、收尾期 409）。
- **Irodori 音色库长参考已交付（阶段 30-4，10.13 BY Qoder）**：`VoiceRecord` 新增可选
  `ref_clips` / `engine_tags` / `speaker_embeds`（**只加不改**，缺失不写键）；网关 4 个片段端点
  （增/删/改/试听，按序号操作）；**Python 侧同步透传**（否则 GPT-SoVITS 一次启动就把这些字段抹掉 —— 坑 65）；
  **Irodori 回落链**：`ref_voice` 有长参考就用长参考、没有回落 3~10s 主音频，响应回显 `ref_source`；
  前端音色库行展开新增「日语长参考」区。验证 **74 项**（Node 31 / Python 24 / Irodori 19，含真机走长参考合成）。
  **遗留**：30-6（S3 + `speaker_embeds` 写入）、30-7（Irodori 页面 + 设置页 +
  「重试（降步）」按钮 UI + 按引擎筛选）
- **Irodori 训练 S1+S2 已交付（阶段 30-5，10.14 BY Qoder）**：`traindata.py`（三来源收集 +
  `DACVAECodec.encode_file` 直编 latent + **守卫一 `TRAIN_MANIFEST_EMPTY`**）、
  `jobs.py`（形态对齐 trainer，Event 取消、**重启后 running 转 cancelled**）、
  `routers/train.py`（`plan`/`upload`/`prepare`/`datasets` + `/v1/jobs/*`，S3 明确 501）、
  catalog 训练段常量、`config` 新增 prepare 显存档（实测 codec 483MB，编码峰值 30s→2285MB，取 2500）。
  验证 **63/63**（含真机：20 条 → `written=20`；破坏解码全失败 / 部分失败均 422 且不留半份 manifest；
  取消留痕清理；接口层 plan→prepare→轮询 succeeded）。新增坑 66/67/68。
- **Irodori 前端完整化已交付（阶段 30-7，10.17 BY Qoder）**：`IrodoriTtsPage`（日语合成：emoji 风格标记 +
  caption 预设 + 步数/调度/时长系数/换 seed + **参考三选一**（固化音色 `/` 音色库 `/` 本地路径）+ 结果堆叠；
  撞长尾时按**失败那一次的请求** + 服务端建议步数重试）、`IrodoriTrainingPage`（三步向导：数据 → 整备 → 训练；
  换来源自动体检、自动/手动 batch、四阶段任务面板 + ETA + 取消、训完给 `speaker_id` 并可跳合成页）、
  `IrodoriJobPanel` + `useIrodoriJob`（轮询逻辑抽成 hook，与 GPT-SoVITS 的 `JobPanel` 共用思路不共用组件 ——
  两个 JobStore 在不同服务里，字段只到「同名同形」）、设置页 Irodori 服务开关、
  资源账本补 `irodori-tts` / `irodori-training` 两档、新增 `docs/IRODORI-INTEGRATION.md`。
  typecheck / eslint / build 全过；网关联调冒烟通过（health / service / datasets / speakers / plan / auto_batch）。
  **未做**：浏览器整链路走查（本轮显存只剩 2.1~2.4GB，合成与训练都进不去）与耳朵验收 —— 留给用户在显存空闲时补。
- **Irodori 训练 S3 已交付（阶段 30-6，10.16 BY Qoder）**：`si_train.py` 把上游 `train.py`
  **当子进程跑**（它只有 `if __name__ == "__main__"` 一个入口，且取消需要干净的进程边界）；
  四阶段 job（`plan` 自动 batch → `train` 逐行解析 stdout 出进度/ETA → `save` 收产物并断言 →
  `register` 登记进音色库）；产物复制到 `<data_dir>/speakers/` 并**读回校验 `speaker_embedding` 形状**；
  退出码 0 但没产物 = `TRAIN_NO_ARTIFACT`（上游静默行为的第二道守卫，与守卫一同源）。
  **真机闭环已跑通**：整备 6 条 → 训 100 步（loss 0.91→0.70，约 0.5s/步，111s 含加载）
  → `/v1/synth` 传 `speaker_id` 出音 4.32s/48kHz。离线验证 68/68。
  真机修掉三个问题（**全都是只有真跑才会暴露的**）：① `sys.path` 注入原来是 `engine.load()`
  的副作用，新起服务直接跑整备 → `No module named 'irodori_tts'`；② `latent_path` 是
  **相对 manifest 目录**（上游 `dataset.py::_resolve_latent_path` 的口径），按进程 cwd 判存在性
  会把刚整备好的条目全判成丢失；③ torch allocator 把整备用过的 ~1.2GB 抱在手里不还，
  紧随其后的训练被**自己上一步**卡住。新增坑 69~72。

- **Irodori 资源仲裁收尾已完成（阶段 30-8，10.17 BY ZCode）**：核对确认服务端 arbiter/preload 早在 30-2
  已接 Irodori，剩余缺口全在前端 —— `app/src/lib/arbiter.ts` 的 `FocusEngine` 补 `irodori-tts` /
  `irodori-training`（服务端同步补 `irodori-training`，service 联合类型补 `'irodori'`）、两个 Irodori 页面
  开跑前接 `focusBeforeRun`（warmup `await` 3600 / synth `void` 3600 / 整备 3600 / 训练 6h）、
  ResourceBudget 去掉「还没接仲裁器」分支（「集中资源」按钮对 Irodori 生效）、`lib/preload.ts` 的
  `PreloadModel` 补 `irodori-tts`。**顺带修掉一个真 bug**：`server/src/services/preload.ts` 三处 warmup 的
  `AbortSignal.timeout(0)` 实际是「0ms 后中止」（实测 3s 请求 99ms 被打断）——
  启动预加载的网络 warmup 此前全部必失败，已改为不传 signal（坑 77）。
  网关运行时冒烟通过（focus 两个新引擎 200、伪造引擎 400、preload catalog 列 irodori 4700）。
  **遗留**：浏览器整链路真机走查 + 耳朵验收（本轮显存 free 478MB，需 ≥4.7GB）。
- **对外能力网关已交付（阶段 43，10.24 BY ZCode）**：13 项推理能力（TTS×6 含云端 MiMo / ASR×4 /
  RVC / DDSP-SVC / UVR5）收敛为 `capabilityCatalog.ts` 真源表 + `/api/open/*` 统一调用 +
  `/api/capabilities` 能力发现；OpenAI 兼容路径 + 本仓错误契约（AppError 增加 hint 字段）；
  上游 node:http 客户端避开 undici headersTimeout 300s 陷阱（坑 77 同族）；纯加法——14 个页面
  的透传链路零改动，训练/批量不进同步 façade。回归 `.tmp/verify_open_gateway.mts` 25/25
  （死端口+内置假上游）+ typecheck/build 全绿。**真机联调待显存窗口**（与 R2T2 冒烟同批）。
  外部调用入口文档：`docs/OPEN-API.md`；AGENTS.md 外部共享约束已扩为四类（+④ 能力调用）。
- **ASR SenseVoice 路由与权重就绪修复（阶段 44补2，10.24~10.25 BY Qoder）**：外部报告指出的
  SenseVoice 不可用成立，但真实根因不是「ja 被 normalize 改回 zh」，而是 `resolve()` 先按
  backend 级语种清单把 ja 切成 fasterwhisper、显式 model 仍留在 SenseVoice，最后走错加载器。
  已改为显式 model 的 backend/语种为权威、funasr 的 en/ja/ko/yue 由 SenseVoice 承接、
  显式模型不匹配语种返回 400；新增 `funasr_local_models.sensevoice` 与 ModelScope 缓存探测、
  `/v1/asr/readiness`、`resident_model_status`，缺权重/缺运行时在 acquire 之前返回 503
  `WEIGHTS_MISSING` / `SENSEVOICE_RUNTIME_MISSING`；网关 `/api/capabilities`/`/api/open/v1/models`
  的 ASR `available` 改为「可达 + weights_ready + runtime_ready」。
  **权重与运行时已落地**：`tools/asr/models/SenseVoiceSmall` 897MB；新建
  `trainer/sensevoice-venv`（py3.12 + torch2.7.1+cu128 + funasr1.3.30，约 6.1GB，gitignore）
  与常驻 worker（funasr 1.0.27 不支持 SenseVoiceSmall，见坑 100）。**GPU 实测**：常驻增量
  **+1050MB**、峰值 **+1099MB**、最低 free 5214MB；worker 首载 23.5s，热态 zh/en 0.27~0.29s；
  真实 ja/zh/en 样例正确；HTTP load→transcribe→unload 全 200；CPU RTF 0.17~0.26。
  新增坑 97~100。回归 `.tmp/verify_asr_sensevoice.py` **12/12 + 2 SKIP**（权重就绪后跳过缺权重
  预检）、ASR 门槛 25/25、能力网关 30/30；typecheck/build 全绿。**llama-server 按用户选择
  测完未自动重启**，GPU 已释放回 free ~6001MB。
- **DDSP-SVC 训练入口已交付（阶段 44，10.24 BY Qoder）**：上游 `preprocess.py → train_reflow.py`
  两段式补齐编排层 —— 语料扫描/9:1 划分/`duration < 最短片段` 阻塞校验/绝对路径 config/
  预处理缓存计数守卫/自适应存档与日志/最终权重补存/`model_*.pt + config.yaml` 归位；
  `POST /v1/svc/train/plan|train` + `JobKind.SVC_TRAIN` + `engines.acquire("svc_train")`；
  前端歌声转换页新增训练卡与共用训练结果卡（RVC 页同步复用，历史失败显示 error）。
  **CPU 真跑回归 10/10 + HTTP 8/8 + 任务 8/8 + 取消 3/3**，typecheck/eslint/build 全绿。
  新增坑 89~95（embedded sys.path / DotDict spawn / torch 2.0 shim / CPU torch.load /
  最终存档 / interval_log / 错误处理器与调度器语义）。**GPU 真机画像已回填（10.24 22:12）**：
  12 条 3.2s 素材 / batch 8 / fp16 / cache CPU / workers 1 → 整链峰值增量 1417MB
  （used 3234 / 基线 1817），GPU 训练 + 产物加载/转换闭环；静态 6144 门槛会误挡 6GB 卡，
  已参数化为 `required_vram_mb(batch, duration, workers)`（默认 2048MB）。浏览器走查与
  真实素材耳朵验收仍待做。
- **6GB 显存校准与网关解耦已完成（阶段 40，10.21 BY ZCode）**：IndexTTS 门槛 3072→5500、gsv5 turbo
  3072→3584（坑 78/79）；五运行时 unload 统一「先 `gc.collect()` 再 `empty_cache()`」；netease warmup
  跑一次最小真实合成预热算子（`warmup_real`，失败不阻塞——坑 80，首条 378s 的对症解）；网关新增
  `services/serviceCatalog.ts` 收敛五服务身份，arbiter/preload 自动跟随（坑 81，接第六运行时从
  四处记账减到两处）。验证 `.tmp/verify_vram_gates.py` 12/12 + 网关 tsx 冒烟 11 项。
  **遗留**：netease `warmup_real` 与 IndexTTS 5500 门槛的真机效果，显存窗口见 PROGRESS。
- **R2T2 离线转写已接入（阶段 41，10.21~10.23 BY ZCode，票 #10 已关）**：worker 加 transformers
  后端分支（bf16 退 fp16、batch=1、240s 外层分段、加载后静音预热、时间戳干净报错）；独立解释器
  `netease/r2t2-venv` + `NETEASE_R2T2_BACKEND` 默认 transformers + launcher/preflight/config 三层
  自动探测；权重 12 文件 4.1GB 落 `netease/models/Confucius4-R2T2/`。顺带修三个真 bug（坑 82~84）。
  验证 `.tmp/verify_r2t2_offline.py --runtime` **25/25** + preflight 全绿 + typecheck/eslint。
  **真机转写已于 10.24 闭环（CPU 模式）**：worker 加 `--device auto/cuda/cpu`（CPU=fp32 零显存
  排障通道，对齐 gsv5 `GSV5_DEVICE=cpu` 先例）后，`--device cpu` 双语实测通过——3.8s 日语
  「今日の会議は午後3時に変更になりました」（2.86s，RTF≈0.75）+ 6.7s 中文完整转写（3.84s）；
  load（fp32）冷 44s / 热 14s，预热 0.8s。**待显存窗口的只剩 GPU bf16 的 RTF 数据点**
  （护栏不动）。顺带修掉真 load 才暴露的 sys.path 遮蔽（坑 87）与静音素材误判（坑 88）。
  占卡大户 = 用户的 `llama-server.exe`（Qwen2.5-7B `-ngl 99` 约 5GB，端口 8081，用户拍板保持现状）。
  **注意：「6GB 常跑极限」的前提是它不常驻——GPU 验证前先看 `nvidia-smi` free 与 compute-apps 进程表，
  要它让位须用户点头。** 它关掉后 `python .tmp/smoke_r2t2_transcribe.py` 一次即闭环。

### 验收标准

- `npm run typecheck` 通过
- `cd app && npx eslint src` 通过
- `npm run build` 通过
- `npm run sovits:check` 退出码 0
- `npm run netease:check` 退出码 0（Windows 上加 `--allow-missing-asr`，ASR 平台阻塞见坑 12）
- 浏览器打开 `http://localhost:5173` 三端口（5173 / 8787 / 9881）均就绪，页面无控制台报错

### 下一步（按优先级）

> **2026-10-17 triage：下列待办已收敛为 GitHub Issues**（#1~#11，经 /triage 打标：ready-for-human ×5 真机走查 / ready-for-agent ×3 / needs-triage ×3）。
> 工作池以 issues 为准，本表保留历史优先级判断与细节；完成一项请同时关票。


| 优先级 | 事项 | 备注 |
| --- | --- | --- |
| 低 | **清理 PyMSS 实验 runtime（待用户确认）** | 生产已恢复 UVR5；`pymss/.venv` + `pymss/models`（模型约 2.2GB）不再接任何生产代码。用户确认后走回收站并留痕；**不要删 UVR5 权重/代码**。 |
| 高 | **IndexTTS 分段情感真机验证（阶段 46）** | 后端 `/v1/synth/segments` + 前端「单段 / 分段情感」编辑器已落地，离线解析/拼接 10/10；需腾 ≥5.5GB 显存并重启 IndexTTS，跑 2~3 段情绪转折，验收拼接处是否自然、情感是否按段生效 |
| 高 | **SenseVoice 真实基准（8 段日/中耳语 CER）** | 权重 897MB 已落 `tools/asr/models/SenseVoiceSmall`；`trainer/sensevoice-venv` + worker 已接好，GPU 实测常驻 +1050 / 峰值 +1099MB、热态 zh/en 0.27~0.29s，真实 ja/zh/en 样例正确。剩：用报告方同一套 8 段素材做 CER / 最气声段落 / 热机延迟对比；llama-server 按用户选择未自动重启，GPU 空闲时可直接跑。 |
| 高 | **阶段 44 的真实素材训练与浏览器走查** | GPU 画像已回填（12 条合成素材 / batch 8 / fp16 / workers 1：峰值增量 1417MB，门槛参数化 2048MB；10.24 22:12 窗口 free 6141MB）；回归 13/13 + 9/9 + 8/8 + 3/3 + GPU job 6/6。剩：① 用**真实歌声语料**跑一次（batch 8 起）并做耳朵验收；② 训练卡浏览器走查（起 dev 服务需用户点头，自动模式被拦） |
| 高 | **产出记录页的浏览器人工走查（阶段 32 遗留验收）** | 跑一次 RVC 变声 + 一次翻唱 + 一次训练，三条记录都要出现在「产出记录」，且能内联播放、能复制本机路径。数据源已实测可用（`total=45`，音频地址加前缀 200），只差用户在浏览器点一遍 |
| 高 | **RVC 训练前端入口的真机冒烟（阶段 29补2 遗留）** | 前端已落地（独立训练卡 + 全量表单 + 提交前预检），typecheck / eslint / vite build 全过。只差起服务后在浏览器走一遍：变声页 → 训练音色 → 全量微调，**故意把采样率改成 v2 + 40k 看预检报红并禁用提交** → 改回 32k 提交一次小 epochs 训练 |
| 中 | **阶段 34 的真机冒烟（GPT-SoVITS 两段式选择器）** | 前端已落地：`SovitsVoicePicker` 的「零样本 / 微调权重」Tabs + 「加载到显存」热切换，`SynthesisPage` 按模式下发 `gpt`/`sovits`。要起服务走一遍：零样本合成 → 切微调选一对自训权重 → 加载到显存 → 合成 → **切回零样本确认不再带权重路径** |
| ~~低~~ **已完成（10.20，票 #9 已关）** | ~~变声 / 翻唱两页的**合成下拉**换源到 `/api/models`~~ | 重估后实施：注册表取数提升页面级，下拉与模型库面板同源（改名可见）；RVC 值=文件茎（id 集 13/13 已验证），DDSP-SVC 值=主权重绝对路径（引擎 find_model 三态解析）。真机下拉点选并入 #4 走查窗口 |
| 中 | **变声 / 翻唱页换源后的真机加载验证（阶段 33 遗留）** | 已验证「引擎 id 集合 == 注册表主权重茎集合（13/13）」与数据源可用，但**没真跑 GPU 加载**。用户在页面上点一次「热加载」即可确认 |
| 低 | `ddsp-svc` 的两个旧根收口 | P1 的迁移脚本只做了 `rvc`；DDSP-SVC 的模型仍在 `trainer/.data/svc/models`（阶段 33 补的是只读兼容根） |
| **中** | ~~阶段 30-7（前端完整化）~~ **已完成（10.17）**；~~阶段 30 收尾代码（仲裁器 + 预加载账本）~~ **已完成（30-8，10.17）**；剩余 **阶段 30 用户侧验证** | ① 浏览器整链路走查（未启动 → 启动 → 合成 → 训练 → 固化 → 复用）——30-8 本轮显存只剩 478MB（Premiere / AE / Epic 占用），需空闲 ≥4.7GB；② 耳朵验收（音色像不像本人，产物在 `irodori/.data/speakers/`）；③ 启动预加载首次真验证（30-8 修掉 warmup `AbortSignal.timeout(0)` 必中止的 bug，坑 77）。使用说明见 `docs/IRODORI-INTEGRATION.md`，方案见 `docs/IRODORI-INTEGRATION-PLAN.md` §8 与 §9 |
| 中 | ~~Irodori 30-2 的 C 段真机合成补测~~ **已完成（10.13 19:00）** | `verify_irodori_infer.py` 39/40（唯一失败是已修正口径的 RTF 阈值）。注：C 段需要显存 ≥4700MB，桌面占用时脚本会如实跳过 |
| 低 | ~~Irodori 训练档权重下载~~ | **已完成**（bf16 基座 3.06GB 已落 `irodori/models/irodori_bf16/`，字节数与清单一致）。30-6 真机训练就是用这份基座跑的 |
| 高 | **决策：Irodori-TTS 是否接入（阶段 28 已给完整实测）** | 用户 10.08 明确 **Genie-TTS 与 dots.tts 弃用**（dots.tts 试点作废）。接力评估的 Irodori-TTS 是**真日语特化 + 真情感控制**：日语 only（ModernBERT-ja + 日语 DACVAE 48kHz），emoji 45 个实测能把 F0 从 223 抬到 271 / 压到 173，🤭 让静音帧 25→78（非语言人声），caption 拉开 F0 1.77 倍；**int4 + 6 步 sway 在本机 RTF 0.121，是 8.6GB 卡上最快的引擎**；训练侧 Speaker Inversion batch 8 实测 2.2 s/步、净占 ~4.4GB、3000 步 ≈1.8h 可一晚出结果。**代价三条**：仅日语、男声 emoji 几乎无效（我们库里就是男声）、Windows 依赖链要自己填坑（坑 33）。建议接入形态 = 跑 `Irodori-TTS-Server`（OpenAI 兼容 `POST /v1/audio/speech`，已暴露 caption/num_steps/speed/音色 CRUD）+ 网关 `/api/irodori/*` 透传 + arbiter/preload 记账 + **请求超时护栏**。详见 `docs/IRODORI-TTS-EVALUATION.md` §7 |
| 高 | 端到端实测阶段 6 的新 UI | **走查已做完一半**（阶段 23）：训练页 s2→s1 顺序 / 官方 hint / 完成卡 E-S 解释、设置页权重下拉（**实测出下拉显示空白，已修**，见坑 22）均浏览器验过；仍缺 ① 带 `slice` 阶段的任务来验切分结果面板（现有历史任务无一含切分），② 权重「加载所选权重」联动（本机 `GPT/SoVITS_weights_v2ProPlus/` 为空，没有训练产物可选） |
| 高 | **用实际合成对比网易 vs IndexTTS，决定主力** | **IndexTTS 已接入**（阶段 26），两套都可跑：网易稳态 RTF 2.0~2.5 / 常驻 4.9 GB；IndexTTS 暖态 RTF ≈ 2.2、显存被抢时 5~14 / 常驻实测 ≈ 5.3 GB。主力由**用户听感 + 使用测试**拍板；定完回填 preload 账本门槛与默认项 |
| 高 | 网易合成页的 UI 交互人工过一遍 | **已做完**（阶段 23）：上传、音色库选取（**实测必挂，已修**，见坑 21）、语种切换、回退按钮、显存不足报错均验过；**唯一没验到的是「合成成功 → 结果卡播放/下载」**，被显存准入拦死（见下一条），需要先把门槛口径拍板或手动腾显存 |
| 高 | **显存准入门槛按精度分档** | **已按用户拍板落地**（坑 24）：fp16 → 5120、fp32 → 6144，真源改为 `netease/app/tts_engine.py::required_vram_mb(precision)`。**需重启 9882 才生效**；另外这台机器 Windows 桌面常驻约 5 GB，5120 只是「不再按 fp32 的口径误拦」，真跑仍要用户先腾显存 |
| 中 | **真机验证拖拽导入的文件夹分支**（阶段 24） | 合成事件造不出 `FileSystemDirectoryEntry`，目录递归这条只能由用户从资源管理器真拖一个语料文件夹进训练页来确认（其余 13 处入口均已浏览器实测：过滤、回填、上传都正常） |
| 中 | 补网易合成页的**速度/质量档位选择器** | 阶段 22 半成品：后端三档（fast/balanced/quality）与 API 已可用，页面会固定用 balanced；补做点在 `NeteaseTtsPage` 合成内容卡里加 Select（选项来自 `catalog.tts.quality_presets`），并实测三档 RTF 与听感。**上次由用户叫停，重开需其点头** |
| ~~高~~ **已完成（10.23 阶段 41，票 #10 已关）** | ~~R2T2：先接离线（Windows 原生可行），流式再议~~ | 离线已接入（transformers 后端 + `netease/r2t2-venv`，细节见 PROGRESS 阶段 41 与 netease/README.md）；**剩一步真机转写**：`python .tmp/smoke_r2t2_transcribe.py`（需 6.2GB 显存窗口，当前被 llama-server ~5GB 挡着）。流式仍 WSL2/vLLM-only 未接入 |
| 中 | fp16 音质人工确认 | 已出声（RMS 0.08~0.10），但没做过 A/B；若嫌糊，用 `NETEASE_TTS_PRECISION=fp32` 重试（需要 ≥8 GB 空闲显存） |
| 低 | 首条合成预热（实测 378 s） | 稳态 RTF 2.0~2.5，但冷启动第一条要几分钟。可考虑 warmup 时跑一句空合成把算子预热掉 |
| 低 | 观察新口径是否过严 | **已有结论，见上面「显存准入门槛是否按精度分档」与坑 24** —— 确实过严，正常用机状态下主服务开不起来 |
| 低 | 首条合成 378 s 复测 | 怀疑就是显存不足导致的抖动（当时只剩 ~300 MB 却被放行），口径修好后**在显存充足时复测**；若仍慢再考虑 warmup 里跑一句空合成预热 |
| ~~中~~ **已完成（阶段 26）** | ~~拍板：是否接入 IndexTTS-2.5~~ | 已全链路接入（`indextts/` :9883 + 网关透传 + 前端页 + arbiter/preload/ResourceBudget 三服务化）。当时的三个确认点结论：定位＝补充（导航组名「情感可控」不下主辅定论）；磁盘 5.11 GB 已就位；商用——用户裁决「不考虑商用」。**遗留待拍板**：准入门槛 3072 是否按实测常驻 5.3 GB 上调（见坑 26） |
| 中 | 决策：是否推进三模型整合 | `docs/` 已有 OmniVoice/VoxCPM2/Qwen3-TTS 可行性评估，待拍板；若推进，复用 netease 阶段验证过的「第二个运行时 + 无 supervisor 网关透传」模式 |
| 低 | 毛玻璃观感浏览器确认 | 阶段 5 遗留，多次预览被跳过 |
| 低 | BS-RoFormer 补 `.yaml` | 整合包有权重缺配置；补齐后模型列表自动变为可用（无需改代码） |

## 给下一会话的建议

- 先读本文件 + `PROGRESS.md`，再用搜索工具定位具体模块，**不要读全仓库**
- 改动前先看「已知坑」第 1、5、6 条（bat 编码、Python 3.9 限制、弹窗依赖）；
  动 `netease/` 前必看第 12~17 条（R2T2 平台分层与离线接入见坑 12、HF 缓存、hf-mirror、fp16、
  float32 写盘、显存口径）与第 82~85 条（worker 协议应答、下载残件、shlex 反斜杠、CUDA torch 压轴）；
  动 `indextts/` 前必看第 26 条（显存画像、准入自锁 bug、warmup 网络探测、RTF 波动）；
  动任何结果栏前必看第 18 条（统一走 `useResultStack`）；动资源预估前看第 19 条（门槛值在服务
  端）与第 24 / 72 / 86 条（门槛随请求参数分档：精度 / batch / ASR 尺寸×精度——同一条原则的三个实例）；动任何上传/导入入口前看第 21、25 条（磁盘路径不能当 URL、拖拽统一走 `useFileDrop`）；
  动音色库（网关或 trainer 任一侧）前必看第 27 条（共写同一份 JSON，persist 前必须刷新）
- 动 DDSP-SVC 训练（`trainer/app/svc/training.py` 与两个 wrapper）前必看坑 89~95：
  embedded sys.path / `DotDict` spawn / torch 2.0 shim / CPU `torch.load` / 最终存档 /
  `interval_log` / `SvcError+VcError` 处理器与调度器成功语义
- 动 ASR / 能力网关前必看坑 97~99：模型级语种优先于 backend 级清单、权重就绪检查
  必须在 `engines.acquire()` 之前、`available` 不能只看 runtime.reachable
- 动批量合成 / 显存预估前必看坑 101（引擎锁 ≠ 模型已加载；trainer 任务页不能建议关服务）；
  动 GPT-SoVITS 权重（尤其下载的纯 `.pth`）前必看坑 102（单侧配预训练底模 / 版本匹配 / 仍需参考音频）；
  动结果下载 / 音频 URL 前必看坑 103（已解析的 `/api/...` 不能再拼一次）；
  动受控 Dialog 的程序化关闭前看坑 104（Radix exit 动画可能不卸载，用 key 强制）；
  动语种下拉 / catalog 字段前看坑 105（后端 `code` vs 前端 `id`，value 全空会全选）；
  动 IndexTTS 分段情感前看坑 106（服务端拼接/重启/5.5GB 门槛）；
  动资源卡 / RVC 让位前看坑 107（同属 :9881 的引擎只能靠 trainer `/v1/engines/unload` 释放）；
  动 UVR5/PyMSS 前看坑 108（PyMSS 已否决；UVR5 是唯一生产路径，pymss/ 仅实验记录）；
  动 gsv5 加载前看坑 109（cwd 必须在 upstream、TTS_Config 只收 dict、sv 权重需补）；
  动音频播放器或新增音频路由前看坑 110（统一 SlimAudioPlayer；路由必须支持 Range）；
  动产出记录解析 / trainer 静态文件前看坑 111（results[] 才是批量音频；/files 已换 Range 路由）；
  **动 gsv5 的 unload / 资源让位前看坑 112（gsv5 只 unload 会留 ~1.5GB，要停服务）**；
  **要改 R2T2 / gsv5 / netease 的显存门槛前看坑 113/116（真机画像：R2T2 ≈4.2GB、netease fp16 峰值余量 <100MB）**；
  **写会 spawn worker 的测试脚本前看坑 114（PYTHONIOENCODING 要跟着复制）**；
  **回归锁跑红先看坑 115（夹具会随数据目录/能力表漂移）**
- 每阶段结束更新 `PROGRESS.md`（六要素：已完成 / 未完成 / 改动文件 / 测试结果 / 风险 / 下一阶段入口）
- 聊天中只传：路径、摘要、diff、失败日志

> 上次文档更新时间：10.08 18:58 [BY Qoder]（阶段 27补1：RVC 变声 `_in_projection` NameError 修复，新增坑 29；同夜另有阶段 27补2 进程隔离收尾）> 本次文档更新时间：10.09 00:32 [BY Qoder]（阶段 28：Irodori-TTS 评估与本机推理/训练实测，新增坑 33；dots.tts 试点行按用户裁决改写为 Irodori 决策行）
> 本次文档更新时间：10.09 00:44 [BY Qoder]（阶段 27补4：DDSP-SVC 音色加载入口 + 导入/删除闭环；`describe_model` id 口径修正；新增坑 34/35）
> 本次文档更新时间：10.09 08:10 [BY Qoder]（阶段 27补6：用户主诉两个严重 bug —— ①显存预估「自己把自己检测成占用者」的重复扣账；②服务进程关不掉（只杀 child 导致外部实例漏网）。新增 `server/src/lib/processOwnership.ts`，`runtime.ts` / `sovits.ts` 的 `shutdown()` 均补端口反查一路；netease / indextts 的 `/health` 新增 `pid` 自报。新增坑 42–45）
> 本次文档更新时间：10.09 19:56 [BY Qoder]（阶段 31 / P1：音色模型统一管理「管得住」。新增 `/api/models` 的 import（流式落盘）/ rename（联动配套）/ update（sidecar 元数据）/ migrate（默认 dry-run）；前端加导入、批量重命名（带预览）、编辑弹窗、迁移确认；**已执行真实迁移**，18 个 RVC 模型收口到 `models/rvc/`，两个旧根清空，迁移后加载正常。修掉两个真 bug：路径边界检查把「根本身」判成越界、迁移按目录搬会卷走别的模型。新增坑 52–54）
> 本次文档更新时间：10.09 19:20 [BY Qoder]（阶段 30 / P0：音色模型统一管理「看得见」。新增网关 `modelRegistry.ts` + `/api/models/*`；RVC 改为「规范根 + 两个兼容旧根」的多根递归扫描，可见模型 5 → 18；`weight_root` 改指模型自身目录使**嵌套模型可加载**（改前 10/10 拼不出路径）；音色库页改多 Tab。方案见 `docs/VOICE-MODEL-MANAGEMENT-PLAN.md`。新增坑 49–51）
> 本次文档更新时间：10.10 02:26 [BY CodeBuddy]（阶段 29补1 完成：32k/48k 底模已下载到位——32k/40k/48k 三种采样率全可带底模训练，验证 37/37。阶段 29补2 进行中：训练卡已从音色工坊拆出，`FullTab` 未写，**工作区半成品未提交**）
> 本次文档更新时间：10.10 01:52 [BY CodeBuddy]（阶段 29：RVC 训练对齐官方 WebUI 的**后端部分** —— 生成 config.json（40k 强制 v1）、底模按官方口径解析（本机只有 40k，缺失则不带 -pg/-pd）、命令补 -sw 且 -l/-c 改为请求字段、preflight 预检在入队前拦截非法组合、filelist 补官方静音样本、训练逐 epoch + loss 上报。验证脚本 35/35 全绿。新增坑 58/59）
> 本次文档更新时间：10.10 01:17 [BY CodeBuddy]（阶段 33 / P3：未识别文件不再静默丢弃 —— 注册表新增 `listStrays()` + 面板新区块与修复提示；变声页 / 翻唱页模型库改走 `/api/models`（改名、删除走注册表）；`ddsp-svc` 补两个兼容旧根避免换源后模型消失。新增坑 57/58）
> 本次文档更新时间：10.09 23:41 [BY CodeBuddy]（阶段 32 / P2：产出记录页取代历史记录，三源合并 —— 服务端任务 + 本地模型 + 云端 IndexedDB；`collectTracks()` 提到 `@/lib/jobArtifacts.ts` 共用；产物 url 统一补网关前缀。新增坑 55/56）
> 本次文档更新时间：10.09 17:20 [BY Qoder]（阶段 27补7：用户主诉「左侧状态栏显示网易已就绪，但设置页显示未启动」。根因是**两套独立探活各自缓存**：侧栏只探 `/health` 不读 `enabled`，而 `npm run dev` 无条件起 netease、`enabled` 默认 false，导致「进程在跑 + 开关关着」成为开发模式常态。侧栏判定改为以 `enabled` 为唯一事实源；网关状态接口补「读时现探」；开关切换加 `service-enabled-changed` 广播。新增坑 46–48）
> 本次文档更新时间：10.13 01:55 [BY ZCode]（阶段 30-2：Irodori 推理链路 —— `/v1/catalog|warmup|unload|synth|speakers` 五端点 + 网关 `/api/irodori/*` 透传 + runtime/arbiter/preload/resources 四处记账；emoji 表从上游源码 ast 解析；验证 31/31，真机合成段被桌面显存阻塞待补测。新增坑 61/62）
>
> 本次文档更新时间：10.13 19:15 [BY Qoder]（阶段 30-3：Irodori 长尾护栏 —— 段间外推降步 + 墙钟看门狗 504 + recovering 语义；顺带**补测 30-2 的 C 段真机合成**（39/40，RTF 阈值按服务端口径修正为 0.35）。验证 69/69（含 13 项真机）。新增坑 63/64：预算不能含加载成本、超时不能放合成权）
>
> 本次文档更新时间：10.13 20:15 [BY Qoder]（阶段 30-4：音色库多片段长参考 —— `ref_clips`/`engine_tags`/`speaker_embeds` 只加不改 + **两侧都不吞字段** + Irodori `ref_voice` 回落链（长参考优先）+ 前端「日语长参考」区。验证 74 项（Node 31 / Python 24 / Irodori 19，含真机走长参考合成）。新增坑 65：两个进程共写的索引，加字段要两侧都认）

> 本次文档更新时间：10.14 03:38 [BY Qoder]（阶段 30-5：训练 S1+S2 —— 三来源数据整备 + `DACVAECodec` latent 编码 + **manifest 非空硬断言**（`TRAIN_MANIFEST_EMPTY`，部分失败与全失败同等处理）+ JobStore + 训练五端点（S3 明确 501）。验证 63/63 含真机。新增坑 66/67/68：静默跳过的批处理要有自己的计数断言、垫片要在每个入口都装、进目录名的 id 要显式拒绝而非过滤）

> 本次文档更新时间：10.16 04:25 [BY Qoder]（阶段 30-6：训练 S3——上游 train.py 走子进程 + 自动 batch 探测 + 四阶段 job（plan/train/save/register）+ 产物读回校验 + 音色库登记 + /v1/train/auto_batch；真机闭环已跑通（整备 6 条 → 训 100 步 loss 0.91→0.70 → speaker_id 合成 4.32s/48kHz）；离线 68/68。新增坑 69~72）

> 本次文档更新时间：10.17 02:05 [BY Qoder]（阶段 30-7：Irodori 前端完整化——日语合成页（emoji/caption/参考三选一/护栏重试）+ 音色固化训练页（三步向导 + 自动体检 + 任务面板 ETA/取消）+ 设置页服务开关 + 资源账本两档 + docs/IRODORI-INTEGRATION.md；typecheck/eslint/build 全过，网关联调冒烟通过；新增坑 73~75）

> 本次文档更新时间：10.18 15:10 [BY ZCode]（阶段 36：GPT-SoVITS v5 本地化——v5dev/v5turbo 双变体试金石通（py3.12 独立依赖树，Windows 官方 flash-attn wheel 路线），gsv5/ 服务 + scripts/gsv5.mjs + 网关七处接线 + Gsv5Page 前端 + 导航组；GPU RTF 实测/设置页开关/权重下载脚本化转后续；新增坑 78：显存不足时 GPU 推理溢出共享内存假死）

> 本次文档更新时间：10.17 15:25 [BY ZCode]（阶段 30-8：资源仲裁接完——前端 FocusEngine/service 类型补齐、Irodori 两页开跑前 focusBeforeRun、ResourceBudget「集中资源」对 Irodori 生效、预加载账本类型同步；**修掉 preload warmup `AbortSignal.timeout(0)` 必中止的真 bug**（启动预加载的网络 warmup 此前全部必失败）；网关运行时冒烟通过；新增坑 77。阶段 30 代码全部收口，剩用户真机走查与耳朵验收）

> 本次文档更新时间：10.17 15:41 [BY ZCode]（阶段 35：全站板块/页面一致性与规范审查——16 页 × 9 维度静态巡检；修 Irodori 训练页上传裸 input 未走 useFileDrop（坑 25 违规，30-7 遗漏）+ 8 处用户可见过时文案（「历史记录」→「产出记录」×6、设置页「两套模型」页头描述、「历史记录保留条数」→「云端记录保留条数」）；建议级 2 项在案（TermTip 补 Indextts/Irodori 页、SynthesisPage 旧 ResultPanel 底座统一）；纯前端改动，typecheck/eslint/build 全过）

> 本次文档更新时间：10.17 22:20 [BY ZCode]（阶段 35补1：/setup-matt-pocock-skills 落地 + 工作池 triage 11 票（#1~#11，HANDOFF 下一步表已收敛至 GitHub Issues）+ ready-for-agent 三票清空——#6 TermTip 补三页 13 词条、#7 SynthesisPage 结果链路统一 useResultStack（切页返回不丢）、#8 ddsp-svc 旧根收口真迁移完成（上传落盘同步改新根）；真机训练闭环挂后台显存监控（≥4700MB 自动跑，结果 .tmp/autosmoke-result2.txt））

> 本次文档更新时间：10.19 12:58 [BY Antigravity]（阶段 37：AI 声音知识图谱与规范导出包 K0~K5 体系建立、Linear 极简暗色重构与三大一等视图；gsv5 运行时服务源码恢复与 scripts/gsv5.mjs launcher 补全；/api/health 接入 gsv5 汇总；当前显存空闲 ~6.1GB）

> 本次文档更新时间：10.19 13:28 [BY Antigravity]（阶段 38：GPT-SoVITS v5 设置页服务控制卡与全站状态卡贯通，SettingsPage / AppShell / App.tsx 探活与 package.json 脚本全链路闭环，typecheck/build 全绿）

78. **显存不足时 GPU 推理会「溢出共享内存」假死（阶段 36 实测）**
    Windows + WDDM 下，显存接近占满时 torch 会把溢出的部分搬到**共享内存（系统内存 + PCIe 搬运）**，
    表现为 `nvidia-smi` GPU 利用率 100%、CPU 时间持续上涨、但合成 20+ 分钟不出结果——不是死循环，
    是「在 PCIe 上算」。试金石 v5turbo 4 步本应秒级，在 2776MB 空闲显存下硬跑就撞了这个。
    **推论**：带 GPU 的服务准入门槛必须是硬门槛（本项目各服务已是），任何「裸调脚本/试金石」也必须
    先看 `nvidia-smi free`；不满门槛就等窗口或显式 `GSV5_DEVICE=cpu`。另一个信号组合：
    「GPU 100% + 显存 used≈total + 无输出」= 溢出假死，直接杀进程重查显存。

> 本次文档更新时间：10.19 [BY ZCode]（阶段 39：knowledge-atlas 前端全量视觉重构——design-studio 决策页锁定「知识总簿·年鉴体」替换 Linear 世界，index.html/style.css 重写 + DESIGN.md 由建成世界重写 + 渲染/交互/对比度全验证；数据源 data.js 契约未动，knowledge-export 管线无回归。新坑备忘：**带 transform 动画的祖先（即使 fill 后计算值是单位矩阵）会劫持子元素 fixed 定位的包含块**——fixed 元素挂在 body 直下；**窄栏（<40em）两端对齐遇长 latin token 必出巨缝**，overflow-wrap:anywhere 不救（token 小于栏宽不触发），直接用起点对齐）

> 本次文档更新时间：10.21 [BY ZCode]（阶段 40：6GB 极限显存校准 + 暖机真实合成 + 网关服务身份收敛。新增坑 79/80）

79. **准入门槛的「估计值」必须在实测后回填，6GB 极限卡会把估低放大成假死（阶段 40 校准）**
    用户 10.21 明确：本机**常跑显存极限只有 6 GB**。此前两处门槛一直停在「估计值」：
    - IndexTTS `REQUIRED_VRAM_MB=3072`，而坑 26 早就实测净占 **5.27 GB**（空闲 5548 → 281 MB）——
      3072 的门槛放进来的每一条路都会在推理期溢出共享内存，正是坑 78 的假死；
    - gsv5 v5turbo `3072`（注释自称「待实测的保守值」），坑 78 实测 2776 MB 就假死，说明 3072 不可信。
    **已校准**：IndexTTS → **5500**（净占 + ~230 MB 峰值余量）、gsv5 turbo → **3584**（对齐 dev 档），
    preload 账本与前端兜底常量三处同步（真源在服务端，坑 19）。
    **阶段 49 补充（11.09 实测）**：gsv5 冷进程全链峰值净增 **4039 MB**（used 1301→5340，
    最短一行文本），**已高于 3584 的门槛约 450MB** —— 按本条原则应回填 4096，并同步
    `server/src/services/preload.ts` / `app/src/lib/resources.ts` / `.tmp/verify_vram_gates.py` V3；
    本轮只记录不改常量。
    **推论**：门槛不是「模型文件大小」，是「实测净占 + 峰值余量」；写 `待实测` 的常量要留
    TODO 直到真测过——6 GB 卡上估低的代价不是报错，是 20 分钟假死。另：**unload 必须
    先 `gc.collect()` 再 `empty_cache()`**（transformers 系模型普遍有循环引用，不清引用图
    empty_cache 归还不了多少）——现在五个运行时全部对齐这个顺序。

80. **netease 暖机只加载不预热，冷启动首条合成 378 s 是算子首跑不是加载（阶段 40）**
    `/v1/confucius/warmup` 原来只 `ensure_loaded()`，cuDNN autotune / kernel 编译 /
    allocator 池扩张的代价原样转嫁给用户第一条请求（实测 378 s，稳态 RTF 2.0~2.5）。
    **已修**：warmup 之后跑一次 `warmup_real()`——3.2 s 低幅正弦当参考音（缓存在
    `.data/warmup_ref.wav` 复用）、fast 档最小步数（`num_beams=1, n_timesteps=8`）
    跑一句两字文本，产物即弃。**预热失败只记录不阻塞**：warmup 是优化不是准入，
    不能把「模型已就绪」变成 500，失败原因带在响应 `warmup_real` 字段里。
    推论：凡是「带 warmup 端点的懒加载服务」，warmup 的语义要想清楚是「只加载」
    还是「可试跑」——8 GB 级别的卡上算子首跑的代价（分钟级）远大于加载本身。
    （真机效果待验证：显存 ≥5 GB 时跑一次 warmup，看 `warmup_real.done` 的耗时
    与紧随其后的第一条真实合成是否不再出现分钟级首跑。）

81. **五个运行时的「服务身份」收敛为 `server/src/services/serviceCatalog.ts`（阶段 40）**
    服务 id、baseUrl、卸载端点曾经散在三处：arbiter 的 `ALL_SERVICES`/`RELEASE_ENDPOINTS`、
    preload 各模型自己的 `release()`、config 里各自的 `baseUrl`——Irodori 接入时
    「运行时/仲裁器/预加载/资源预估四处记账」就是这么来的，第六个运行时还会再犯。
    **现在**：加运行时 = `config/index.ts` 加 baseUrl + `serviceCatalog.ts` 加一行，
    arbiter / preload 自动跟随。两个配套约定：仲裁器要区分「没起（ECONNREFUSED，
    跳过不报错）」与「真失败」，所以它按表自己发请求；preload 的让位语义用
    `releaseServiceModels()`（吞一切错误）——**别把吞错误的版本给仲裁器用**。
    对外契约零变化：`FocusEngine` / `PreloadModel` / `FocusReport` 原样。

82. **worker 对 `load` 只回无 id 的 `ready`，`warmup()` 会挂满 1800 s 才超时（阶段 41 修）**
    R2T2 的 JSON 行协议里，manager 的 `_request()` 等的是**带 id 的 `result`/`error`**，
    而 worker 的 `load` 分支只 `emit({"type":"ready"})`（无 id 广播，reader 线程只拿它置
    `model_loaded`）——pending 请求永远等不到回应。此前从未暴露，因为 Windows 上
    worker 根本起不来（vLLM 无发行包），`warmup()` 的挂死路径没被走到过。
    **修法**：worker 处理 `load` 后补发 `{"type":"result","id":...,"loaded":true}`。
    推论：**「广播事件」与「请求应答」是两条通道**，协议里每个请求都必须有带 id 的应答；
    只在一条链路能跑通时写另一条，八成藏着这种洞（坑 77 的 `AbortSignal.timeout(0)` 同源）。

83. **断点续传的半截文件不能长得像完整产物（阶段 41 修，`scripts/download_netease_weights.py`）**
    流式下载中断（IncompleteRead）后残件留在 staging，且 `download_one` 的判重只看
    「文件存在且 >0」——下次重试会把 434/2644 MB 的残件当缓存**直接铺进 HF 缓存**，
    之后 transformers 读到的就是永远解码失败的权重。实测 t2s_model 断在 434 MB。
    **修法**：`fetch()` 改落 `<name>.part`，成功后 `os.replace` 原子改名，失败即删残件；
    同时 HF 缓存里已有的文件直接跳过（脚本可重入，不再每次重拖 2.6 GB 的 t2s_model）。
    推论：**一切「下载→落盘→后续步骤引用」的脚本，判重必须发生在「成功落盘」之后**；
    中断状态要么不可见（.part），要么带标记。

84. **`shlex.split` 默认（posix=True）会把 Windows 路径的反斜杠当转义吞掉（阶段 41 二次踩中）**
    `"F:\a\python.exe"` 经 `shlex.split(p)` 变成 `F:apython.exe` → `subprocess` 报
    `WinError 2 系统找不到指定的文件`，而文件明明存在。第一次踩中是
    `netease/app/r2t2.py::_spawn`（所以它写了 `posix=False if Path(p).is_absolute() else shlex.split(p)`），
    阶段 41 在 `scripts/preflight_netease.py` 的 R2T2 解释器探测里**又踩了一次**。
    **规矩**：凡是「允许整条命令行」的 Windows 路径配置（NETEASE_R2T2_PYTHON 这类），
    切词必须沿用 `_spawn` 的同款分支；两处以上要用就抽公共函数，别各写各的。

85. **给 R2T2 建 venv：CUDA torch 必须压轴装（阶段 41 实测）**
    `pip install transformers==4.57.6 accelerate ...` 一口气装下来，pip 的解析器会把 torch
    升到 PyPI 的 **2.14.1（CPU 版）**，把先装的 2.7.0+cu126 覆盖掉。另外今天网络不稳，
    `pip install torch --index-url .../cu126` 两次都死在哈希校验（2.5GB 下载中途损坏）。
    **修法（已写进 netease/README.md 步骤注释）**：普通依赖先装、qwen-asr/r2t2 用
    `--no-deps`、**torch 最后装**；网络差时直接从 netease venv 拷
    `torch/ torchgen/ torio/ torchaudio/` 四个目录（同解释器同平台，即拷即用，
    注意 torchaudio 2.7 的伴生包 `torio` 别漏）。

86. **ASR 准入「整板一道门槛」两头失真：small 被误拦、large-v3 被误放（阶段 42，坑 24/72 同族补票）**
    `engine.py` 引擎注册表里 `asr` 槽是静态 2048 —— 那是按「板块默认配置 = Paraformer-large fp32」
    定的一次性取值（注释写明「取能跑起来的量级，宁估高」）。注册表粒度天生是**引擎**（谁有资格持卡），
    参数空间（backend×size×precision×model）在板块侧，两边一直没接上。6GB 机器上一个数必然两头失真：
    **whisper small（实际 <1 GB）被 2048+512 预留误拦；large-v3 fp16（实际 3.5~5 GB）被 2048 误放
    → 跑一半 OOM / 坑 78 假死（危险方向）**。
    **修法**：`asr/catalog.py` 加 `REQUIRED_VRAM_MB` 表 + `required_vram_mb(backend,size,precision,model)`；
    `EngineRegistry.acquire(..., required_mb=...)` 支持覆盖（不传 = 行为不变，回落静态档）；
    `routers/asr.py` 三处申请点**先 `ctx.asr.resolve()` 拿真实组合再设门**——必须传 resolve 之后的值，
    因为 resolve 里有「中文/粤语改用 FunASR」的换后端决定，门槛要跟着换后的算；数据集任务把解析结果
    回填 request（参数只决定一次）。表值是**量级估算（宁估高）**，真机 nvidia-smi 画像后回填（同坑 26 做法）。
    回归锁 `.tmp/verify_asr_gate.py` **25/25**（用整合包 py3.9 跑 = trainer 真实环境口径）。
    推论：坑 24（按精度分档）/ 72（按 batch 分档）/ 本次（按尺寸×精度分档）是**同一条原则的三个实例**
    ——凡「随请求参数变化」的资源需求，门槛必须参数化；注册表管槽位互斥，参数化门槛真源放板块侧，
    调用方 acquire 时把值传进来。

87. **按路径启动的 worker，脚本目录会以 sys.path[0] 遮蔽同名 site-packages 包（阶段 41补1 实测）**
    `r2t2_worker.py` 按路径启动时 `sys.path[0] = netease/app/`，里面的 **`r2t2.py`（进程管理器）**
    遮蔽了 site-packages 的 r2t2 推理包 —— worker 里 `from r2t2 import R2T2ASRModel` 实际 import
    到的是自家 manager，报 `attempted relative import with no known parent package`。
    为什么躲了两天才炸：`python -c "import r2t2"` 探活（cwd=仓库根，无遮蔽）与 ping 协议冒烟
    （不 load）都覆盖不到，**只有真 load 才走那条 import**。CPU 冒烟第一次真 load 就撞上。
    **修法**：worker 是自包含的（只依赖 site-packages），`main()` 开头把脚本目录从 sys.path
    整个摘掉；回归锁 R5（`verify_r2t2_offline.py --runtime`）用坏模型路径触发真 load，
    断言错误是「模型缺失」语义而非 ImportError。
    推论：坑 31（embedded 忽略 PYTHONPATH）与坑 41（`-m` 无 sys.path[0]）是同一家族——
    **「按路径启动 + 脚本目录进 sys.path[0]」的 worker，通用名（config/errors/r2t2）撞车是
    定时炸弹；探活覆盖不到懒加载路径，回归锁必须真发一次 load**。

88. **测试素材要先验能量：数字静音的 wav 会得到「空文本」，那是模型的正确输出（阶段 41补1）**
    `.tmp/` 里两个 irodori 参考 wav 实测 rms=0.0000/peak=0.000（纯数字静音）——CPU 冒烟转写
    0.78s 出空文本，差点误判成「转写链路坏了」。模型对静音的应答就是空串。
    **修法**：冒烟脚本加载后先算 peak，<1e-4 打 [warn] 指明「空文本是正确输出，换真人素材」；
    真人素材实测：3.8s 日语 → 「今日の会議は午後3時に変更になりました」（2.86s，CPU fp32
    RTF≈0.75）；6.7s 中文 → 完整转写（3.84s）。
    推论：**验「模型坏了没有」和「模型好不好」要分开**——静音素材只能验链路通，文本质量
    必须用已知内容的真人语音。

89. **DDSP-SVC 训练脚本不能直接按路径启动（embedded Python 的 sys.path + rmvpe 相对路径）**
    整合包 `runtime/python39._pth` 固定了 `sys.path`，**既不包含 cwd 也不包含脚本目录**；
    RVC 的 `preprocess.py` 自己 `sys.path.append(os.getcwd())`，DDSP 的没有 → 直接跑
    `vendor/ddsp-svc/preprocess.py` 会死在 `ModuleNotFoundError: No module named 'logger'`。
    另外上游 rmvpe 写死 `pretrain/rmvpe/model.pt`（相对 cwd），而权重在
    `models/pretrained/ddsp/`。**修法**：`trainer/app/svc/train_preprocess.py` 按路径注入
    vendor 根；调用方把 cwd 固定到任务工作目录，并在那里给 rmvpe 建链接。
    `train_entry.py` 同理（训练脚本也 import `logger`/`reflow`）。

90. **上游 `DotDict` 在 Windows spawn 下不可 pickle（Linux fork 不暴露）**
    `vendor/ddsp-svc/logger/utils.py::DotDict.__getattr__` 对所有未知属性返回 None（而不是抛
    AttributeError），pickle 查找 `__getstate__` 时拿到 None 并调用它 → Windows 的
    `ProcessPoolExecutor` 启动 worker 时报 `TypeError: 'NoneType' object is not callable`
    （`multiprocessing.reduction.dump`）。Linux 的 fork 不序列化 initializer 参数，所以上游一直正常。
    **修法**：`train_preprocess.py` 在 import 上游前把 `utils.DotDict` 换成同语义、但对 dunder
    正确抛 `AttributeError` 的可 pickle 实现；子进程导入 `__mp_main__`（同一个包装器）时自动应用。

91. **torch 2.0 与上游 torch≥2.3 的两处 API 差异（训练段）**
    整合包是 torch 2.0.0；上游 `reflow/solver.py` 写 `from torch.amp import GradScaler`，
    `optimizer/chained_optimizer.py` 写 `from torch.optim.optimizer import ParamsT` —— 两个名字
    都是 2.3+ 才有。**修法**：`train_entry.py` 在 import solver 前补
    `torch.amp.GradScaler = torch.cuda.amp.GradScaler`、`torch.optim.optimizer.ParamsT = Union[...]`。
    这是版本 shim，不是上游补丁；升级 vendor 或换训练 venv 时要重新评估。

92. **CPU 零显存通道会让 CUDA checkpoint 反序列化失败**
    CPU 模式设 `CUDA_VISIBLE_DEVICES=""` 是为了让 rmvpe 的 `infer_from_audio` 不自作主张用 GPU；
    但 RMVPE / ContentVec 的 `torch.load` 上游没写 `map_location`，权重是从 CUDA 张量保存的 →
    `Attempting to deserialize object on CUDA device 0 but device_count() is 0`。
    **修法**：`training.run` 透传 `SVC_PREPROCESS_CPU=1`，`train_preprocess.py` 在 CPU 模式下
    给 `torch.load` 补默认 `map_location='cpu'`（父进程与 spawn 子进程都执行）。

93. **上游只在 `interval_val` 整数倍存档，小数据集会「跑完什么都没有」**
    `train_reflow.py` 的保存点在 `global_step % interval_val == 0`，官方默认 2000；10 条音频、
    batch 8、200 轮只有 250 步 → **训练正常结束但磁盘上没有 `model_*.pt`**。
    **修法**：`train_entry.py` 用记录型 Saver 包住 `reflow.solver.train`，训练结束后补存最终
    `model_<global_step>.pt`；同时 `training._pick_interval()` 选能整除总步数的验证/存档间隔
    （≤2000，找不到就取总步数）。**凡是「只有定时存档」的上游训练脚本，都要在收尾补一次最终存档。**

94. **`interval_log=10` + 小步数 = 一条训练日志都没有（界面永远停在 0.3）**
    阶段 44 首次 job 回归就踩到：总步数 1 时，`step % 10 != 0`，上游一行 `epoch: ... loss: ... step:`
    都不打，前端只能看到「训练中」。**修法**：`training.run` 按总步数自适应
    `interval_log`（≤50 步 → 1，≤500 → 5，否则 10）。**不要**用宽松的 `step:` 正则兜底——
    验证阶段的 tqdm 行 `sample time step:  50%|...` 也会命中，表现为进度条跳到 `step 100/1`。

95. **`SvcError` / `VcError` 没有登记处理器 + 训练失败被调度器标成 succeeded**
    前者不在 `SovitsError` 体系里，FastAPI 没有 handler → 端点里的业务错误全变成裸 500
    （阶段 44 补了 400 + code/hint 的 handler）。后者是调度器的语义：
    `_execute()` 只看 runner 是否抛异常，runner 返回 `{ok:false,...}` 仍会被标 SUCCEEDED；
    RVC 训练此前「失败但历史显示成功」就是这个原因。**修法**：runner 在 `ok=False` 时抛
    `RuntimeError(error + hint)`、取消时抛 `asyncio.CancelledError`；RVC 与 DDSP-SVC 两侧都改了。

96. **DDSP-SVC 训练的静态 6144 门槛会把 6GB 卡误挡（GPU 画像回填，阶段 44）**
    `ENGINES["train"] = 6144` 是按 GPT-SoVITS/RVC 训练定的静态档；DDSP-SVC 实际轻得多。
    2026-10-24 GPU 实测（RTX 4060 Laptop 8GB，12 条 3.2s 素材，batch 8 × duration 2s，
    fp16，cache_device=cpu，workers=1）：整链（预处理 + 训练 + 验证）nvidia-smi 峰值
    used **3234MB**、基线 1817MB，**增量 1417MB**；训练 2 步约 2.6s；产物 GPU 加载 +
    raw 转换 3.2s 音频 2.14s（含加载）。当时 free 6141MB，静态门槛要 6144+512=6656 →
    会被误拒，而实际完全跑得下。**修法**：`training.required_vram_mb(batch, duration, workers)`
    = `max(2048, min(6144, 1024 + 48*batch*seconds + 800*(workers-1)))`；runner 用
    `engines.acquire("svc_train", required_mb=...)` 覆盖静态档，preflight 显示同一数值。
    这是坑 24/72/86「门槛随请求参数变化」的第四个实例；重新测画像的入口是
    `.tmp/smoke_svc_train_gpu.py`（旁路采样 nvidia-smi 峰值）。

97. **ASR 的语种能力是「模型级」，不能按 backend 级清单先换后端（阶段 44补2）**
    外部报告把 SenseVoice 日语失败写成「normalize 把 ja 改回 zh、落到 Paraformer」，实际不是。
    `ASR_BACKENDS.funasr.languages` 只有 `zh/yue`（官方脚本口径），而 SenseVoice 自己支持
    `zh/en/ja/ko/yue`。旧 `AsrEngine.resolve()` 的顺序是：先按 backend 清单发现 ja 不支持 →
    切到 fasterwhisper；**但显式传入的 `model=iic/SenseVoiceSmall` 不会跟着变** → 最后
    `_build_whisper('iic/SenseVoiceSmall')`，报一个看似「HF 权重缺失」的加载错误。
    **修法**：`catalog.resident_model_meta()` / `backend_model_languages()` /
    `default_resident_model()`；显式 model 的 backend 与语种集合为权威，先认 model 再决定
    是否换后端；`normalize(..., language_pool=...)` 用模型级语种；显式 model 与语种不匹配
    返回 400 `LANGUAGE_UNSUPPORTED`，不静默改写；显式 Whisper 模型也不会被 zh/yue 自动切走。
    回归 `.tmp/verify_asr_sensevoice.py` A4~A10。

98. **权重/专用运行时就绪必须在 `engines.acquire()` 之前检查；`available` 也必须包含它们（阶段 44补2）**
    ASR 路由原先先 `engines.acquire()` 再 `_ensure_resident()`；低显存窗口会先返回
    429/`VRAM_INSUFFICIENT`，把「缺权重/缺运行时」误报成「显存不够」。同时
    `/api/capabilities` 的 `available` 只看 runtime.reachable，SenseVoice 权重缺失也报 true。
    **修法**：新增 trainer `GET /v1/asr/readiness`（轻量、不扫数据集）与
    `resident_model_status`（weights_ready/source/path/hint + runtime_ready/hint + 参数化 vram）；
    ASR 路由在 acquire 之前 `_raise_if_weights_missing()` → 503 `WEIGHTS_MISSING` 或
    `SENSEVOICE_RUNTIME_MISSING`（hint 带下载/建 venv 命令）；网关固定 model 的 ASR 能力
    `available = reachable && weights_ready===true && runtime_ready!==false`（状态缺失按 false），
    并新增 `weights_ready/weights_source/runtime_ready`。faster-whisper 无固定 model，
    仍按运行时可达（weights_ready=null）。
    **别把「已知模型缺权重」退回 remote 别名静默下载**：现在只允许未知自定义 model 走 remote。

99. **SenseVoice 的能力元数据不能沿用 Paraformer：没有 size、不挂 VAD、逐字无 ITN、门槛 1536（阶段 44补2）**
    （2026-11-09 追加）**富文本 emoji 要剥**：`rich_transcription_postprocess` 会把情绪（😊😔😡😰🤢😮）
    与事件（🎼👏😀😭🤧😷）渲染进文本，worker 已用 `app/asr/sensevoice_text.py::strip_markers()`
    统一剥掉；以后换 SenseVoice 版本或改 postprocess 时要同步核对这两个集合。
    `capabilityCatalog` 原来给 SenseVoice 固定 `size:large`、vram 2048（引擎静态档），
    但 SenseVoice 没有尺寸概念，实际 ASR 参数化门槛是 1536；`_build_funasr()` 的
    non-Paraformer 分支也只传 model。**决定**：保留「不挂 VAD」——耳语/ASMR 的气声会被 VAD
    当静音切掉；worker 固定 `use_itn=False`，保持逐字文本，不做标点/数字 ITN 改写；
    字幕场景如需要标点，调用方后处理或后续加开关。元数据已改为 `size` 移除、
    vram_source 指向 `/v1/asr/readiness`、hint 写明 1536/无 VAD。
    本地权重探测新增 `tools/asr/models/SenseVoiceSmall`、`iic/SenseVoiceSmall` 与
    `MODELSCOPE_CACHE/models/iic/SenseVoiceSmall`；权重已落地 897MB。

100. **整合包 FunASR 1.0.27 不支持 SenseVoiceSmall，必须独立 venv + 常驻 worker（阶段 44补2 真机踩到）**
    `iic/SenseVoiceSmall` 的 `config.yaml` 写 `model: SenseVoiceSmall`，但 FunASR 1.0.27 的
    `tables.model_classes` 只有旧的 `SenseVoice`（Whisper 架构），加载直接
    `TypeError: 'NoneType' object is not callable`（`model_class=None`）；`trust_remote_code`
    在 1.0.27 里也没有实现。快照 README 明确要求先升级 funasr。**不要**升级整合包的 funasr
    （会波及 GPT-SoVITS 的 ASR 训练/官方脚本）。
    **已落地**：`trainer/sensevoice-venv`（py3.12.10 + torch 2.7.1+cu128 + funasr 1.3.30 +
    modelscope 1.40.2 + transformers 4.57.6 + tokenizers 0.22.2 + huggingface_hub 0.36.2；
    用 gsv5 的 uv 缓存安装，约 6.1GB，gitignore），`SENSEVOICE_PYTHON` 可覆盖；
    `trainer/app/asr/sensevoice_worker.py` + `sensevoice_client.py` 走 JSON-lines，stdout 协议
    与 FunASR 日志隔离，主进程不 import 新 funasr；worker 的 `key` 不含 language，切 ja/zh
    不重载。**GPU 实测**（free 6313 窗口）：常驻增量 **+1050MB**、峰值 **+1099MB**、最低
    free 5214MB；worker 首载约 **23.5s**，热态 zh/en **0.27~0.29s**（ja 首条含 warmup 约 6s）；
    CPU 加载 6.4s、RTF 0.17~0.26。真实 ja/zh/en 样例全部正确；HTTP load→transcribe→unload
    全 200。**没有自动重启 llama-server**（用户选择测完不重启）。

101. **批量页显存预估不能只看引擎锁；也不能让 GPT-SoVITS 任务页建议「关闭 GPT-SoVITS」**
    （阶段 45 用户实测）。`/v1/engines` 的 `active` 只是任务期间的互斥锁，模型可能在两次任务
    之间仍然常驻；「是否已加载」的真值是 `/health.pipeline.loaded`。只按 `active` 判断会让
    已常驻的 3GB 再被扣一次，得出「还差 1.8GB」。另外 `ResourceBudget` 的
    「关闭 GPT-SoVITS 服务」只应在任务**不使用** :9881 时出现 —— 批量 / 训练 / RVC / SVC /
    ASR / UVR5 全在这条服务里，关掉等于关自己。判定已改为 `sovits_loaded` + `TRAINER_TASKS` 排除。

102. **纯 `.pth` 是 SoVITS 权重，不是完整音色；必须配同版本预训练 GPT**（阶段 45）
    网上下载的 GPT-SoVITS 模型常常只有 `.pth`（SoVITS），没有 `.ckpt`（GPT）。可用，但：
    ① 只给 SoVITS 时另一侧必须**显式落到同版本预训练 GPT**，不能沿用「最新训练产物」；
    ② 版本必须匹配（v2/v2ProPlus/v3/v4 不能混），版本不符应在加载前 400；
    ③ 仍然需要参考音频（3~10 秒，最好同角色），`.pth` 只解决音色模型；
    ④ `.pth` 也是 RVC 的扩展名，别把 RVC 模型放进 GPT-SoVITS；
    ⑤ 音色库注册表已允许 `.pth` 作主权重，但同目录只有一个 `.ckpt` 时 `.pth` 仍按配套收；
    ⑥ 版本识别读文件头（官方 `head2version`：00~06），`PK` 旧权重按体积回退。
    ⑦ **`s1v3.ckpt` 是 GPT（s1）底模的版本号，不是 SoVITS v3**：官方 `v2Pro` / `v2ProPlus`
    的 `t2s_weights_path` 都指向它（`TTS.py` default_configs），配的是 `s2Gv2ProPlus.pth`。
    看到 `s1v3.ckpt` 不要以为模型被切到了 v3。
    ⑧ **参考音频的 `prompt_lang` 必须与音频真实语种一致**（用 ASR 核对）：2026-10-28 实测
    仁菜参考（日语）被存成 `zh`，配中文文本时模型提前 EOS，只出 **0.74s** 短音频；
    同权重换中性中文参考「男」后中文 3.78s / 日文 4.22s 正常。长（6.7s）、表达性强的动漫台词
    本身也容易让 GPT 提示过强；优先用 3~5s 干净、中性、同语种的参考。批量页已加跨语种警告。

103. **前端已解析的 `/api/...` 地址不能再交给 `resolveAudioUrl`**（阶段 45 批量页下载踩到）
    批量结果把 `audio_url` 先存成解析后的 `/api/sovits/files/...`，下载按钮又调用一次
    `resolveAudioUrl`，拼成 `/api/sovits/api/sovits/files/...` → 404；播放器用已解析地址所以能播。
    修法：状态里存服务端原始 `/files/...`，渲染/下载各解析一次；并让 `resolveAudioUrl` 对
    `/api/` 前缀幂等，兼容旧持久化结果。

104. **Radix Dialog 程序化关闭偶发收不到 `animationend`，已关闭的弹窗会留在 DOM 里**
    （阶段 45 批量页「导入参考音频」保存成功后实测：`data-state=closed` 但 `display:grid`、
    `opacity:1`，计算出的 `animationName=exit` 已结束但元素没卸载）。给受控 Dialog 加
    `key={open ? 'open' : 'closed'}` 强制卸载即可；不要只依赖 `open=false` 的 exit 动画。

105. **`/v1/catalog` 的 `languages` 历史上用 `code`，前端 `SovitsCatalogEntry` 契约用 `id`**
    （阶段 45 用户实测：音色库「参考音频语种」下拉全部打勾、选不中别的语种）。直接
    `SelectItem value={item.id}` 会让所有 value 都是 `undefined`，Radix 把它们当成同一个值。
    已在 `sovitsApi.catalog()` 里把 `code` 归一成 `id`，并在后端 `LANGUAGE_PRESETS` 补 `id`
    （保留 `code`）；新加任何 Select 选项都要保证 value 唯一且非空。

106. **IndexTTS 分段情感是「服务端逐段生成 + 拼接」**（阶段 46）
    `POST /v1/synth/segments` 的 `segments` 是 multipart 里的 JSON 字符串；每段支持
    `emo_vector`（8 维或 null）+ `emo_alpha`，参考音频/语言/时长系数全局。段间 `gap_ms`
    0~1000（默认 120），每段首尾 5ms 淡入淡出，**采样率不一致会 400**
    `SAMPLE_RATE_MISMATCH`。每段预设是 one-hot 8 维；精细 8 维仍用单段模式；`emo_file`
    不分段。新增端点必须重启 IndexTTS 服务；真机测试需约 5.5GB 空闲（GPT-SoVITS 常驻时不够）。

107. **RVC/SVC 与 GPT-SoVITS 同属 :9881，网关 arbiter 按服务让位释放不了同进程引擎**
    （阶段 46 用户实测：RVC 页 free 0.6GB / 需 2.5GB，GPT-SoVITS 常驻占着）。RVC/SVC 的
    加载态真值是 `/v1/vc|svc/pipeline.loaded`，不是 `/v1/engines.active`（后者只是任务锁）；
    资源卡的「只跑这一个模型」/「释放常驻显存」在目标模型未加载时还要调 trainer
    `/v1/engines/unload` 清掉同进程引擎，否则 GPT-SoVITS 一直不放。目标模型已加载时不要卸，
    避免把用户要用的模型误伤。设置页 GPT-SoVITS 卡已加「包含能力」列表（状态 + 单独卸载 + 全部卸载），
    加载仍回各功能页；这是模型级控制，不是进程级。

108. **PyMSS 试迁移已否决（2026-10-28 用户裁决）**：用户耳听 4_HP-Vocal 杂声多，明确
    「有限显存下 UVR5 才是最优解」。生产代码已恢复纯 UVR5，`pymss/` 仅保留未接入的实验记录；
    以下为 A/B 与技术记录，**不要再把 PyMSS 接回生产**。
    - PyMSS 需要 py3.12 + **cu128 torch**；PyPI 默认 torch 是 CPU，`torch.cuda.is_available()` 必须显式验证。
    - 25s ASMR 片段：HP2 UVR5 12.7s/+1041MB vs PyMSS 48.5s/+3210MB；HP5 UVR5 10.7s/+1197MB
      vs 3HP 66.9s/+3274MB；DeReverb UVR5 10.9s/+1019MB vs PyMSS 57.5s/+2833MB。
      PyMSS VR 基本按 fp32 跑；`use_amp=True+batch_size=1` 实测 39.2s/+3313MB，没有解决。
    - BS-RoFormer 例外：PyMSS 9.2s/+1.9GB，UVR5 CLI 因整合包缺 `.yaml` 失败（引擎走内置配置可跑）。
    - DeEcho/DeReverb 的干净 stem 是 `No Reverb` / `No Echo`，不是 `vocals`；`PymssEngine` 已映射。
    - 训练旧模型 ID 走 `PYMSS_TRAIN_ALIASES`；`onnx_dereverb_By_FoxJoy` 无映射，明确报错。
    - PyMSS 的门槛用专用 `vram_mb`（HP2 3400 / vocal_main 3500 / hifi 2100 / dereverb 3000），
      不能沿用 UVR5 的 2048/4096。
    - 默认保持 `uvr5`；P6 前需耳听、许可核对、BS 同口径基线和 P5 全量回归。
    - `unload_all()` 已修为遍历所有注册 unloader（loaded 但 active 为空的管线也能卸）。

109. **gsv5（v5）加载依赖 cwd = `gsv5/upstream`，且上游 `TTS_Config` 只收 dict**（阶段 47补2）
    报错 `加载 v5 变体 v5turbo 失败：No module named 'ERes2NetV2'` 的根因不是缺包，而是 cwd：
    `scripts/gsv5.mjs` 以 `gsv5/` 起服务，而上游 `TTS.py` 的 `now_dir = os.getcwd()` 和
    `sv.py` 的 `os.getcwd()/GPT_SoVITS/eres2net` 都按 cwd 拼相对路径（vocoder/SV 权重同理）。
    `gsv5_engine.ensure_upstream_on_path()` 现在会 `os.chdir(upstream)` 并注入
    `upstream`、`upstream/GPT_SoVITS`、`upstream/GPT_SoVITS/eres2net` 三个路径。
    另两处易踩：① 上游 `TTS_Config(configs: dict|str)`，旧 kwargs 调用必 TypeError，且 `version`
    必须是 `v5turbo`/`v5dev` 等具体变体名、放在 `custom` 键下（否则回落 v2 默认）；
    ② `pretrained_models/sv/pretrained_eres2netv2w24s4ep4.ckpt` 不在上游 git 里，需从
    v2pro 安装包补（gsv5 的 `pretrained_models` 只链了 hubert/roberta）。
    改完先做 CPU 冒烟（`GSV5_DEVICE=cpu`，不占显存）：v5turbo 预加载约 26s，48k 合成可用。

110. **全局音频播放条统一用 `SlimAudioPlayer`；音频路由必须支持 Range**（阶段 47补3）
    原生 `<audio controls>` 在窄容器里进度条只有几十像素，长音频无法拖动；全项目已替换为
    `app/src/components/features/SlimAudioPlayer.tsx`（单行、全宽细进度条、拖动/键盘、音量、下载）。
    新增页面播放音频不要再写原生 `<audio controls>`。后端返回音频时也不能裸
    `createReadStream().pipe(res)`——没有 `Content-Length`/`Accept-Ranges` 时 Chrome 拿不到时长、
    seek 无效；网关 `/api/voicelib/*/audio` 已改 `res.sendFile`（自带 Length/Range/ETag）。
    批量页结果行现在是「信息一行 + 播放条整行」，别再把播放器塞回 220px 的固定宽度里。

111. **产出记录页的音频在 `artifacts.results[]`；trainer `/files` 必须支持 Range**（阶段 47补6）
    - 批量 `infer` 任务的顶层只有 `zip_url`/`manifest_url`/`workdir`，音频逐条在 `results[]` 的
      `audio_url` 里；`collectTracks()` 现在会展开成逐条 audio 轨道（标签带序号/时长/文本），
      ZIP/清单/权重等非音频标为 `kind:'file'`，不要塞进播放器。
    - 只有本机路径没有 URL 的 trainer 输出，前端按 `trainer/.data/outputs/<rel>` 推导 `/files/<rel>`；
      如果自定义了 `OUTPUTS_DIR`，推导会失效，应让后端补 URL。
    - trainer 的 `/files` 在 Starlette 0.38 的 `StaticFiles` 下不支持 Range（浏览器 `seekable=[0,0]`），
      已改为 `trainer/app/file_serve.py` 的单区间 Range 路由；`/v1/voices/:id/audio` 与
      `/v1/annotations/audio` 同步。**改后必须重启 :9881** 才会对运行中的进程生效。
    - 网关的 `sendFile`、trainer 的自定义 Range 路由都只服务本地回环；新增文件路由务必做根目录
      `resolve()` + `relative_to()` 校验，别把任意路径读出去。

112. **gsv5 的 `/v1/unload` 不归还「首次 CUDA 初始化」的一次性成本（约 1.5GB，阶段 49 实测）**
     进程还没加载过任何模型时 free = 6619 MB；`v5turbo` 装载 → 合成 → `/v1/unload` 后只回到
     **5021 MB**，再调一次 unload 不动。**但这不是每次循环的泄漏**：再走一轮 load(4.7s, 2570MB)→unload
     后水位仍在 4637 MB（与 4619 同量级）。残留来自 CUDA context + cuBLAS/cuDNN workspace +
     上游模块级缓存，属于**进程级**开销，`gc.collect()+empty_cache()` 拿不回来。
     **后果**：出 gsv5 后 free 只剩 5021 MB < netease fp16 门槛 5120 —— 界面显示已卸载却仍开不了下一套模型。
     **正确动作是停服务进程（`GET/POST /api/gsv5/service` 或杀端口），不是只 unload。**
     同族提醒：`ResourceBudget` 的「释放常驻显存」对 gsv5 只做 unload 是不够的。
     另：gsv5 **没有 `warmup_real` 等价物**，进程启动后第一条合成要 14s（RTF 3.47，算子首跑），
     稳态 0.246 —— 和 netease 修前 378s 同源，量级上还能接受，暂不改。

113. **R2T2 的 GPU 峰值不吃素：6144 门槛是准的，6200 护栏没有余量（阶段 49 实测）**
     文档（坑 12/41）写「净占 ~5.5GB、GPU 模式约 5.9GB」。11.09 真机（RTX 4060 Laptop 8GB、
     transformers 后端、bf16、batch=1、8.4s 中文轻语输入，nvidia-smi 0.5s 采样）：桌面基线 used 1742 MB、
     峰值 used **7876 MB** → **峰值净增 ≈6134 MB**，**采样最低 free 只剩 82 MB**；
     load 60s（含 2.8s 静音预热）、转写 1.5s（RTF 0.18）、文本正确。
     结论：**`REQUIRED_VRAM_MB = 6144` 是正确的**（别被「8 秒样例只要 4GB」的直觉带偏）；
     冒烟护栏 6200 只是刚好够，**跑 R2T2 GPU 前必须关掉占卡大户**，否则就是坑 78 的溢出假死。
     长音频（240s 外层分段）峰值仍未测 —— 要动门槛先补那组画像。

114. **`.tmp` 冒烟脚本自己 spawn worker 时，必须给子进程 `PYTHONIOENCODING=utf-8`（阶段 49 踩到）**
     生产客户端 `netease/app/r2t2.py` 的 Popen 带了 `PYTHONIOENCODING=utf-8` + `PYTHONUNBUFFERED=1`，
     而 `.tmp/smoke_r2t2_transcribe.py` 只写了 `encoding="utf-8"` —— Windows 下子进程按 locale(GBK)
     写 stdout，父进程按 utf-8 读，**worker 第一条中文日志（「加载 R2T2 模型…」）就 `UnicodeDecodeError`**，
     表现为「load 还没开始就崩」。同理，脚本内的显存护栏（6200 MB）在桌面 free 6188~6215 抖动时
     会跟启动耗时输掉竞速 —— **护栏要在同一个进程里「等窗口」再 spawn**，别在外部脚本里先采样再起 python。
     推论：**所有「复制生产 spawn 参数」的测试脚本，环境变量也要一起复制**。

115. **测试夹具会随「数据目录重组 / 能力表扩容」漂移，锁要按内容找而不是按路径找（阶段 49）**
     本轮离线回归里 3 处红项全是资产漂移、不是代码回归：
     ① `verify_open_gateway.mts` 硬编码「13 项能力」，阶段 48 加了 `cosyvoice3-tts` → 应变 14（tts 6→7）；
     ② `verify_sovits_pair.py` 写死 `models/gpt-sovits/SoVITS_weights_v2ProPlus/…`，而权重已按角色重组到
     `models/gpt-sovits/<角色>/` → 改成 `rglob` 按文件名找；
     ③ `cd app && npx eslint src` 的 13 个错全在**本轮没碰过的文件**（既有 lint 债，另票处理）。
     **判据**：锁跑红先问「是我改坏的，还是数据/规模变了」，别急着改产品代码。

116. **netease 的 fp16 峰值在这台桌面上几乎没有余量（阶段 49 实测，坑 78 的补充）**
     `warmup`（加载 + `warmup_real`）期间采样最低 free **79 MB**（桌面 used 1.7GB 时模型侧峰值约 6.3GB）。
     5120 的门槛允许进入，但真正跑起来余量只剩几十 MB —— 再开浏览器/IDE 这类占卡程序就会溢出共享内存
     变成「GPU 100% 但 20 分钟不出结果」（坑 78）。**预热/合成前先关占卡程序**，不要把这个余量当常态。

> 本次文档更新时间：10.28 [BY Qoder]（阶段 45：GPT-SoVITS 本地合成迁到批量页 + `.pth` 单权重；通用合成固定 MiMo；设置页只留 MiMo Key；修批量页显存预估重复扣账与「关闭 GPT-SoVITS 服务」自关建议；真实 1 条 `.pth` 批量合成成功；坑 101/102）

> 本次文档更新时间：10.23 [BY ZCode]（阶段 42：ASR 显存准入参数化——坑 86；docs/ASR.md 与 HANDOFF 命令表/建议行同步）

> 本次文档更新时间：10.21~10.23 [BY ZCode]（阶段 40：6GB 极限显存校准 + warmup_real + serviceCatalog，坑 79~81；阶段 41：R2T2 离线转写接入——worker transformers 分支 + r2t2-venv 独立解释器 + 权重 4.1GB + 三个真 bug（warmup 挂死坑 82 / 下载残件坑 83 / shlex 反斜杠坑 84），回归 25/25，真机转写待显存窗口）

> 本次文档更新时间：10.23 [BY ZCode]（阶段 40/41 索引同步：技术栈行、核心接口 R2T2 分层、命令表加 R2T2 体检/权重/冒烟三行、当前状态补两条阶段条目、下一步表划掉 R2T2 行、建议清单扩坑 82~85。**硬件环境新事实**：占卡大户 = 用户自跑的 `llama-server.exe`（Qwen2.5-7B `-ngl 99`，端口 8081，约 5GB），10.23 用户拍板保持现状——「6GB 常跑极限」以其不常驻为前提，已写入 PROGRESS 硬件窗口状态）

> 本次文档更新时间：10.24 [BY ZCode]（阶段 42 索引：ASR 准入参数化见坑 86；阶段 43：对外能力网关 `/api/open/*` + `/api/capabilities` 交付——核心接口段、命令表、当前状态三条已记；新文档 docs/OPEN-API.md；AGENTS.md 外部共享约束扩四类；AGENT_CHANGELOG 补阶段 40~43 留痕）

> 本次文档更新时间：10.24 21:32 [BY Qoder]（阶段 44：DDSP-SVC 训练入口（P5）——新增 `trainer/app/svc/training.py` + 两个子进程薄包装 + `/v1/svc/train/plan|train` + `SVC_TRAIN` runner；前端歌声转换页训练卡与 RVC/DDSP 共用训练结果卡；修复 `SvcError`/`VcError` 裸 500 与训练失败被标 succeeded；新增坑 89~95；CPU 回归 10/10 + 8/8 + 8/8 + 3/3，GPU 训练与浏览器走查待窗口）

> 本次文档更新时间：10.24 22:14 [BY Qoder]（阶段 44 GPU 画像回填：12 条 3.2s 合成素材 / batch 8 / fp16 / workers 1，整链峰值增量 1417MB、GPU 训练 + 产物加载/转换闭环；静态 6144 门槛误挡 6GB 卡 → `required_vram_mb(batch, duration, workers)` 参数化为 2048MB，新增坑 96；回归升 13/13 + 9/9 + GPU job 6/6；`smoke_svc_train_gpu.py` / `verify_svc_train_gpu_job.py` 入命令表；浏览器走查与真实素材耳朵验收仍待做）

> 本次文档更新时间：10.25 00:31 [BY Qoder]（阶段 44补2：ASR SenseVoice 路由与权重就绪修复——显式 model 的 backend/语种为权威（不再 backend/model 错配）、funasr 的 ja/en/ko/yue 由 SenseVoice 承接、不匹配语种 400；新增 `/v1/asr/readiness`/`resident_model_status`、acquire 前 503 `WEIGHTS_MISSING`；`/api/capabilities` ASR `available=可达 && weights_ready===true`，SenseVoice 1536/无 size/无 VAD；坑 97~99；回归 14/14 + 25/25 + 29/29；**真实 SenseVoice 权重仍缺，未做加载/CER**）

> 本次文档更新时间：10.25 11:41 [BY Qoder]（阶段 44补2续：SenseVoice 落地——权重 897MB + 独立 `trainer/sensevoice-venv` 6.1GB + 常驻 worker；整合包 FunASR 1.0.27 不支持 SenseVoiceSmall（坑 100）；GPU 实测常驻 +1050 / 峰值 +1099MB、热态 zh/en 0.27~0.29s，真实 ja/zh/en 正确；HTTP load→transcribe→unload 全 200；`runtime_ready` 进入 capabilities，缺运行时 503 `SENSEVOICE_RUNTIME_MISSING`；回归 12/12+2 SKIP + 25/25 + 30/30；llama-server 按用户选择未自动重启）

117. **CosyVoice3 真机才暴露的两件事：导入期缺依赖、`<|endofprompt|>` 硬断言（阶段 49补2）**
     ① **requirements 里「看着只在训练用」的那几个包不能删**：推理 import 链是
     `cosyvoice.cli.cosyvoice → cosyvoice.flow.flow_matching → matcha.utils`，而
     `matcha/utils/__init__.py` 是**全量 re-export** —— 少 `lightning` / `rich` / `gdown` /
     `matplotlib` / `wget` 任何一个都会在 `engine.load()` 抛
     `ENGINE_LOAD_FAILED: ModuleNotFoundError`；另外 `dataset.processor` 需要 `pyarrow`。
     这些包都不依赖 torch 版本，`uv pip install --no-deps` 装**不会动 torch 2.3.1+cu121**（已核对）。
     ② **CosyVoice3 的 LLM 有 `<|endofprompt|>` 硬断言**（token 151646，`cosyvoice/llm/llm.py:479`）：
     `llm.inference()` 在 `prompt_text + text` 里找不到它就 `AssertionError`。上游 example 的做法是
     **在 prompt_text（zero_shot）或 text（cross_lingual）前面加 `You are a helpful assistant.<|endofprompt|>`**。
     本项目原先只在 instruct2 的 instruct 文本里补标记 → 零样本/跨语种 100% 失败、只有 instruct2 正常，
     极易误判成「模型只支持 instruct」。`cosyvoice/app/synth.py::_with_system_prompt()` 现在两条链路都补（幂等）。
     ③ **`--check` 现在带「导入冒烟」**：子进程把上游 `cosyvoice.**` 49 个模块全 import 一遍
     （`deepspeed`/`vllm` 这类 Linux-only 失败按警告处理），缺依赖在体检阶段就暴露，不再等 warmup 才炸；
     嫌慢用 `python cosyvoice/server.py --check --skip-import`。
     ④ **性能结论要带条件**：同一台机器两次测量差 2.5~3 倍 —— 干净环境（桌面占 1.4GB）**RTF 1.6~2.3**、
     模型加载 42s；桌面占 2.5GB + 首次加载时 **4.5~6.2**、加载 148s。**结构性事实**只有一条：
     LLM 逐 token 自回归占端到端 70~90%（多次测量一致，4s 音频 ≈ 100 个 token × 每次一遍 0.5B 前向）。
     至于「为什么这么慢」：曾归因为 Windows 逐 kernel 提交开销（~150µs），但**次日复测同形状 matmul 只要 39µs**，
     该归因不成立为定论；目前的解释是「逐 token 解码 + fp32 权重(autocast) + 无 flash-attn + GPU 低频/被桌面抢占」，
     其中**哪些是主因还没做受控 A/B**。⑤「放到 Linux/WSL2 能到 0.6~2.0」是**未验证的假设**，别写进结论。

> 本次文档更新时间：11.09 [BY Qoder]（阶段 49：遗留项真机验证窗口 —— R2T2 GPU bf16（load 60s / 8.4s 输入 RTF 0.18 / 峰值增量 ≈4162MB）、netease `warmup_real` 生效实证（首条真实合成 9.64s，修前 378s）、IndexTTS 5500 门槛 + `/v1/synth/segments` 两段情感拼接（逐段和+gap 与总时长差 0.5ms）、gsv5 v5turbo GPU（稳态 RTF 0.246 / 48kHz）；中文轻语 8 段 CER 基准归档 `docs/ASR.md` §8.5；回归资产修正（能力数 13→14 / sovits 夹具 rglob / R2T2 冒烟编码与等窗口）；新增坑 112~116。零生产代码改动）
