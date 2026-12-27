import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LogoMark } from "@/components/brand/logo";
import { PublicForm } from "@/components/forms/public-form";
import { APP_NAME, BRAND } from "@/lib/brand";
import { createClient } from "@/lib/supabase/server";
import type { ShownForm } from "@/lib/forms/types";

// The page people get from a form's link. It needs no account; the database
// hands out only what the page shows (get_form in migration 0040).
type Props = { params: Promise<{ token: string }> };

async function load(token: string): Promise<ShownForm> {
  const { data, error } = await (await createClient()).rpc("get_form", { p_token: token });
  if (error) throw new Error(`get_form: ${error.message}`);
  return data;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const form = await load((await params).token);
  return { title: "title" in form ? form.title : APP_NAME, robots: { index: false } };
}

export default async function FormPage({ params }: Props) {
  const { token } = await params;
  const form = await load(token);
  if (form.state === "signin") redirect(`/login?redirect=${encodeURIComponent(`/f/${token}`)}`);
  return (
    <main className="min-h-dvh px-4 py-8 sm:py-14">
      <div className="relative mx-auto max-w-2xl rounded-2xl border border-t-4 border-t-primary bg-card p-5 shadow-sm sm:p-9">
        {form.state === "open" ? (
          <PublicForm token={token} form={form} />
        ) : (
          <div className="space-y-2 py-10 text-center">
            <h1 className="text-xl font-semibold tracking-[-0.02em]">
              {form.state === "closed" ? form.title : "This form isn't available"}
            </h1>
            <p className="text-muted-foreground">
              {form.state === "closed"
                ? "This form isn't taking answers right now."
                : "The link may be wrong, or the form was removed."}
            </p>
          </div>
        )}
      </div>
      <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        <LogoMark className="size-4" /> {BRAND}
      </p>
    </main>
  );
}
