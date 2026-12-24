// services/qrLoginService.js - Phiên đăng nhập QR: mỗi mã một phiên, có kết quả riêng
import { randomUUID } from 'node:crypto';
import { LoginQRCallbackEventType } from 'zca-js';

export const QR_LIFETIME_MS = 100 * 1000; // zca-js tự hủy mã sau 100 giây
export const FINISH_GRACE_MS = 30 * 1000; // xác nhận sát giờ thì còn chờ đăng nhập xong
const KEEP_RESULT_MS = 10 * 60 * 1000;
const CREATE_TIMEOUT_MS = 12 * 1000; // ngắn hơn timeout 15 giây của QLCHDV

const FINAL = new Set(['success', 'wrong_account', 'declined', 'expired', 'failed']);

export class InvalidPhoneError extends Error {}

// 0912345678, 84912345678, +84 912 345 678 -> 912345678; không phải số Việt Nam 9 chữ số -> null
export function normalizePhone(phone) {
    if (typeof phone !== 'string' && typeof phone !== 'number') return null;
    const match = /^(?:84|0)?(\d{9})$/.exec(String(phone).replace(/[\s.+()-]/g, ''));
    return match ? match[1] : null;
}

/**
 * startLogin(onEvent) -> { api, client }: đăng nhập QR bằng zca-js
 * fetchProfile(api) -> profile
 * activate(api, profile, client): nhận tài khoản vào Z, chỉ gọi khi đúng số
 */
export function createQrLoginService({
    startLogin, fetchProfile, activate, now = Date.now, createTimeoutMs = CREATE_TIMEOUT_MS,
}) {
    const sessions = new Map();

    // Kết quả đầu tiên được giữ, sự kiện đến sau không đổi được.
    const settle = (session, status, reason) => {
        if (FINAL.has(session.status)) return;
        session.status = status;
        if (reason) session.reason = reason;
    };

    const view = ({ id, status, reason, expiresAt }) => ({
        id, status, ...(reason && { reason }), expiresAt: new Date(expiresAt).toISOString(),
    });

    async function run(session, onEvent) {
        const { api, client } = await startLogin(onEvent);
        if (FINAL.has(session.status)) return;
        const profile = await fetchProfile(api);
        const phone = normalizePhone(profile.phoneNumber);
        if (!phone) settle(session, 'failed', 'phone_missing');
        else if (phone !== session.phone) settle(session, 'wrong_account');
        if (FINAL.has(session.status)) return;
        session.activating = true; // từ đây không được báo hết hạn nữa
        await activate(api, profile, client);
        settle(session, 'success');
    }

    function create(phone) {
        const expected = normalizePhone(phone);
        if (!expected) throw new InvalidPhoneError('Số điện thoại không hợp lệ');
        for (const [id, s] of sessions) {
            if (s.expiresAt + KEEP_RESULT_MS < now()) sessions.delete(id);
        }

        const session = { id: randomUUID(), phone: expected, status: 'creating', expiresAt: 0 };
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                settle(session, 'failed', 'create_timeout');
                reject(new Error('Zalo không trả mã QR kịp thời'));
            }, createTimeoutMs);

            const onEvent = (event) => {
                switch (event.type) {
                    case LoginQRCallbackEventType.QRCodeGenerated:
                        if (session.status !== 'creating') return event.actions.abort();
                        clearTimeout(timer);
                        session.status = 'waiting';
                        session.expiresAt = now() + QR_LIFETIME_MS;
                        sessions.set(session.id, session);
                        return resolve({
                            ...view(session),
                            qrCodeImage: `data:image/png;base64,${event.data.image}`,
                        });
                    case LoginQRCallbackEventType.QRCodeScanned:
                        if (session.status === 'waiting') session.status = 'scanned';
                        return;
                    case LoginQRCallbackEventType.QRCodeExpired:
                        return settle(session, 'expired');
                    case LoginQRCallbackEventType.QRCodeDeclined:
                        settle(session, 'declined');
                        // zca-js không tự kết thúc promise khi bị từ chối.
                        return event.actions.abort();
                }
            };

            run(session, onEvent).catch((error) => {
                clearTimeout(timer);
                if (!FINAL.has(session.status)) {
                    console.error(`[QR] Phiên ${session.id} lỗi:`, error.message);
                }
                settle(session, 'failed', 'login_error');
                reject(error);
            });
        });
    }

    // null: không có phiên (sai id, đã dọn, hoặc Z vừa khởi động lại)
    function get(id) {
        const session = sessions.get(id);
        if (!session) return null;
        if (!session.activating && now() > session.expiresAt + FINISH_GRACE_MS) settle(session, 'expired');
        return view(session);
    }

    return { create, get };
}