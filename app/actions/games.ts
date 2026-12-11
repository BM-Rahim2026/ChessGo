"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { portalContext } from "@/lib/portal";
import { AI_LEVELS, type AiLevel } from "@/lib/games/engine";
import { MAX_OPEN_GAMES, finish, playMove, startAiGame, view, withPlayers, type GameView, type MoveError } from "@/lib/games/service";

async function me() {
  const { student, club } = await portalContext();
  if (!student) redirect("/portal");
  return { student, clubId: club.id };
}

const openCount = (studentId: string) =>
  db.game.count({ where: { status: { in: ["pending", "active"] }, OR: [{ whiteId: studentId }, { blackId: studentId }] } });

const color = (v: FormDataEntryValue | null): "w" | "b" => (v === "w" ? "w" : v === "b" ? "b" : Math.random() < 0.5 ? "w" : "b");

export async function newAiGame(fd: FormData) {
  const { student, clubId } = await me();
  const level = Number(fd.get("level")) as AiLevel;
  if (!AI_LEVELS.includes(level)) redirect("/portal/play");
  if ((await openCount(student.id)) >= MAX_OPEN_GAMES) redirect("/portal/play?err=limit");
  const g = await startAiGame(clubId, student.id, level, color(fd.get("color")));
  redirect(`/portal/play/${g.id}`);
}

export async function challenge(fd: FormData) {
  const { student, clubId } = await me();
  const opp = await db.student.findFirst({ where: { id: String(fd.get("opponentId")), clubId, status: "active", userId: { not: null }, NOT: { id: student.id } } });
  if (!opp) redirect("/portal/play?err=opponent");
  if ((await openCount(student.id)) >= MAX_OPEN_GAMES) redirect("/portal/play?err=limit");
  const dup = await db.game.findFirst({ where: { status: "pending", OR: [{ whiteId: student.id, blackId: opp.id }, { whiteId: opp.id, blackId: student.id }] } });
  if (dup) redirect("/portal/play?err=pending");
  const c = color(fd.get("color"));
  await db.game.create({
    data: { clubId, mode: "pvp", createdById: student.id, status: "pending", ...(c === "w" ? { whiteId: student.id, blackId: opp.id } : { whiteId: opp.id, blackId: student.id }) },
  });
  redirect("/portal/play?sent=1");
}

/** Accept or decline a challenge, or cancel one you sent. */
export async function answer(fd: FormData) {
  const { student } = await me();
  const g = await db.game.findFirst({ where: { id: String(fd.get("id")), status: "pending", OR: [{ whiteId: student.id }, { blackId: student.id }] } });
  if (!g) redirect("/portal/play");
  const op = String(fd.get("op"));
  if (op === "cancel" && g.createdById === student.id) await db.game.update({ where: { id: g.id }, data: { status: "cancelled" } });
  else if (op === "decline" && g.createdById !== student.id) await db.game.update({ where: { id: g.id }, data: { status: "declined" } });
  else if (op === "accept" && g.createdById !== student.id) {
    await db.game.update({ where: { id: g.id }, data: { status: "active" } });
    redirect(`/portal/play/${g.id}`);
  }
  revalidatePath("/portal/play");
  redirect("/portal/play");
}

export type MoveResult = { ok: true; game: GameView } | { ok: false; error: MoveError; game: GameView | null };

async function load(id: string, studentId: string) {
  const g = await db.game.findFirst({ where: { id, OR: [{ whiteId: studentId }, { blackId: studentId }] }, include: withPlayers });
  return g;
}

export async function move(id: string, uci: string, ply: number, aiName: string): Promise<MoveResult> {
  const { student } = await me();
  const r = await playMove(String(id), student.id, String(uci), Number(ply));
  const g = await load(String(id), student.id);
  if (!r.ok) return { ok: false, error: r.error, game: g ? view(g, student.id, aiName) : null };
  return { ok: true, game: view(g!, student.id, aiName) };
}

export async function resign(id: string, aiName: string): Promise<GameView | null> {
  const { student } = await me();
  const g = await db.game.findFirst({ where: { id, status: "active", OR: [{ whiteId: student.id }, { blackId: student.id }] } });
  if (g) await finish(g, g.whiteId === student.id ? "0-1" : "1-0", "resign");
  const out = await load(id, student.id);
  return out ? view(out, student.id, aiName) : null;
}

/** Offer a draw, or accept / decline the opponent's offer (games with a classmate). */
export async function draw(id: string, op: "offer" | "accept" | "decline", aiName: string): Promise<GameView | null> {
  const { student } = await me();
  const g = await db.game.findFirst({ where: { id, status: "active", mode: "pvp", OR: [{ whiteId: student.id }, { blackId: student.id }] } });
  if (g) {
    if (op === "offer" && !g.drawOfferBy) await db.game.update({ where: { id }, data: { drawOfferBy: student.id } });
    else if (op === "accept" && g.drawOfferBy && g.drawOfferBy !== student.id) await finish(g, "1/2-1/2", "agreement");
    else if (op === "decline" && g.drawOfferBy && g.drawOfferBy !== student.id) await db.game.update({ where: { id }, data: { drawOfferBy: null } });
  }
  const out = await load(id, student.id);
  return out ? view(out, student.id, aiName) : null;
}
