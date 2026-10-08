import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth";

const handler = toNextJsHandler(auth);

export const GET = handler.GET;

// Sign-up must go through the signUp action (workspace + owner + rate limit); the raw endpoint would create orphan users.
export async function POST(req: Request) {
  if (new URL(req.url).pathname.startsWith("/api/auth/sign-up")) return new Response(null, { status: 404 });
  return handler.POST(req);
}
