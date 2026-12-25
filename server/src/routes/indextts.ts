/**
 * IndexTTS 本地服务（indextts/，:9883）反向代理（`/api/indextts/*`）。
 * 挂载点必须在 `express.json()` **之前**（multipart 音频上传）。
 */

import { config } from '../config/index.js';
import { createSatelliteProxy } from '../lib/proxyForward.js';
import { indexttsSupervisor } from '../services/runtime.js';

const proxy = createSatelliteProxy({
  code: 'INDEXTTS_UNAVAILABLE',
  serviceName: 'IndexTTS 本地服务',
  label: 'IndexTTS ',
  hint: 'IndexTTS 是按需启动的模块。运行 npm run dev:indextts 启动它（环境搭建见 docs/INDEX-TTS-INTEGRATION.md）。',
  getBaseUrl: () => config.indextts.baseUrl,
  getTimeoutMs: () => config.indextts.proxyTimeoutMs,
  isEnabled: () => indexttsSupervisor.isEnabled(),
});

export const indexttsProxyRouter = proxy.router;

/** 供 `/api/health` 汇总展示；带 5 秒缓存，避免 health 轮询打爆探测 */
export const indexttsSummary = proxy.summary;
