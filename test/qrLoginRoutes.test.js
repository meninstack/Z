// test/qrLoginRoutes.test.js - Chay server that trong thu muc tam, chi goi nhanh khong cham toi Zalo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 38472;
const BASE = `http://127.0.0.1:${PORT}`;
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'z-qr-routes-'));
const serverFile = fileURLToPath(new URL('../src/server.js', import.meta.url));
let child;

before(async () => {
    child = spawn(process.execPath, [serverFile], {
        cwd, stdio: 'ignore',
        env: { ...process.env, PORT: String(PORT), DATA_PATH: './data', ADMIN_DEFAULT_PASSWORD: 'pw' },
    });
    for (let i = 0; i < 100; i++) {
        try {
            if ((await fetch(`${BASE}/health`)).ok) return;
        } catch { /* server chua len */ }
        await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error('server khong len');
});

after(async () => {
    const closed = new Promise((r) => child.once('close', r));
    child.kill('SIGKILL');
    await closed;
    fs.rmSync(cwd, { recursive: true, force: true });
});

const post = (p, body, headers = {}) => fetch(BASE + p, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});

test('chua dang nhap thi khong tao va khong doc duoc phien QR', async () => {
    assert.equal((await post('/api/qr-logins', { phone: '0912345678' })).status, 302);
    assert.equal((await fetch(`${BASE}/api/qr-logins/x`, { redirect: 'manual' })).status, 302);
});

test('so sai tra 400 invalid_phone, id la tra 404 qr_login_not_found', async () => {
    const login = await post('/api/login', { username: 'admin', password: 'pw' });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const bad = await post('/api/qr-logins', { phone: 'abc' }, { cookie });
    assert.deepEqual([bad.status, (await bad.json()).code], [400, 'invalid_phone']);
    const missing = await fetch(`${BASE}/api/qr-logins/khong-co`, { headers: { cookie } });
    assert.deepEqual([missing.status, (await missing.json()).code], [404, 'qr_login_not_found']);
});