import { EmailSettingsForm } from "@/components/settings/email-settings";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { getProfile } from "@/lib/auth";

export default async function NotificationSettingsPage() {
  const profile = await getProfile();
  if (!profile) return null;
  return (
    <SettingsLayout>
      <div className="mx-auto max-w-3xl px-8 py-8">
        <EmailSettingsForm profile={profile} />
      </div>
    </SettingsLayout>
  );
}
