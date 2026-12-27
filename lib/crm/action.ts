import "server-only";
import type { z } from "zod";
import type { ApiContext } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import { crmSession } from "@/lib/crm/session";

// What the CRM's server actions share.

type Failed = { error: string };
export type Result<T = null> = Failed | { error: null; data: T };

export async function run<T>(orgSlug: string, work: (ctx: ApiContext) => Promise<T>): Promise<Result<T>> {
  const { ctx } = await crmSession(orgSlug);
  try {
    const data = await work(ctx);
    return { error: null, data };
  } catch (e) {
    if (!(e instanceof ApiError)) {
      console.error("crm:", e);
      return { error: "Something went wrong. Try again." };
    }
    return { error: e.code === "forbidden" ? "Only admins can do that." : e.message };
  }
}

export function check<S extends z.ZodType>(s: S, value: unknown): z.output<S> {
  const result = s.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = String(issue.path[0] ?? "").replace(/_/g, " ");
  throw new ApiError(400, "invalid_request", field ? `Check the ${field}: ${issue.message}` : issue.message);
}
