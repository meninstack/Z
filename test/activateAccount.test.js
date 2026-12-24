// test/activateAccount.test.js - loginZaloAccount gia lap, listener that cua zca-js noi vao WebSocket tren may.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocketServer } from 'ws';
import { Listener } from '../node_modules/zca-js/dist/apis/listen.js';
import { activateAccount, stopConnection } from '../src/utils/activateAccount.js';

const CRED = { imei: 'i', cookie: { cookies: [] }, userAgent: 'u' };
let wss;
before(async () => {
    wss = new WebSocketServer({ port: 0 });
    await new Promise((r) => wss.once('listening', r));
});
after(() => new Promise((r) => {
    wss.clients.forEach((c) => c.terminate());
    wss.close(r);
}));

async function connectedApi() {
    const ctx = {
        cookie: { getCookieStringSync: () => '' }, userAgent: 'test', options: {},
        settings: { features: { socket: { retries: {}, close_and_retry_codes: [], ping_interval: 1000 } } },
        API_TYPE: 30, API_VERSION: 1,
    };
    const api = { listener: new Listener(ctx, [`ws://127.0.0.1:${wss.address().port}`]), closedCalls: 0 };
    api.listener.onClosed(() => { api.closedCalls++; });
    const connected = new Promise((r) => api.listener.once('connected', r));
    api.listener.start();
    await connected;
    return api;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const noReconnect = () => assert.fail('khong duoc noi lai');

test('tai khoan moi: goi login bang cookie, xong khi tai khoan da vao danh sach', async () => {
    const accounts = [];
    const calls = [];
    const login = async (...args) => {
        calls.push(args);
        setTimeout(() => accounts.push({ ownId: '1', api: {} }), 80); // ban goc bao xong truoc khi them
        return 'login_success';
    };
    await activateAccount('1', CRED, { accounts, login, reconnect: noReconnect });
    assert.deepEqual(calls, [[null, CRED]]);
    assert.equal(accounts.length, 1);
});

test('tai khoan da co: dung ket noi cu, khong goi dang nhap lai, khong dung tai khoan khac', async () => {
    const [old, other] = [await connectedApi(), await connectedApi()];
    old._healthCheckTimer = setInterval(() => {}, 1000);
    const accounts = [{ ownId: '1', api: old }, { ownId: '2', api: other }];
    const login = async () => { accounts[0] = { ownId: '1', api: {} }; return 'login_success'; };
    await activateAccount('1', CRED, { accounts, login, reconnect: noReconnect });
    await sleep(50);
    assert.deepEqual([old.listener.ws, old._healthCheckTimer, old.closedCalls], [null, null, 0]);
    assert.ok(other.listener.ws);
    stopConnection(other);
});

test('cookie bi tu choi, login loi hoac treo: nem loi va noi lai ket noi cu', async () => {
    for (const login of [
        async () => 'data:image/png;base64,QUJD',
        async () => { throw new Error('mang loi'); },
        () => new Promise(() => {}),
    ]) {
        const old = await connectedApi();
        const accounts = [{ ownId: '1', api: old }];
        const reconnected = [];
        await assert.rejects(activateAccount('1', CRED, {
            accounts, login, reconnect: (api) => reconnected.push(api), timeoutMs: 100,
        }));
        assert.deepEqual(reconnected, [old]);
    }
});

test('stopConnection khi dang noi do: khong nem loi lam sap tien trinh', async () => {
    const api = await connectedApi();
    api.listener.stop();
    await sleep(50);
    api.listener.start();
    stopConnection(api);
    await sleep(50);
    assert.equal(api.listener.ws, null);
});