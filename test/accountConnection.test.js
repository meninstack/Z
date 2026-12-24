// test/accountConnection.test.js - Listener that cua zca-js noi vao WebSocket server tren may.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocketServer } from 'ws';
import { Listener } from '../node_modules/zca-js/dist/apis/listen.js';
import { isConnected, stopConnection, replaceAccount } from '../src/utils/accountConnection.js';

let wss;
before(async () => {
    wss = new WebSocketServer({ port: 0 });
    await new Promise((r) => wss.once('listening', r));
});
after(() => new Promise((r) => {
    wss.clients.forEach((c) => c.terminate());
    wss.close(r);
}));

function newApi() {
    const ctx = {
        cookie: { getCookieStringSync: () => '' },
        userAgent: 'test',
        options: {},
        settings: { features: { socket: { retries: {}, close_and_retry_codes: [], ping_interval: 1000 } } },
        API_TYPE: 30,
        API_VERSION: 1,
    };
    return { listener: new Listener(ctx, [`ws://127.0.0.1:${wss.address().port}`]) };
}
const once = (api, event) => new Promise((r) => api.listener.once(event, r));

test('isConnected theo dung trang thai ket noi that', async () => {
    const api = newApi();
    assert.equal(isConnected(api), false);
    api.listener.start();
    await once(api, 'connected');
    assert.equal(isConnected(api), true);
    const closed = once(api, 'closed');
    wss.clients.forEach((c) => c.terminate());
    await closed;
    assert.equal(isConnected(api), false);
    assert.equal(isConnected(undefined), false);
});

test('stopConnection: dong that, xoa hen gio, khong goi dang nhap lai', async () => {
    const api = newApi();
    let closedCalls = 0;
    api.listener.onClosed(() => { closedCalls++; });
    api.listener.start();
    await once(api, 'connected');
    api._healthCheckTimer = setInterval(() => {}, 1000);
    const [client] = wss.clients;
    const serverSawClose = new Promise((r) => client.once('close', r));
    stopConnection(api);
    await serverSawClose;
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual([closedCalls, api._healthCheckTimer, isConnected(api)], [0, null, false]);
});

test('stopConnection khi dang noi do: khong nem loi lam sap tien trinh', async () => {
    const api = newApi();
    api.listener.start();
    stopConnection(api);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(isConnected(api), false);
});

test('replaceAccount: thay cung ownId va dung ket noi cu, khong dung tai khoan khac', async () => {
    const [oldApi, other, fresh] = [newApi(), newApi(), newApi()];
    oldApi.listener.start();
    other.listener.start();
    await Promise.all([once(oldApi, 'connected'), once(other, 'connected')]);
    const accounts = [{ ownId: '1', api: oldApi }, { ownId: '2', api: other }];
    replaceAccount(accounts, { ownId: '1', api: fresh });
    replaceAccount(accounts, { ownId: '3', api: fresh });
    assert.deepEqual(accounts.map((a) => a.ownId), ['1', '2', '3']);
    assert.equal(accounts[0].api, fresh);
    assert.deepEqual([isConnected(oldApi), isConnected(other)], [false, true]);
    stopConnection(other);
});