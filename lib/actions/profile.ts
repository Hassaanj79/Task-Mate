"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";

export async function updateProfile(formData: FormData) {
  const user = await requireUser();
  const fullName = String(formData.get("full_name") ?? "").trim();
  if (!fullName) return { error: "Name is required." };

  const str = (k: string) => {
    const v = String(formData.get(k) ?? "").trim();
    return v === "" ? null : v;
  };

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({
      full_name: fullName,
      phone: str("phone"),
      job_title: str("job_title"),
      bio: str("bio"),
      timezone: str("timezone"),
    })
    .eq("id", user.id);

  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { error: null };
}

export async function setAvatar(avatarUrl: string | null) {
  const user = await requireUser();
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ avatar_url: avatarUrl })
    .eq("id", user.id);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { error: null };
}

const emailChoices = z.strictObject({
  email_notifications: z.boolean(),
  email_off: z.array(z.enum(["assigned", "mentions", "comments", "updates", "messages"])).optional(),
  push_off: z.array(z.enum(["assigned", "mentions", "messages", "reactions", "updates"])).optional(),
  email_when: z.enum(["any", "work", "off"]).optional(),
  work_days: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one day.").max(7).optional(),
  work_start: z.string().regex(/^\d\d:\d\d$/).optional(),
  work_end: z.string().regex(/^\d\d:\d\d$/).optional(),
  timezone: z.string().max(100).optional(),
});
export type EmailSettings = z.infer<typeof emailChoices>;

export async function saveEmailSettings(input: EmailSettings) {
  const user = await requireUser();
  const choices = emailChoices.safeParse(input);
  if (!choices.success) return { error: choices.error.issues[0].message };
  if (choices.data.work_start && choices.data.work_start === choices.data.work_end)
    return { error: "The start and the end can't be the same." };
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update(choices.data).eq("id", user.id);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { error: null };
}
