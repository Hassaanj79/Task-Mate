import { token } from "@/lib/api/oauth";

export const POST = (request: Request) => token(request);
