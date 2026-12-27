import { revoke } from "@/lib/api/oauth";

export const POST = (request: Request) => revoke(request);
