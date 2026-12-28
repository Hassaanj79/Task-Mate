/** An error whose message is meant for the API caller. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const invalid = (message: string) => new ApiError(400, "invalid_request", message);
export const notFound = (what: string) => new ApiError(404, "not_found", `${what} not found.`);

/** Turn a database error into one that's safe and useful to show. */
export function fromDb(error: { code?: string; message: string }): ApiError {
  // PostgREST rejected the token we signed: the secret is wrong.
  if (error.code?.startsWith("PGRST30")) {
    console.error("api: Supabase rejected the signed token. Check SUPABASE_JWT_SECRET.", error);
    return new ApiError(503, "not_configured", "The API isn't set up correctly on the server.");
  }
  if (error.code === "42501")
    return new ApiError(403, "forbidden", "The key's owner isn't allowed to do that.");
  if (["PGRST205", "PGRST204", "PGRST202", "PGRST200", "42703"].includes(error.code ?? ""))
    return new ApiError(503, "not_configured", "This needs a database update that hasn't been applied yet.");
  // Raised by our own database functions, for people to read.
  if (error.code === "P0001") return invalid(`${error.message.replace(/\.$/, "")}.`);
  if (error.code?.startsWith("22") || error.code?.startsWith("23")) return invalid(error.message);
  console.error("api: database error", error);
  return new ApiError(500, "internal_error", "Something went wrong.");
}
