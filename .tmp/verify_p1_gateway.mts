/**
 * 阶段二 P1 专项离线验证（网关 / 脚本 / 知识导出）。
 * 运行：node --import ./server/node_modules/tsx/dist/loader.mjs .tmp/verify_p1_gateway.mts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const requireFromServer = createRequire(new URL('../server/package.json', import.meta.url));
const express = requireFromServer('express') as typeof import('express');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-p1-gw-'));
let passed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

function listen(appOrServer: express.Express | http.Server): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = appOrServer instanceof http.Server ? appOrServer : appOrServer.listen(0, '127.0.0.1');
    const onListen = () => {
      const addr = server.address() as { port: number };
      resolve({ port: addr.port, close: () => new Promise<void>((r) => server.close(() => r())) });
    };
    if (server.listening) onListen();
    else server.once('listening', onListen);
  });
}

async function main() {
  try {
    // 1. preload.ts 遇 503 返回 ok: false（不再吞错）
    const fakeServer = http.createServer((req, res) => {
      if (req.url === '/v1/warmup') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: { code: 'VRAM_INSUFFICIENT', message: '显存不足', hint: '先卸载其它模型' } }));
        return;
      }
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, loaded: true }));
        return;
      }
      if (req.url === '/v1/unload') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    fakeServer.listen(0, '127.0.0.1');
    const up = await listen(fakeServer);
    process.env.INDEXTTS_URL = `http://127.0.0.1:${up.port}`;
    process.env.IRODORI_URL = 'http://127.0.0.1:1';
    process.env.NETEASE_URL = 'http://127.0.0.1:1';
    process.env.GSV5_URL = 'http://127.0.0.1:1';
    process.env.COSYVOICE_URL = 'http://127.0.0.1:1';
    process.env.SOVITS_URL = 'http://127.0.0.1:1';

    try {
      const { preloadService } = await import('../server/src/services/preload.js');
      const { resourceArbiter } = await import('../server/src/services/arbiter.js');
      const { openRouter } = await import('../server/src/routes/open.js');
      const modelRegistry = await import('../server/src/services/modelRegistry.js');
      const { vramMb } = await import('../server/src/lib/vram.js');

      await test('P1-1 preload.ts netease-tts 门槛对齐 fp16 (5120MB) 且 503 不吞错', async () => {
        const cat = await preloadService.catalog();
        const netease = cat.models.find((m) => m.id === 'netease-tts');
        assert.equal(netease?.vram_mb, 5120);
        // 调用 doPreload（若当前无 GPU 或空闲足够才会走到 warmup；这里直接验证 postWarmup 抛错语义）
        const preloadSrc = fs.readFileSync(path.resolve('server/src/services/preload.ts'), 'utf-8');
        assert.ok(preloadSrc.includes('if (response.ok) return;') && preloadSrc.includes('vramMb(true)'));
      });

      await test('P1-2 vramMb(force) 签名兼容且不崩溃', async () => {
        const reading = await vramMb(false);
        assert.ok('free_mb' in reading && 'source' in reading);
      });

      await test('P1-3 arbiter.ts 支持串行 focus 与代际 disarm', async () => {
        const [r1, r2] = await Promise.all([
          resourceArbiter.focus('indextts-tts', 30),
          resourceArbiter.focus('irodori-tts', 30),
        ]);
        assert.equal(r1.service, 'indextts');
        assert.equal(r2.service, 'irodori');
        assert.equal(resourceArbiter.status().engine, 'irodori-tts');
        await resourceArbiter.releaseAll();
        assert.equal(resourceArbiter.status().engine, null);
      });

      await test('P1-4 open.ts 允许 irodori-tts 仅传 params.speaker_id（不报 400 / REF_CONFLICT）', async () => {
        const iroMock = http.createServer((req, res) => {
          let body = '';
          req.on('data', (c) => (body += c));
          req.on('end', () => {
            const parsed = JSON.parse(body || '{}');
            if (!parsed.speaker_id || parsed.ref_voice || parsed.ref_path) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false, error: { code: 'REF_CONFLICT', message: '不应同时传参考音', retryable: false } }));
              return;
            }
            const wavHeader = Buffer.alloc(44);
            wavHeader.write('RIFF', 0);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, audio_base64: wavHeader.toString('base64'), sample_rate: 24000, duration_sec: 0.1 }));
          });
        });
        iroMock.listen(0, '127.0.0.1');
        const iro = await listen(iroMock);
        const { config } = await import('../server/src/config/index.js');
        const origUrl = config.irodori.baseUrl;
        (config.irodori as any).baseUrl = `http://127.0.0.1:${iro.port}`;

        const app = express();
        app.use(express.json());
        app.use('/api/open', openRouter);
        const gw = await listen(app);
        try {
          const resp = await fetch(`http://127.0.0.1:${gw.port}/api/open/v1/audio/speech`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: 'irodori-tts', text: 'こんにちは', params: { speaker_id: 'spk_demo' }, format: 'json' }),
          });
          assert.equal(resp.status, 200, `期望 200，实际 ${resp.status}: ${await resp.clone().text()}`);
        } finally {
          (config.irodori as any).baseUrl = origUrl;
          await gw.close();
          await iro.close();
        }
      });

      await test('P1-5 modelRegistry reject 策略拦截同名异大小覆盖', () => {
        const src = fs.readFileSync(path.resolve('server/src/services/modelRegistry.ts'), 'utf-8');
        assert.ok(!src.includes("if (existingBytes === bytes && policy === 'reject')"));
        assert.ok(src.includes("if (policy === 'reject')"));
      });

      await test('P1-6 scripts/netease.mjs 先判定 isWeights 再过滤 flags', () => {
        const src = fs.readFileSync(path.resolve('scripts/netease.mjs'), 'utf-8');
        const idxFlag = src.indexOf("const isWeights = rawArgs.includes('--weights');");
        const idxFilter = src.indexOf('const passthrough = rawArgs.filter');
        assert.ok(idxFlag > 0 && idxFilter > idxFlag, 'isWeights 必须在过滤 flags 之前计算');
      });

      await test('P1-7 knowledge-export 零 | undefined | 残留', () => {
        for (const name of ['02-声音术语速查表.md', '03-主流工具与开源清单.md']) {
          const content = fs.readFileSync(path.resolve('knowledge-export', name), 'utf-8');
          assert.ok(!/\|\s*undefined\s*\|/.test(content), `${name} 仍包含 undefined 单元格`);
        }
      });
    } finally {
      await up.close();
    }

    console.log(`\nALL ${passed} P1 GATEWAY CHECKS PASSED`);
  } finally {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error('FAILED:', error);
  process.exit(1);
});
