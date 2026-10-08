import { NextResponse } from "next/server";
import { requireCtx } from "@/server/context";
import { AppError } from "@/server/errors";
import { list } from "@/server/services/notifications";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(list(await requireCtx()));
  } catch (e) {
    if (e instanceof AppError && e.code === "UNAUTHENTICATED") {
      return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: 401 });
    }
    console.error("[api/notifications] unexpected error:", e instanceof Error ? e.name : typeof e);
    return NextResponse.json({ error: { code: "INTERNAL", message: "Something went wrong. Please try again." } }, { status: 500 });
  }
}
