# Task Mate Desktop

Electron desktop shell for Task Mate (like the Notion / ClickUp desktop apps).
It loads the hosted Next.js web app, adds a native window, menu, system tray,
deep-link OAuth, native notifications, and auto-update. Installers are
downloadable from your website.

## How it works

- **Thin client.** The shell points at your deployed web app (`config.js` →
  `PROD_URL`). No app logic is duplicated; Supabase auth/data work as-is.
- **Single backend.** Supabase stays the only backend.
- **Deep-link auth.** Registers the `taskmate://` protocol so Supabase OAuth
  redirects return to the app window.

## Configure

1. Edit `config.js` → set `PROD_URL` to your deployed Next.js URL.
2. Supabase dashboard → Auth → URL Configuration → add redirect URL:
   `taskmate://auth/callback` (and keep your web `https://.../auth/callback`).
3. In the web app's OAuth sign-in, when running in desktop
   (`window.taskmateDesktop?.isDesktop`), use `taskmate://auth/callback` as the
   `redirectTo` so the callback comes back to the app.

## Develop

```bash
cd desktop
npm install

# Terminal 1: run the web app
cd .. && npm run dev          # http://localhost:3000

# Terminal 2: run the shell against local web
cd desktop && npm run dev     # APP_URL=http://localhost:3000
```

## Build installers

```bash
cd desktop
npm run dist:mac     # .dmg + .zip  -> dist/
npm run dist:win     # .exe (NSIS)  -> dist/   (run on Windows or CI)
npm run dist         # current platform
```

Output lands in `desktop/dist/`. Upload those files to your website's
download page and link them.

## Code signing (required for distribution)

Without signing, macOS Gatekeeper and Windows SmartScreen block the download.

**macOS** — Apple Developer account ($99/yr). Set env before `dist:mac`:
```
CSC_LINK=/path/to/cert.p12
CSC_KEY_PASSWORD=...
APPLE_ID=...
APPLE_APP_SPECIFIC_PASSWORD=...
APPLE_TEAM_ID=...
```
(notarization runs automatically via electron-builder.)

**Windows** — code-signing cert (OV/EV). Set `CSC_LINK` + `CSC_KEY_PASSWORD`.

## Auto-update + website downloads

`electron-builder.yml` → `publish` controls both update feed and download host.

- **GitHub Releases (default):** `npm run dist` with `GH_TOKEN` set publishes
  installers + the update feed. Link the release assets from your site, or use
  a "latest" redirect.
- **Self-hosted:** switch `publish` to `provider: generic` + your URL, upload
  `dist/` there. `electron-updater` reads the feed from the same URL.

## Website "Download" button

Detect OS in the browser and link the matching asset:

```js
const ua = navigator.userAgent;
const mac = /Macintosh/.test(ua);
const win = /Windows/.test(ua);
const url = mac
  ? "/downloads/TaskMate.dmg"
  : win
  ? "/downloads/TaskMate-Setup.exe"
  : "/downloads/TaskMate.AppImage";
```

## Native notifications from the web app

The preload exposes a bridge:
```js
window.taskmateDesktop?.notify("Task assigned", "Ship the desktop app", { url: "/acme/my-tasks", tag: "n1" });
window.taskmateDesktop?.onOpen((url) => …); // a notification was clicked
window.taskmateDesktop?.setBadge(3);
```
The web app uses it in `lib/push/device.ts`. Electron receives no web push, so
notifications show while the app runs. Closing the window keeps it running in
the tray; quitting ends them.
