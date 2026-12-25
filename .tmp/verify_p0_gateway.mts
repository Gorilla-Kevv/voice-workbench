/**
 * 阶段一 P0 止血专项离线验证（网关侧：P0-1 / P0-2 / P0-3 / P0-4）
 * 运行：npx --prefix server tsx .tmp/verify_p0_gateway.mts
 * 全程使用独立临时 VOICES_LIB_DIR，不触碰真实 voicelib/ 与 GPU 服务。
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const requireFromServer = createRequire(new URL('../server/package.json', import.meta.url));
const express = requireFromServer('express') as typeof import('express');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-p0-gw-'));
const TEMP_VOICELIB = path.join(TMP_ROOT, 'voicelib');
fs.mkdirSync(TEMP_VOICELIB, { recursive: true });
process.env.VOICES_LIB_DIR = TEMP_VOICELIB;
process.env.MIMO_API_KEY = 'sk-server-secret-test';
process.env.CORS_ORIGIN = '';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

function listen(app: express.Express | http.Server): Promise<{ server: http.Server; port: number; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = app instanceof http.Server ? app : app.listen(0, '127.0.0.1');
    const onListen = () => {
      const addr = server.address() as { port: number };
      resolve({
        server,
        port: addr.port,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    };
    if (server.listening) onListen();
    else server.once('listening', onListen);
  });
}

async function main() {
  try {
    // 动态 import，确保 process.env 在模块顶层常量求值前生效
    const voiceLib = await import('../server/src/services/voiceLibrary.js');
    const mimo = await import('../server/src/services/mimo.js');
    const { forwardHttpRequest } = await import('../server/src/lib/proxyForward.js');
    const { errorHandler } = await import('../server/src/middleware/errorHandler.js');
    const { config } = await import('../server/src/config/index.js');

    // ---------------- P0-1: CORS 默认配置 + 外部音色保护 ----------------
    await test('P0-1a config.corsOrigin 默认为空串（非 *）', () => {
      assert.equal(config.corsOrigin, '');
    });

    await test('P0-1b createVoiceFromPath 拒绝非音频后缀 (.env) 与相对路径', () => {
      const fakeEnv = path.join(TMP_ROOT, '.env');
      fs.writeFileSync(fakeEnv, 'SECRET=123', 'utf-8');
      assert.throws(
        () => voiceLib.createVoiceFromPath({ name: 'bad-ext', audio_path: fakeEnv }),
        (e: any) => e?.code === 'VOICE_FORMAT_UNSUPPORTED',
      );
      assert.throws(
        () => voiceLib.createVoiceFromPath({ name: 'bad-rel', audio_path: 'relative/audio.wav' }),
        (e: any) => e?.code === 'VOICE_PATH_INVALID',
      );
    });

    await test('P0-1c replaceVoiceAudio 替换外部音色时绝不删除用户原文件', () => {
      const externalWav = path.join(TMP_ROOT, 'user_original.wav');
      fs.writeFileSync(externalWav, Buffer.from('RIFF-EXTERNAL'));
      const v = voiceLib.createVoiceFromPath({
        name: 'ext-voice',
        audio_path: externalWav,
        prompt_text: '你好',
        prompt_lang: 'zh',
      });
      assert.equal(v.origin, 'external');

      const updated = voiceLib.replaceVoiceAudio(v.id, Buffer.from('RIFF-NEW-MANAGED'), 'new.wav', {});
      assert.equal(updated.origin, 'managed');
      assert.equal(fs.existsSync(externalWav), true, '外部原文件被误删！');

      // 再替换一次托管文件（换扩展名），旧托管文件应被清理
      const managedOld = updated.audio_path;
      const updated2 = voiceLib.replaceVoiceAudio(v.id, Buffer.from('ID3-MP3'), 'new.mp3', {});
      assert.equal(fs.existsSync(managedOld), false, '旧托管文件未清理');
      assert.equal(fs.existsSync(updated2.audio_path), true);
      assert.equal(fs.existsSync(externalWav), true);
    });

    await test('P0-1d updateVoice 拒绝非音频路径，切到外部路径时 origin 重置为 external', () => {
      const created = voiceLib.createVoice({
        name: 'managed-voice',
        content: Buffer.from('RIFF-M1'),
        filename: 'm1.wav',
      });
      const fakeSecret = path.join(TMP_ROOT, 'secret.json');
      fs.writeFileSync(fakeSecret, '{}');
      assert.throws(
        () => voiceLib.updateVoice(created.id, { audio_path: fakeSecret }),
        (e: any) => e?.code === 'VOICE_FORMAT_UNSUPPORTED',
      );
      const extWav2 = path.join(TMP_ROOT, 'ext2.wav');
      fs.writeFileSync(extWav2, Buffer.from('RIFF-E2'));
      const switched = voiceLib.updateVoice(created.id, { audio_path: extWav2 });
      assert.equal(switched.origin, 'external');
      voiceLib.deleteVoice(switched.id);
      assert.equal(fs.existsSync(extWav2), true, '删除已转为 external 的音色时误删了外部文件！');
    });

    // ---------------- P0-2: MIMO_API_KEY 外泄与 SSRF ----------------
    await test('P0-2a 使用服务端 Key 时禁止自定义 baseUrl', () => {
      assert.throws(
        () => mimo.resolveBaseUrl('https://evil.example.com/v1', { usingServerKey: true }),
        (e: any) => e?.code === 'CUSTOM_BASE_URL_FORBIDDEN' && e?.status === 400,
      );
      // 传官方默认地址仍允许
      assert.equal(mimo.resolveBaseUrl(config.mimoBaseUrl, { usingServerKey: true }), config.mimoBaseUrl);
    });

    await test('P0-2b BYOK 自定义 baseUrl 拦截非 HTTPS 与内网/回环 SSRF', () => {
      const badUrls = [
        'http://api.example.com/v1',
        'https://127.0.0.1:9999/v1',
        'https://localhost/v1',
        'https://169.254.169.254/latest/meta-data',
        'https://10.0.0.1/v1',
        'https://192.168.1.1/v1',
        'https://172.16.0.5/v1',
        'https://[::1]/v1',
        'not-a-url',
      ];
      for (const bad of badUrls) {
        assert.throws(
          () => mimo.resolveBaseUrl(bad, { usingServerKey: false }),
          (e: any) => e?.code === 'INVALID_BASE_URL' && e?.status === 400,
          `应拦截非法/SSRF 地址: ${bad}`,
        );
      }
      assert.equal(
        mimo.resolveBaseUrl('https://open.example-llm.com/v1/', { usingServerKey: false }),
        'https://open.example-llm.com/v1',
      );
    });

    // ---------------- P0-3: 反代断流防崩溃 / 响应头无 host / 超时中止 / headersSent 守卫 ----------------
    await test('P0-3a 上游响应头发送后 socket.destroy() 不崩溃进程且响应头无 host', async () => {
      const upstream = http.createServer((req, res) => {
        if (req.url === '/drop') {
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', Host: 'upstream.evil' });
          res.write('partial-bytes');
          setTimeout(() => req.socket.destroy(), 20);
          return;
        }
        if (req.url === '/hang') {
          // 故意不返回
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', Host: '127.0.0.1:9999' });
        res.end(JSON.stringify({ ok: true }));
      });
      upstream.listen(0, '127.0.0.1');
      const up = await listen(upstream);

      const proxyApp = express();
      proxyApp.use('/proxy', (req, res) => {
        forwardHttpRequest(req, res, {
          baseUrl: `http://127.0.0.1:${up.port}`,
          label: '测试上游',
          timeoutMs: 150,
          onUnavailable: (r, detail) => r.status(503).json({ ok: false, error: { code: 'TEST_UNAVAIL', message: detail } }),
        });
      });
      const px = await listen(proxyApp);

      try {
        // 正常响应不应回传上游 Host 头
        const okRes = await new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
          http.get(`http://127.0.0.1:${px.port}/proxy/ok`, (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
          }).on('error', reject);
        });
        assert.equal(okRes.status, 200);
        assert.equal(okRes.headers['host'], undefined, '响应头不应包含上游 host！');

        // 断流：进程不能崩溃
        await new Promise<void>((resolve) => {
          const req = http.get(`http://127.0.0.1:${px.port}/proxy/drop`, (res) => {
            res.resume();
            res.on('end', () => resolve());
            res.on('error', () => resolve());
            res.on('close', () => resolve());
          });
          req.on('error', () => resolve());
        });

        // 超时：应返回 503 且在 1s 内完成
        const t0 = Date.now();
        const hangRes = await new Promise<{ status: number; body: string }>((resolve, reject) => {
          http.get(`http://127.0.0.1:${px.port}/proxy/hang`, (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
          }).on('error', reject);
        });
        const elapsed = Date.now() - t0;
        assert.equal(hangRes.status, 503);
        assert.ok(elapsed < 1000, `超时未及时触发: ${elapsed}ms`);
        assert.ok(hangRes.body.includes('超时'), `错误信息应包含超时: ${hangRes.body}`);
      } finally {
        await px.close();
        await up.close();
      }
    });

    await test('P0-3b errorHandler 在 headersSent=true 时不抛 ERR_HTTP_HEADERS_SENT', () => {
      let destroyed = false;
      const fakeRes: any = {
        headersSent: true,
        destroyed: false,
        status() {
          throw new Error('不应再调用 res.status()');
        },
        destroy() {
          destroyed = true;
          this.destroyed = true;
        },
      };
      errorHandler(new Error('late error'), { path: '/x' } as any, fakeRes, (() => {}) as any);
      assert.equal(destroyed, true);
    });

    // ---------------- P0-4: voices.json 损坏拒写与原子锁 ----------------
    await test('P0-4 voices.json 损坏时 strict 读抛错拒写，不清空原文件', () => {
      const indexPath = path.join(TEMP_VOICELIB, 'voices.json');
      const corrupt = '[{"id": "truncated';
      fs.writeFileSync(indexPath, corrupt, 'utf-8');
      assert.throws(
        () => voiceLib.createVoice({ name: 'should-abort', content: Buffer.from('RIFF'), filename: 'a.wav' }),
        (e: any) => e?.code === 'VOICELIB_INDEX_CORRUPT',
      );
      assert.equal(fs.readFileSync(indexPath, 'utf-8'), corrupt, '损坏索引被覆盖清空了！');
      assert.equal(fs.existsSync(path.join(TEMP_VOICELIB, 'voices.json.lock')), false, '锁文件未释放！');
    });

    console.log(`\nALL ${passed} P0 GATEWAY CHECKS PASSED`);
  } finally {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error('FAILED:', error);
  process.exit(1);
});
