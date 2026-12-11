import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { view, withPlayers } from "@/lib/games/service";

export const dynamic = "force-dynamic";

/** Current state of a game, for live updates (players and the club's staff). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  if (!u?.clubId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const g = await db.game.findFirst({ where: { id, clubId: u.clubId }, include: withPlayers });
  if (!g) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const student = u.role === "student" ? await db.student.findUnique({ where: { userId: u.id }, select: { id: true } }) : null;
  const isPlayer = student && (g.whiteId === student.id || g.blackId === student.id);
  if (!isPlayer && !["club_admin", "coach"].includes(u.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const ai = new URL(req.url).searchParams.get("ai") ?? "Komputer";
  return NextResponse.json(view(g, student ? { studentId: student.id } : { userId: u.id }, ai.slice(0, 40)), { headers: { "Cache-Control": "no-store" } });
}
