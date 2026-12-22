import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { unreadCount } from "@/lib/notify";

export const dynamic = "force-dynamic";

/** Unread notification count for the bell. */
export async function GET() {
  const u = await currentUser();
  if (!u) return NextResponse.json({ count: 0 }, { status: 401 });
  return NextResponse.json({ count: await unreadCount(u.id) }, { headers: { "cache-control": "no-store" } });
}
