const {
  app,
  BrowserWindow,
  shell,
  Menu,
  Tray,
  nativeImage,
  ipcMain,
  Notification,
} = require("electron");
const path = require("path");
const { APP_URL, PROTOCOL, isInternalUrl } = require("./config");

let mainWindow = null;
let tray = null;
let isQuitting = false;

// ---- Single instance lock (deep links + focus existing window) ----
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    // Windows/Linux deliver the deep link as an argv entry on second launch.
    const deepLink = argv.find((a) => a.startsWith(`${PROTOCOL}://`));
    if (deepLink) handleDeepLink(deepLink);
    focusMainWindow();
  });
}

// ---- Register custom protocol (taskmate://) ----
if (process.defaultApp) {
  // Dev: electron .  -> pass the entry script so the OS can relaunch us.
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [
      path.resolve(process.argv[1]),
    ]);
  }
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);
}

function focusMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function handleDeepLink(url) {
  // OAuth callback comes back as taskmate://auth/callback?code=...
  // Forward it into the web app as a normal https URL it can parse.
  try {
    const u = new URL(url);
    const target = new URL(APP_URL);
    target.pathname = u.pathname.replace(/^\/+/, "/");
    target.search = u.search;
    target.hash = u.hash;
    if (mainWindow) {
      mainWindow.loadURL(target.toString());
      focusMainWindow();
    }
  } catch (e) {
    console.error("Bad deep link:", url, e);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    backgroundColor: "#0a0a0a",
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      // News keeps coming in while the window is closed.
      backgroundThrottling: false,
    },
  });

  mainWindow.loadURL(APP_URL);

  // Internal links stay in-app; everything else -> system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isInternalUrl(url)) return { action: "allow" };
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isInternalUrl(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  // Close to tray instead of quitting (Notion/ClickUp behavior).
  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const img = nativeImage.createFromPath(
    path.join(__dirname, "build", "tray.png")
  );
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img);
  tray.setToolTip("Task Mate");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open Task Mate", click: focusMainWindow },
      { type: "separator" },
      {
        label: "Quit",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on("click", focusMainWindow);
}

function buildAppMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac
      ? [{ role: "appMenu" }]
      : []),
    { role: "fileMenu" },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        {
          label: "Back",
          accelerator: "CmdOrCtrl+[",
          click: () => mainWindow?.webContents.navigationHistory.goBack(),
        },
        {
          label: "Forward",
          accelerator: "CmdOrCtrl+]",
          click: () => mainWindow?.webContents.navigationHistory.goForward(),
        },
      ],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---- IPC: let the web app trigger native notifications ----
// By tag: a newer one takes the place of the older. Kept, or a click on it gets lost.
const shown = new Map();
ipcMain.handle("notify", (_e, { title, body, url, tag }) => {
  const key = tag || `${Date.now()}-${Math.random()}`;
  shown.get(key)?.close();
  const n = new Notification({ title: title || "Task Mate", body: body || "" });
  const forget = () => {
    if (shown.get(key) === n) shown.delete(key);
  };
  n.on("click", () => {
    forget();
    focusMainWindow();
    // Only a path of the app itself.
    if (typeof url === "string" && /^\/(?!\/)/.test(url)) mainWindow?.webContents.send("open", url);
  });
  n.on("close", forget);
  shown.set(key, n);
  n.show();
});
ipcMain.handle("badge", (_e, count) => {
  app.setBadgeCount(Math.max(0, Number(count) || 0));
});

// ---- macOS deep link ----
app.on("open-url", (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

app.whenReady().then(() => {
  createWindow();
  createTray();
  buildAppMenu();

  // Auto-update (no-op until a published feed exists; see README).
  try {
    const { autoUpdater } = require("electron-updater");
    autoUpdater.checkForUpdatesAndNotify();
  } catch (e) {
    console.warn("Updater skipped:", e.message);
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else focusMainWindow();
  });
});

app.on("before-quit", () => {
  isQuitting = true;
});

// Keep running in tray on window-close; full quit only via menu/tray.
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    // stays alive in tray; do nothing
  }
});
