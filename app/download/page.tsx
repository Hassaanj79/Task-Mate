import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { APP_NAME, PRODUCT } from "@/lib/brand";
import { DownloadButtons } from "./download-buttons";

export const metadata: Metadata = {
  title: `Download ${APP_NAME} for desktop`,
  description:
    "Get the desktop app for Mac, Windows, and Linux. Same workspace, native window, system tray, and notifications.",
};

const FEATURES = [
  ["Native window", "Dedicated app, no browser tab to lose."],
  ["System tray", "Stays out of the way, one click to open."],
  ["Desktop notifications", "Get pinged when work needs you."],
  ["Auto-update", "Always on the latest version, automatically."],
];

export default function DownloadPage() {
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between px-6 py-5">
        <Link href="/">
          <Logo markClassName="size-8" textClassName="text-[22px]" />
        </Link>
        <Link
          href="/login"
          className="text-sm font-semibold text-muted-foreground hover:text-foreground"
        >
          Open in browser
        </Link>
      </header>

      <section className="mx-auto flex w-full max-w-[680px] grow flex-col items-center justify-center px-6 py-12 text-center">
        <span className="rounded-full border px-3 py-1 bg-card text-xs font-medium text-secondary-foreground">
          Desktop App
        </span>
        <h1 className="mt-5 text-4xl font-medium leading-[1.06] tracking-[-0.042em] sm:text-6xl">
          {PRODUCT}, right on your desktop
        </h1>
        <p className="mt-4 max-w-[460px] text-base text-muted-foreground">
          Your whole workspace in a focused native app. Install once, sign in,
          and pick up where you left off.
        </p>

        <div className="mt-9 w-full">
          <DownloadButtons />
        </div>

        <ul className="mt-14 grid w-full grid-cols-1 gap-4 text-left sm:grid-cols-2">
          {FEATURES.map(([title, desc]) => (
            <li
              key={title}
              className="rounded-[var(--radius-md)] border bg-card p-4 shadow-sm"
            >
              <p className="text-sm font-semibold">{title}</p>
              <p className="mt-1 text-sm text-muted-foreground">{desc}</p>
            </li>
          ))}
        </ul>
      </section>

      <footer className="px-6 py-6 text-center text-xs text-muted-foreground">
        {APP_NAME} · works on macOS, Windows, and Linux
      </footer>
    </main>
  );
}
