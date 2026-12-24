// test/qrLoginService.test.js - Dang nhap gia lap, khong goi Zalo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LoginQRCallbackEventType as E } from 'zca-js';
import {
    createQrLoginService, normalizePhone, InvalidPhoneError, QR_LIFETIME_MS, FINISH_GRACE_MS,
} from '../src/services/qrLoginService.js';

const tick = () => new Promise((r) => setImmediate(r));

// Moi lan tao ma la mot `login` dieu khien duoc, hanh xu nhu loginQR cua zca-js.
function setup({ activate, createTimeoutMs } = {}) {
    const t = { logins: [], activated: [], time: 1_000_000 };
    t.service = createQrLoginService({
        now: () => t.time,
        createTimeoutMs,
        startLogin: (onEvent) => new Promise((resolve, reject) => {
            const login = { aborted: false };
            const actions = { abort: () => { login.aborted = true; reject(new Error('aborted')); } };
            login.emit = (type, data = null) => onEvent({ type, data, actions });
            login.qr = () => login.emit(E.QRCodeGenerated, { image: 'QUJD' });
            login.finish = (phoneNumber) => resolve({ api: { phoneNumber }, client: 'client' });
            login.fail = () => reject(new Error('mang loi'));
            t.logins.push(login);
        }),
        fetchProfile: async (api) => ({ phoneNumber: api.phoneNumber }),
        activate: activate ?? (async (api, profile, client) => { t.activated.push([profile.phoneNumber, client]); }),
    });
    t.create = async (phone = '0912345678') => {
        const pending = t.service.create(phone);
        t.logins.at(-1).qr();
        return { ...(await pending), login: t.logins.at(-1) };
    };
    t.status = (id) => t.service.get(id).status;
    return t;
}

test('normalizePhone: moi dang cua cung mot so ra mot gia tri', () => {
    for (const p of ['0912345678', '84912345678', '+84912345678', '912345678', '+84 912 345 678', 84912345678]) {
        assert.equal(normalizePhone(p), '912345678', String(p));
    }
    for (const p of ['', null, undefined, {}, '123', '0912345678a', '09123456789']) assert.equal(normalizePhone(p), null);
});

test('tao ma tra id, anh va gio het han that', async () => {
    const t = setup();
    const s = await t.create();
    assert.equal(s.status, 'waiting');
    assert.equal(s.qrCodeImage, 'data:image/png;base64,QUJD');
    assert.equal(Date.parse(s.expiresAt), t.time + QR_LIFETIME_MS);
    assert.ok(!JSON.stringify(t.service.get(s.id)).includes('912345678'));
});

test('dung so: waiting -> scanned -> success, tai khoan duoc nhan', async () => {
    const t = setup();
    const { id, login } = await t.create();
    login.emit(E.QRCodeScanned, {});
    assert.equal(t.status(id), 'scanned');
    login.finish('84912345678');
    await tick();
    assert.equal(t.status(id), 'success');
    assert.deepEqual(t.activated, [['84912345678', 'client']]);
});

test('sai so: wrong_account va khong nhan tai khoan', async () => {
    const t = setup();
    const { id, login } = await t.create();
    login.finish('84987654321');
    await tick();
    assert.equal(t.status(id), 'wrong_account');
    assert.deepEqual(t.activated, []);
});

test('Zalo khong tra so: failed va khong nhan tai khoan', async () => {
    const t = setup();
    const { id, login } = await t.create();
    login.finish(undefined);
    await tick();
    assert.deepEqual([t.status(id), t.service.get(id).reason], ['failed', 'phone_missing']);
    assert.deepEqual(t.activated, []);
});

test('tu choi tren dien thoai: declined va dung vong dang nhap', async () => {
    const t = setup();
    const { id, login } = await t.create();
    login.emit(E.QRCodeScanned, {});
    login.emit(E.QRCodeDeclined, {});
    await tick();
    assert.equal(t.status(id), 'declined');
    assert.ok(login.aborted);
});

test('het han: expired, dang nhap den sau khong duoc nhan', async () => {
    const t = setup();
    const { id, login } = await t.create();
    login.emit(E.QRCodeExpired);
    login.finish('84912345678');
    await tick();
    assert.equal(t.status(id), 'expired');
    assert.deepEqual(t.activated, []);
});

test('qua gio va thoi gian cho them ma khong co su kien: expired', async () => {
    const t = setup();
    const { id, login } = await t.create();
    t.time += QR_LIFETIME_MS + FINISH_GRACE_MS;
    assert.equal(t.status(id), 'waiting');
    t.time += 1;
    assert.equal(t.status(id), 'expired');
    login.finish('84912345678');
    await tick();
    assert.deepEqual(t.activated, []);
});

test('het gio dung luc dang nhan tai khoan: van bao success', async () => {
    let done;
    const t = setup({ activate: () => new Promise((r) => { done = r; }) });
    const { id, login } = await t.create();
    login.finish('84912345678');
    await tick();
    t.time += QR_LIFETIME_MS + FINISH_GRACE_MS + 1;
    assert.equal(t.status(id), 'waiting');
    done();
    await tick();
    assert.equal(t.status(id), 'success');
});

test('loi sau khi co ma: failed, khong lo noi dung loi', async () => {
    const t = setup();
    const { id, login } = await t.create();
    login.fail();
    await tick();
    assert.deepEqual([t.status(id), t.service.get(id).reason], ['failed', 'login_error']);
    assert.ok(!JSON.stringify(t.service.get(id)).includes('mang loi'));
});

test('hai phien khong lan ket qua cua nhau', async () => {
    const t = setup();
    const a = await t.create('0912345678');
    const b = await t.create('0987654321');
    b.login.finish('84987654321');
    await tick();
    assert.deepEqual([t.status(a.id), t.status(b.id)], ['waiting', 'success']);
});

test('khong tao duoc ma: create bao loi; ma den tre bi huy', async () => {
    const failed = setup();
    const p1 = failed.service.create('0912345678');
    failed.logins[0].fail();
    await assert.rejects(p1);

    const late = setup({ createTimeoutMs: 5 });
    await assert.rejects(late.service.create('0912345678'));
    late.logins[0].qr();
    assert.ok(late.logins[0].aborted);
});

test('so sai dang bi tu choi, id la khong co', () => {
    const t = setup();
    assert.throws(() => t.service.create('abc'), InvalidPhoneError);
    assert.equal(t.logins.length, 0);
    assert.equal(t.service.get('khong-co'), null);
});