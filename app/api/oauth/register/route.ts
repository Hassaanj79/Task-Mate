import { register } from "@/lib/api/oauth";

export const POST = (request: Request) => register(request);
