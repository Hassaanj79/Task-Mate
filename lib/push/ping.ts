/**
 * Has the app send what waits: notifications, and emails about missed messages.
 * For changes the browser makes in the database itself.
 */
export const deliverNews = () => void fetch("/api/notify", { method: "POST", keepalive: true }).catch(() => {});
