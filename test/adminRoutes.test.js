// test/adminRoutes.test.js
// Chay server that trong thu muc tam: khong dung data/ cua repo, khong goi Zalo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 38471;
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'mat-khau-bi-mat';
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'z-admin-routes-'));
const usersFile = path.join(cwd, 'data', 'cookies', 'users.json');
const serverFile = fileURLToPath(new URL('../src/server.js', import.meta.url));

let child;
let output = '';

const login = (password) => fetch(`${BASE}/api/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password }),
});

before(async () => {
  child = spawn(process.execPath, [serverFile], {
    cwd,
    env: { ...process.env, PORT: String(PORT), DATA_PATH: './data', ADMIN_DEFAULT_PASSWORD: PASSWORD },
  });
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) return;
    } catch { /* server chua len */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`server khong len:\n${output}`);
});

after(async () => {
  const closed = new Promise((r) => child.once('close', r));
  child.kill('SIGKILL');
  await closed;
  fs.rmSync(cwd, { recursive: true, force: true });
});

test('chua dang nhap: khong reset duoc mat khau admin', async () => {
  assert.equal((await login(PASSWORD)).status, 200);
  const saved = fs.readFileSync(usersFile, 'utf8');
  for (const method of ['GET', 'POST']) {
    const res = await fetch(`${BASE}/api/reset-admin-password`, { method, redirect: 'manual' });
    assert.equal(res.status, 302, method);
  }
  assert.equal(fs.readFileSync(usersFile, 'utf8'), saved);
  assert.equal((await login('admin')).status, 401);
});

test('chua dang nhap: khong doc duoc debug-users-file va trang reset', async () => {
  for (const p of ['/api/debug-users-file', '/reset-password']) {
    assert.equal((await fetch(BASE + p, { redirect: 'manual' })).status, 302, p);
  }
});

test('log khong chua mat khau', async () => {
  for (const p of ['/api/login', '/api/simple-login', '/api/test-login']) {
    const res = await fetch(BASE + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: PASSWORD }),
    });
    assert.equal(res.status, 200, p);
  }
  assert.ok(!output.includes(PASSWORD));
});

test('admin dang nhap thi reset duoc', async () => {
  const cookie = (await login(PASSWORD)).headers.get('set-cookie').split(';')[0];
  const res = await fetch(`${BASE}/api/reset-admin-password`, { method: 'POST', headers: { cookie } });
  assert.equal(res.status, 200);
  assert.equal((await login('admin')).status, 200);
});