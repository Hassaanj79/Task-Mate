const { contextBridge, ipcRenderer } = require("electron");

// Minimal, safe bridge. Web app can detect desktop + fire native notifications.
contextBridge.exposeInMainWorld("taskmateDesktop", {
  isDesktop: true,
  platform: process.platform,
  notify: (title, body, more = {}) =>
    ipcRenderer.invoke("notify", { title, body, url: more.url, tag: more.tag }),
  // Someone clicked a notification. Returns how to stop listening.
  onOpen: (open) => {
    const heard = (_e, url) => open(url);
    ipcRenderer.on("open", heard);
    return () => ipcRenderer.removeListener("open", heard);
  },
  setBadge: (count) => ipcRenderer.invoke("badge", count),
});
