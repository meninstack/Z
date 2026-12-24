// api/zalo/qrLogin.js - API đăng nhập QR theo phiên, bọc quanh loginZaloAccount
import { Zalo } from 'zca-js';
import { HttpsProxyAgent } from 'https-proxy-agent';
import nodefetch from 'node-fetch';
import { loginZaloAccount, zaloAccounts } from './zalo.js';
import { setupEventListeners } from '../../eventListeners.js';
import { getPROXIES, getAvailableProxyIndex } from '../../services/proxyService.js';
import { createQrLoginService, InvalidPhoneError } from '../../services/qrLoginService.js';
import { activateAccount } from '../../utils/activateAccount.js';

const qrLogins = createQrLoginService({
    // Chỉ để lấy cookie và số điện thoại, chưa đưa tài khoản vào Z.
    startLogin: (onEvent) => {
        // Cùng cách chọn proxy với loginZaloAccount.
        const proxy = getPROXIES()[getAvailableProxyIndex()];
        const options = proxy ? { agent: new HttpsProxyAgent(proxy.url), polyfill: nodefetch } : {};
        return new Zalo(options).loginQR(null, onEvent);
    },
    fetchProfile: async (api) => (await api.fetchAccountInfo()).profile,
    activate: async (api) => {
        const { imei, cookie, userAgent } = await api.getContext();
        // Cùng dạng với file cred_*.json mà Z dùng để đăng nhập lại.
        const cred = JSON.parse(JSON.stringify({ imei, cookie, userAgent }));
        await activateAccount(api.getOwnId(), cred, {
            accounts: zaloAccounts,
            login: loginZaloAccount,
            reconnect: (old) => {
                setupEventListeners(old, () => {});
                old.listener.start();
            },
        });
    },
});

// POST /api/qr-logins { phone }: tạo mã QR chỉ nhận đúng số `phone`
export async function createQrLogin(req, res) {
    try {
        res.json({ success: true, data: await qrLogins.create(req.body?.phone) });
    } catch (error) {
        if (error instanceof InvalidPhoneError) {
            return res.status(400).json({ success: false, code: 'invalid_phone', error: error.message });
        }
        console.error('Lỗi khi tạo phiên QR:', error.message);
        res.status(502).json({ success: false, code: 'qr_unavailable', error: 'Không tạo được mã QR' });
    }
}

// GET /api/qr-logins/:id: kết quả của đúng mã đó
export function getQrLogin(req, res) {
    const data = qrLogins.get(req.params.id);
    if (!data) {
        return res.status(404).json({ success: false, code: 'qr_login_not_found', error: 'Không tìm thấy phiên QR' });
    }
    res.json({ success: true, data });
}