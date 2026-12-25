// test/healthCheck.test.js
//
// Chạy code thật với listener của zca-js: tài khoản đang kết nối thì health check
// không được đăng nhập lại, và /health phải đếm đúng số tài khoản online.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

const PORT = 38917;
const originalCwd = process.cwd();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'z-health-'));
let setupEventListeners, reloginAttempts, zaloAccounts, HEALTH_CHECK_INTERVAL;

before(async () => {
    // Import eventListeners.js sẽ khởi động server, nên chạy trong thư mục tạm.
    process.chdir(tmpDir);
    process.env.PORT = String(PORT);
    ({ setupEventListeners, reloginAttempts } = await import('../src/eventListeners.js'));
    ({ zaloAccounts } = await import('../src/api/zalo/zalo.js'));
    ({ HEALTH_CHECK_INTERVAL } = await import('../src/config/constants.js'));
});

after(() => {
    process.chdir(originalCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    // Server không có hàm đóng được export, nên phải tự thoát.
    setImmediate(() => process.exit());
});

// Cùng giao diện với Listener của zca-js 2.2.0, không có `isStarted`.
function fakeApi(ownId) {
    const listener = new EventEmitter();
    listener.onConnected = (cb) => { listener.connected = cb; };
    listener.onClosed = (cb) => { listener.closed = cb; };
    listener.onError = () => {};
    return { getOwnId: () => ownId, listener };
}

test('đang kết nối thì health check không đăng nhập lại', () => {
    mock.timers.enable({ apis: ['setInterval'] });
    try {
        const api = fakeApi('connected');
        setupEventListeners(api, () => {});
        api.listener.connected();
        mock.timers.tick(HEALTH_CHECK_INTERVAL * 5);
        assert.equal(reloginAttempts.has('connected'), false);
    } finally {
        mock.timers.reset();
    }
});

test('không kết nối được thì health check đăng nhập lại', () => {
    mock.timers.enable({ apis: ['setInterval'] });
    try {
        const api = fakeApi('never-connected');
        setupEventListeners(api, () => {});
        mock.timers.tick(HEALTH_CHECK_INTERVAL);
        assert.equal(reloginAttempts.get('never-connected')?.count, 1);
    } finally {
        mock.timers.reset();
    }
});

test('/health đếm đúng số tài khoản online', async () => {
    const online = fakeApi('online');
    const offline = fakeApi('offline');
    for (const api of [online, offline]) {
        setupEventListeners(api, () => {});
        zaloAccounts.push({ api, ownId: api.getOwnId() });
    }
    online.listener.connected();
    offline.listener.connected();
    offline.listener.closed();

    const { accounts } = await (await fetch(`http://127.0.0.1:${PORT}/health`)).json();
    clearInterval(online._healthCheckTimer);
    assert.deepEqual(accounts, { total: 2, online: 1 });
});
