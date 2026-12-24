// utils/activateAccount.js - Đưa một tài khoản vào Z bằng cookie, thay kết nối cũ nếu có

// Dừng kết nối cũ: gỡ callback trước khi đóng để không kích hoạt đăng nhập lại.
export function stopConnection(api) {
    clearInterval(api._healthCheckTimer);
    clearTimeout(api._retryTimeout);
    api._healthCheckTimer = null;
    api._retryTimeout = null;
    const { listener } = api;
    listener.removeAllListeners();
    listener.on('error', () => {});
    listener.onConnected(() => {});
    listener.onClosed(() => {});
    listener.stop();
}

/**
 * Bọc loginZaloAccount (`login`): xong khi tài khoản mới đã nằm trong `accounts`.
 * Thất bại thì nối lại kết nối cũ bằng `reconnect` rồi ném lỗi.
 */
export async function activateAccount(ownId, cred, { accounts, login, reconnect, timeoutMs = 30000 }) {
    const current = () => accounts.find(acc => acc.ownId === ownId)?.api;
    const old = current();
    if (old) stopConnection(old);

    let failure;
    login(null, cred).then((result) => {
        // Cookie bị từ chối thì loginZaloAccount chuyển sang trả ảnh QR.
        if (String(result).startsWith('data:image/')) failure = new Error('Zalo từ chối cookie vừa nhận');
    }, (error) => { failure = error; });

    const deadline = Date.now() + timeoutMs;
    while (!current() || current() === old) {
        if (!failure && Date.now() > deadline) failure = new Error('Đăng nhập bằng cookie quá lâu');
        if (failure) {
            if (old) reconnect(old);
            throw failure;
        }
        await new Promise(r => setTimeout(r, 50));
    }
}