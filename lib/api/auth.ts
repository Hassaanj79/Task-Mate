import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { ApiError, fromDb } from "@/lib/api/errors";

const PREFIX = "grtm_";
const TOKEN_SECONDS = 300;

type Via = "api" | "mcp";

export type ApiContext = {
  /** Runs as the key's creator, so row-level security applies. */
  db: SupabaseClient<Database>;
  /** RLS lets the creator see all their workspaces; a key covers only this one. */
  orgId: string;
  userId: string;
  canWrite: boolean;
  /** Public address of the app, for links to tasks. */
  origin: string;
};

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function generateApiKey() {
  const key = PREFIX + randomBytes(32).toString("base64url");
  return { key, hash: sha256(key), prefix: key.slice(0, PREFIX.length + 4) };
}

export function apiConfigured(): boolean {
  return Boolean(process.env.SUPABASE_JWT_SECRET);
}

// A short-lived Supabase session token for the key's creator. It never leaves
// the server.
function signToken(userId: string, secret: string, via: Via, keyId: string): string {
  const encode = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    sub: userId,
    role: "authenticated",
    aud: "authenticated",
    iat: now,
    exp: now + TOKEN_SECONDS,
    // For the CRM's change log (crm_via() in migration 0029).
    via,
    api_key: keyId,
  })}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

function client(token?: string) {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      ...(token && { global: { headers: { Authorization: `Bearer ${token}` } } }),
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}

export async function authenticate(
  request: Request,
  origin: string,
  via: Via = "api",
): Promise<ApiContext> {
  const bearer = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const key = request.headers.get("x-api-key")?.trim() || bearer;
  if (!key)
    throw new ApiError(401, "unauthorized", "Send an API key: Authorization: Bearer grtm_…");
  const unknown = new ApiError(401, "unauthorized", "This API key is not valid.");
  if (!key.startsWith(PREFIX)) throw unknown;

  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!secret)
    throw new ApiError(503, "not_configured", "The API isn't set up: SUPABASE_JWT_SECRET is missing.");

  const { data, error } = await client().rpc("resolve_api_key", { p_hash: sha256(key) });
  if (error) throw fromDb(error);
  const found = data?.[0];
  if (!found) throw unknown;

  return {
    db: client(signToken(found.user_id, secret, via, found.key_id)),
    orgId: found.org_id,
    userId: found.user_id,
    canWrite: found.can_write,
    origin,
  };
}

export function requireWrite(ctx: ApiContext) {
  if (!ctx.canWrite)
    throw new ApiError(403, "read_only_key", "This API key can only read.");
}
