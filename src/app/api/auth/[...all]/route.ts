import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth";

const handler = toNextJsHandler(auth);

export const GET = handler.GET;

// Sign-up/sign-in must go through the server actions (workspace + owner, and the actions' rate limits; the raw sign-in
// endpoint would bypass the failure limiter). No UI changes passwords, and the raw endpoint would let a demo visitor lock
// everyone out of the shared demo owner.
const BLOCKED = ["/api/auth/sign-up", "/api/auth/sign-in", "/api/auth/change-password"];

export async function POST(req: Request) {
  const path = new URL(req.url).pathname;
  if (BLOCKED.some((b) => path.startsWith(b))) return new Response(null, { status: 404 });
  return handler.POST(req);
}
