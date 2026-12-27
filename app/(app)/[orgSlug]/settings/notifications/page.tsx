import { EmailSettingsForm } from "@/components/settings/email-settings";
import { PushSettings } from "@/components/settings/push-settings";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { getProfile } from "@/lib/auth";

export default async function NotificationSettingsPage() {
  const profile = await getProfile();
  if (!profile) return null;
  return (
    <SettingsLayout>
      <div className="space-y-12">
        <PushSettings profile={profile} />
        <EmailSettingsForm profile={profile} />
      </div>
    </SettingsLayout>
  );
}
