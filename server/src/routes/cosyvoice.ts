/**
 * CosyVoice3 本地服务（cosyvoice/，:9886）反向代理（`/api/cosyvoice/*`）。
 * 挂载点必须在 `express.json()` **之前**（坑 20）。
 */

import { config } from '../config/index.js';
import { createSatelliteProxy } from '../lib/proxyForward.js';
import { cosyvoiceSupervisor } from '../services/runtime.js';

const proxy = createSatelliteProxy({
  code: 'COSYVOICE_UNAVAILABLE',
  serviceName: 'CosyVoice3 本地服务',
  label: 'CosyVoice ',
  hint: 'CosyVoice3 是按需启动的方言/多语种模块。在设置页打开开关，或运行 npm run dev:cosyvoice（环境搭建见 cosyvoice/README.md）。',
  getBaseUrl: () => config.cosyvoice.baseUrl,
  getTimeoutMs: () => config.cosyvoice.proxyTimeoutMs,
  isEnabled: () => cosyvoiceSupervisor.isEnabled(),
});

export const cosyvoiceProxyRouter = proxy.router;

/** 供 `/api/health` 汇总展示；带 5 秒缓存，避免 health 轮询打爆探测 */
export const cosyvoiceSummary = proxy.summary;
