import { requireUser } from "@/lib/auth";
import { ResetPasswordForm } from "./reset-password-form";

// Reached from a reset or invite email, which signs the person in first.
export default async function ResetPasswordPage() {
  const user = await requireUser();
  return <ResetPasswordForm email={user.email ?? ""} />;
}
