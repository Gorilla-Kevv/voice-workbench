/**
 * 网易模块本地服务（netease/，:9882）反向代理（`/api/netease/*`）。
 * 挂载点必须在 `express.json()` **之前**（NDJSON 流式转写与 multipart 音频上传）。
 */

import { config } from '../config/index.js';
import { createSatelliteProxy } from '../lib/proxyForward.js';
import { neteaseSupervisor } from '../services/runtime.js';

const proxy = createSatelliteProxy({
  code: 'NETEASE_UNAVAILABLE',
  serviceName: '网易模块本地服务',
  label: '网易模块',
  hint: '网易模块是可选模块，默认不随主程序启动。运行 npm run dev:netease 启动它（首次使用先看 netease/README.md）。',
  getBaseUrl: () => config.netease.baseUrl,
  getTimeoutMs: () => config.netease.proxyTimeoutMs,
  isEnabled: () => neteaseSupervisor.isEnabled(),
});

export const neteaseProxyRouter = proxy.router;

/** 供 `/api/health` 汇总展示；带 5 秒缓存，避免 health 轮询打爆探测 */
export const neteaseSummary = proxy.summary;
