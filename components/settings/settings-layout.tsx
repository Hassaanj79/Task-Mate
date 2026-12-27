/** A page of the settings. The left panel lists them all. */
export function SettingsLayout({ children }: { children: React.ReactNode }) {
  return <div className="h-full overflow-y-auto">{children}</div>;
}
