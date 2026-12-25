/** Phase 3 offline verification suite (Gateway P2 fixes). */

import http from 'node:http';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const req = createRequire(new URL('../server/package.json', import.meta.url));
const express = req('express');

import { postJson } from '../server/src/lib/http.ts';
import { createSatelliteProxy } from '../server/src/lib/proxyForward.ts';
import { apiRouter } from '../server/src/routes/index.ts';

let passed = 0;
function ok(name: string, detail?: string): void {
  console.log(`PASS ${name}${detail ? ` (${detail})` : ''}`);
  passed += 1;
}

// 1. postJson times out even when response headers arrive immediately and body stalls
{
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.flushHeaders();
    // Intentionally never end body
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const started = Date.now();
  try {
    await postJson({
      url: `http://127.0.0.1:${addr.port}/stall`,
      timeoutMs: 250,
      retries: 0,
      label: 'stall-test',
    });
    assert.fail('Expected postJson to time out on stalled body');
  } catch (err: unknown) {
    const elapsed = Date.now() - started;
    const code = (err as { code?: string }).code;
    assert.equal(code, 'UPSTREAM_TIMEOUT', `Expected UPSTREAM_TIMEOUT, got ${String(code)}`);
    assert.ok(elapsed < 1500, `Timeout took too long: ${elapsed}ms`);
    ok('P2-postJson-body-timeout', `${elapsed}ms, code=${code}`);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

// 2. createSatelliteProxy: malformed URL never throws & returns reachable=false
{
  const bad = createSatelliteProxy({
    code: 'TEST_BAD_URL',
    serviceName: '测试服务',
    label: '测试',
    hint: 'hint',
    getBaseUrl: () => 'not-a-valid-url',
    getTimeoutMs: () => 0,
    isEnabled: () => false,
  });
  const sum = await bad.summary();
  assert.equal(sum.reachable, false);
  assert.equal(sum.optional, true);
  assert.equal(sum.enabled, false);
  ok('P2-proxy-invalid-url-safe', JSON.stringify(sum));
}

// 3. createSatelliteProxy: unavailable upstream returns structured 503 with exact error code
{
  const dead = createSatelliteProxy({
    code: 'TEST_DEAD_UNAVAILABLE',
    serviceName: '测试死服务',
    label: '测试死',
    hint: '启动命令',
    getBaseUrl: () => 'http://127.0.0.1:1',
    getTimeoutMs: () => 500,
    isEnabled: () => true,
  });
  const app = express();
  app.use('/test', dead.router);
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = srv.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${addr.port}/test/health`);
    const body = (await res.json()) as { ok: boolean; error: { code: string; hint: string } };
    assert.equal(res.status, 503);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'TEST_DEAD_UNAVAILABLE');
    assert.equal(body.error.hint, '启动命令');
    ok('P2-proxy-503-contract', `status=${res.status}, code=${body.error.code}`);
  } finally {
    srv.closeAllConnections?.();
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

// 4. GET /api/health probes all 5 satellite runtimes in parallel (well under 5 * 800ms)
{
  const app = express();
  app.use('/api', apiRouter);
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = srv.address() as { port: number };
  const started = Date.now();
  try {
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/health`);
    const elapsed = Date.now() - started;
    const json = (await res.json()) as { ok: boolean; data: Record<string, unknown> };
    assert.equal(res.status, 200);
    assert.equal(json.ok, true);
    for (const key of ['sovits', 'netease', 'indextts', 'irodori', 'gsv5', 'cosyvoice']) {
      assert.ok(key in json.data, `Missing ${key} in /api/health`);
    }
    assert.ok(elapsed < 2000, `Expected parallel health < 2000ms, got ${elapsed}ms`);
    ok('P2-health-parallel', `${elapsed}ms`);
  } finally {
    srv.closeAllConnections?.();
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

console.log(`\nALL ${passed} PHASE 3 GATEWAY CHECKS PASSED`);
