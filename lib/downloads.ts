// Where the desktop installers live. Point these at your release host:
//  - GitHub Releases "latest" (recommended): the URLs below auto-resolve to the
//    newest published asset, so you don't edit this file on every release.
//  - Or self-hosted: replace with /downloads/<file> paths you upload.
//
// GitHub "latest" asset download pattern:
//   https://github.com/<owner>/<repo>/releases/latest/download/<asset-name>
// Asset names come from electron-builder output (see desktop/dist/).
const GH = "https://github.com/Hassaanj79/task-mate/releases/latest/download";

export type DownloadKind = "mac-arm" | "mac-intel" | "win" | "linux";

export const DOWNLOADS: Record<
  DownloadKind,
  { label: string; url: string; note?: string }
> = {
  "mac-arm": {
    label: "Download for Mac",
    url: `${GH}/Task-Mate-0.1.0-arm64.dmg`,
    note: "Apple Silicon (M1–M4)",
  },
  "mac-intel": {
    label: "Download for Mac",
    url: `${GH}/Task-Mate-0.1.0.dmg`,
    note: "Intel",
  },
  win: {
    label: "Download for Windows",
    url: `${GH}/Task-Mate-Setup-0.1.0.exe`,
    note: "Windows 10/11 (64-bit)",
  },
  linux: {
    label: "Download for Linux",
    url: `${GH}/Task-Mate-0.1.0.AppImage`,
    note: "AppImage",
  },
};

export const ALL_RELEASES = "https://github.com/Hassaanj79/task-mate/releases";

// Best-effort OS guess from a user-agent string (runs client-side).
export function detectOS(
  ua: string,
): { primary: DownloadKind; isMac: boolean } {
  const isMac = /Macintosh|Mac OS X/i.test(ua);
  const isWin = /Windows/i.test(ua);
  // Apple Silicon vs Intel can't be read reliably from UA; default to arm64
  // (all new Macs) and surface the Intel link as a secondary option.
  if (isMac) return { primary: "mac-arm", isMac: true };
  if (isWin) return { primary: "win", isMac: false };
  return { primary: "linux", isMac: false };
}
