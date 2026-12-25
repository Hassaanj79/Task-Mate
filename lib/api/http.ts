import { z } from "zod";
import type { ApiContext } from "@/lib/api/auth";
import { invalid } from "@/lib/api/errors";

function check<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue.path.join(".");
  throw invalid(where ? `${where}: ${issue.message}` : issue.message);
}

export async function body<S extends z.ZodType>(request: Request, schema: S): Promise<z.output<S>> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    throw invalid("The body must be JSON.");
  }
  return check(schema, json);
}

export const query = <S extends z.ZodType>(request: Request, schema: S) =>
  check(schema, Object.fromEntries(new URL(request.url).searchParams));

export type Handler = (ctx: ApiContext, request: Request, id: string) => Promise<unknown>;
export type Routes = Record<string, Partial<Record<string, Handler>>>;
