import "server-only";
import { randomBytes } from "node:crypto";
import { apiConfigured, publicClient, sha256, SIGNED_IN } from "@/lib/api/auth";
import { siteUrl } from "@/lib/site-url";

// Sign-in for the MCP server: OAuth 2.1 with PKCE, for apps without a secret
// that register themselves (RFC 7591). The rules are in migration 0037.

const HOUR = 3600;
const secret = (prefix = "") => prefix + randomBytes(32).toString("base64url");
export const newCode = () => {
  const code = secret();
  return { code, hash: sha256(code) };
};

const scopes = (write: boolean) => (write ? "read write" : "read");

const answer = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const refuse = (error: string, description: string, status = 400) =>
  answer({ error, error_description: description }, status);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** What the database said no to, for the app that asked. */
function failed(error: { code?: string; message: string }) {
  if (error.code === "PGRST202") return refuse("temporarily_unavailable", "Signing in isn't set up on this server yet.", 503);
  console.error("oauth:", error.message);
  return refuse("server_error", "Something went wrong.", 500);
}

/** Without the key that signs database sessions there is nothing to sign in to. */
const off = () => (apiConfigured() ? null : new Response("Not found", { status: 404 }));

export const mcpUrl = (origin: string) => `${origin}/api/mcp`;
export const resourceMetadataUrl = (origin: string) => `${origin}/.well-known/oauth-protected-resource/api/mcp`;

export async function resourceMetadata() {
  const origin = await siteUrl();
  return (
    off() ??
    Response.json({
      resource: mcpUrl(origin),
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
      scopes_supported: ["read", "write"],
    })
  );
}

export async function serverMetadata() {
  const origin = await siteUrl();
  return (
    off() ??
    Response.json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      revocation_endpoint: `${origin}/api/oauth/revoke`,
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: ["read", "write"],
      authorization_response_iss_parameter_supported: true,
    })
  );
}

export async function register(request: Request) {
  const body = (await request.json().catch(() => null)) as { client_name?: unknown; redirect_uris?: unknown } | null;
  const uris = body?.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || !uris.every((u) => typeof u === "string"))
    return refuse("invalid_redirect_uri", "redirect_uris must list 1 to 10 addresses.");
  const name = typeof body?.client_name === "string" ? body.client_name.slice(0, 200) : "";
  const { data, error } = await publicClient().rpc("oauth_register", { p_name: name, p_redirects: uris });
  if (error?.code === "P0001")
    return /too many/i.test(error.message)
      ? refuse("temporarily_unavailable", "Too many new apps right now. Try again in an hour.", 429)
      : refuse("invalid_redirect_uri", "Addresses must use https, or http on localhost.");
  if (error) return failed(error);
  return answer(
    {
      client_id: data,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name || "An app",
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "read write",
    },
    201,
  );
}

const fields = async (request: Request) => {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/x-www-form-urlencoded")) return null;
  return new URLSearchParams(await request.text());
};

export async function token(request: Request) {
  const form = await fields(request);
  if (!form) return refuse("invalid_request", "Send the fields as application/x-www-form-urlencoded.");
  const client = form.get("client_id") ?? "";
  if (!UUID.test(client)) return refuse("invalid_client", "client_id is missing or unknown.", 401);
  const resource = form.get("resource");
  if (resource && !sameResource(resource, await siteUrl()))
    return refuse("invalid_target", "Tokens are only for this app's MCP server.");

  const access = secret(SIGNED_IN);
  const refresh = secret("grtm-rt_");
  const made = { p_client: client, p_access: sha256(access), p_refresh: sha256(refresh) };
  const db = publicClient();
  const type = form.get("grant_type");
  let result;
  if (type === "authorization_code")
    result = await db.rpc("oauth_exchange", {
      ...made,
      p_code_hash: sha256(form.get("code") ?? ""),
      p_redirect: form.get("redirect_uri") ?? "",
      p_verifier: form.get("code_verifier") ?? "",
    });
  else if (type === "refresh_token")
    result = await db.rpc("oauth_refresh", { ...made, p_hash: sha256(form.get("refresh_token") ?? "") });
  else return refuse("unsupported_grant_type", "Use authorization_code or refresh_token.");

  if (result.error) return failed(result.error);
  const found = result.data[0];
  if (!found) return refuse("invalid_grant", "This sign-in has ended or was already used. Connect again.");
  return answer({
    access_token: access,
    token_type: "Bearer",
    expires_in: HOUR,
    refresh_token: refresh,
    scope: scopes(found.can_write),
  });
}

/** Says yes to anything, as RFC 7009 asks. */
export async function revoke(request: Request) {
  const given = (await fields(request))?.get("token");
  if (!given) return refuse("invalid_request", "token is missing.");
  const { error } = await publicClient().rpc("oauth_revoke", { p_hash: sha256(given) });
  return error ? failed(error) : new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
}

const sameResource = (resource: string, origin: string) => {
  const clean = resource.replace(/\/+$/, "").toLowerCase();
  // Some clients send the server's address without the path.
  return clean === mcpUrl(origin).toLowerCase() || clean === origin.toLowerCase();
};

export type AuthorizeRequest = {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  state: string;
  /** The app only asked to read. */
  readOnly: boolean;
};
/** The request an app sent someone here with, or what's wrong with it. */
export function readAuthorize(q: URLSearchParams, origin: string): AuthorizeRequest | string {
  const get = (k: string) => q.get(k) ?? "";
  if (!UUID.test(get("client_id")) || !get("redirect_uri")) return "The app didn't say who it is.";
  if (get("response_type") !== "code") return "The app asked for a kind of sign-in that isn't supported.";
  if (get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(get("code_challenge")))
    return "The app didn't protect its request (PKCE with S256 is needed).";
  if (q.get("resource") && !sameResource(get("resource"), origin)) return "The app asked for access to something else.";
  if (get("state").length > 2000) return "The request is too long.";
  const scope = get("scope").split(/\s+/).filter(Boolean);
  return {
    client_id: get("client_id"),
    redirect_uri: get("redirect_uri"),
    code_challenge: get("code_challenge"),
    state: get("state"),
    readOnly: scope.includes("read") && !scope.includes("write"),
  };
}

/** Back to the app, with the answer. */
export function backTo(request: AuthorizeRequest, origin: string, answer: Record<string, string>) {
  const url = new URL(request.redirect_uri);
  for (const [k, v] of Object.entries({ ...answer, ...(request.state && { state: request.state }), iss: origin }))
    url.searchParams.set(k, v);
  return url.toString();
}
