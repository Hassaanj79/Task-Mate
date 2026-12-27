import { Notice } from "@/components/reports/parts";
import { SettingsLayout } from "@/components/settings/settings-layout";

export default function ChatSettingsPage() {
  return (
    <SettingsLayout>
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
        <Notice>There&apos;s nothing to set up until team chat is ready.</Notice>
      </div>
    </SettingsLayout>
  );
}
