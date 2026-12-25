/**
 * GPT-SoVITS v5 本地服务（gsv5/，:9885）反向代理（`/api/gsv5/*`）。
 * 挂载点必须在 `express.json()` **之前**（坑 20）。
 */

import { config } from '../config/index.js';
import { createSatelliteProxy } from '../lib/proxyForward.js';
import { gsv5Supervisor } from '../services/runtime.js';

const proxy = createSatelliteProxy({
  code: 'GSV5_UNAVAILABLE',
  serviceName: 'GPT-SoVITS v5 本地服务',
  label: 'GSV5 ',
  hint: 'GPT-SoVITS v5 是新一代推理底模服务。在设置页打开开关，或运行 npm run dev:gsv5。',
  getBaseUrl: () => config.gsv5.baseUrl,
  getTimeoutMs: () => config.gsv5.proxyTimeoutMs,
  isEnabled: () => gsv5Supervisor.isEnabled(),
});

export const gsv5ProxyRouter = proxy.router;

/** 供 `/api/health` 汇总展示；带 5 秒缓存，避免 health 轮询打爆探测 */
export const gsv5Summary = proxy.summary;
