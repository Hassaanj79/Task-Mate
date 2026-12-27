import { ChatSettings } from "@/components/chat/chat-settings";
import { SettingsLayout } from "@/components/settings/settings-layout";

export default function ChatSettingsPage() {
  return (
    <SettingsLayout>
      <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
        <ChatSettings />
      </div>
    </SettingsLayout>
  );
}
