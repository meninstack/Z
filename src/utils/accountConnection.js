// utils/accountConnection.js - Kết nối (listener) của một tài khoản Zalo

// zca-js không có cờ trạng thái: `ws` là null khi đã đóng, readyState 0/1 là đang nối/đã nối.
export function isConnected(api) {
    const ws = api?.listener?.ws;
    return !!ws && ws.readyState <= 1;
}

// Dừng hẳn kết nối cũ: gỡ callback trước khi đóng để không kích hoạt đăng nhập lại.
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

// Thêm hoặc thay tài khoản cùng ownId; kết nối cũ bị dừng.
export function replaceAccount(accounts, entry) {
    const index = accounts.findIndex(acc => acc.ownId === entry.ownId);
    if (index === -1) {
        accounts.push(entry);
        return;
    }
    const old = accounts[index].api;
    accounts[index] = entry;
    if (old && old !== entry.api) stopConnection(old);
}