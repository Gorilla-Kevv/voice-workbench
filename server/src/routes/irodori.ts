/**
 * Irodori-TTS 本地服务（irodori/，:9884）反向代理（`/api/irodori/*`）。
 * 挂载点必须在 `express.json()` **之前**（坑 20）。
 */

import { config } from '../config/index.js';
import { createSatelliteProxy } from '../lib/proxyForward.js';
import { irodoriSupervisor } from '../services/runtime.js';

const proxy = createSatelliteProxy({
  code: 'IRODORI_UNAVAILABLE',
  serviceName: 'Irodori-TTS 本地服务',
  label: 'Irodori ',
  hint: 'Irodori 是按需启动的日语模块。在设置页打开开关，或运行 npm run dev:irodori（环境搭建见 docs/IRODORI-INTEGRATION-PLAN.md 与 irodori/README.md）。',
  getBaseUrl: () => config.irodori.baseUrl,
  // 刻意宽于服务端的 IRODORI_TIMEOUT（180s）：长尾命中时让服务端 504 先到前端
  getTimeoutMs: () => config.irodori.proxyTimeoutMs,
  isEnabled: () => irodoriSupervisor.isEnabled(),
});

export const irodoriProxyRouter = proxy.router;

/** 供 `/api/health` 汇总展示；带 5 秒缓存，避免 health 轮询打爆探测 */
export const irodoriSummary = proxy.summary;
