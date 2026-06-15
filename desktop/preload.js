const { contextBridge, ipcRenderer } = require("electron");

// Minimal, safe bridge. Web app can detect desktop + fire native notifications.
contextBridge.exposeInMainWorld("taskmateDesktop", {
  isDesktop: true,
  platform: process.platform,
  notify: (title, body) => ipcRenderer.invoke("notify", { title, body }),
});
