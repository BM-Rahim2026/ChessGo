"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { portalContext } from "@/lib/portal";
import { currentUser, requireStaff } from "@/lib/auth";
import { AI_LEVELS, type AiLevel } from "@/lib/games/engine";
import { MAX_OPEN_GAMES, colorOf, finish, meId, mineWhere, playMove, startAiGame, view, withPlayers, type GameView, type Me, type MoveError } from "@/lib/games/service";
import { notifyUser } from "@/lib/notify";

async function me() {
  const { student, club } = await portalContext();
  if (!student) redirect("/portal");
  return { student, club, clubId: club.id };
}

/** The player behind the request: a student, or a staff member of the club. */
async function player(): Promise<Me & { clubId: string }> {
  const u = await currentUser();
  if (u?.clubId && (u.role === "club_admin" || u.role === "coach")) return { userId: u.id, clubId: u.clubId };
  const { student, club } = await me();
  return { studentId: student.id, clubId: club.id };
}

const openCount = (who: Me) => db.game.count({ where: { status: { in: ["pending", "active"] }, ...mineWhere(who) } });

const color = (v: FormDataEntryValue | null): "w" | "b" => (v === "w" ? "w" : v === "b" ? "b" : Math.random() < 0.5 ? "w" : "b");

export async function newAiGame(fd: FormData) {
  const { student, clubId } = await me();
  const level = Number(fd.get("level")) as AiLevel;
  if (!AI_LEVELS.includes(level)) redirect("/portal/play");
  if ((await openCount({ studentId: student.id })) >= MAX_OPEN_GAMES) redirect("/portal/play?err=limit");
  const g = await startAiGame(clubId, { studentId: student.id }, level, color(fd.get("color")));
  redirect(`/portal/play/${g.id}`);
}

export async function challenge(fd: FormData) {
  const { student, clubId } = await me();
  const opp = await db.student.findFirst({ where: { id: String(fd.get("opponentId")), clubId, status: "active", userId: { not: null }, NOT: { id: student.id } } });
  if (!opp) redirect("/portal/play?err=opponent");
  if ((await openCount({ studentId: student.id })) >= MAX_OPEN_GAMES) redirect("/portal/play?err=limit");
  const dup = await db.game.findFirst({ where: { status: "pending", OR: [{ whiteId: student.id, blackId: opp.id }, { whiteId: opp.id, blackId: student.id }] } });
  if (dup) redirect("/portal/play?err=pending");
  const c = color(fd.get("color"));
  await db.game.create({
    data: { clubId, mode: "pvp", createdById: student.id, status: "pending", ...(c === "w" ? { whiteId: student.id, blackId: opp.id } : { whiteId: opp.id, blackId: student.id }) },
  });
  await notifyUser(clubId, opp.userId, { kind: "game", title: `${student.firstName} ${student.lastName.charAt(0)}. wyzywa Cię na partię!`, body: "Przyjmij lub odrzuć wyzwanie w zakładce Graj.", href: "/portal/play" });
  redirect("/portal/play?sent=1");
}

/** Tell whoever sent a challenge (a student or a coach) how it was answered. */
async function notifyCreator(g: { clubId: string; createdById: string | null; id: string }, title: string, gameId: string | null) {
  if (!g.createdById) return;
  const st = await db.student.findUnique({ where: { id: g.createdById }, select: { userId: true } });
  const userId = st ? st.userId : g.createdById; // createdById is a student id, or a staff user id
  const href = gameId ? (st ? `/portal/play/${gameId}` : `/admin/games/${gameId}`) : st ? "/portal/play" : "/admin/games/play";
  await notifyUser(g.clubId, userId, { kind: "game", title, href });
}

/** Accept or decline a challenge, or cancel one you sent. */
export async function answer(fd: FormData) {
  const { student } = await me();
  const g = await db.game.findFirst({ where: { id: String(fd.get("id")), status: "pending", OR: [{ whiteId: student.id }, { blackId: student.id }] } });
  if (!g) redirect("/portal/play");
  const op = String(fd.get("op"));
  if (op === "cancel" && g.createdById === student.id) await db.game.update({ where: { id: g.id }, data: { status: "cancelled" } });
  else if (op === "decline" && g.createdById !== student.id) {
    await db.game.update({ where: { id: g.id }, data: { status: "declined" } });
    await notifyCreator(g, `${student.firstName} ${student.lastName.charAt(0)}. odrzucił(a) wyzwanie.`, null);
  } else if (op === "accept" && g.createdById !== student.id) {
    await db.game.update({ where: { id: g.id }, data: { status: "active" } });
    await notifyCreator(g, `${student.firstName} ${student.lastName.charAt(0)}. przyjął(ęła) wyzwanie — graj!`, g.id);
    redirect(`/portal/play/${g.id}`);
  }
  revalidatePath("/portal/play");
  redirect("/portal/play");
}

export type MoveResult = { ok: true; game: GameView } | { ok: false; error: MoveError; game: GameView | null };

const load = (id: string, who: Me) => db.game.findFirst({ where: { id, ...mineWhere(who) }, include: withPlayers });

export async function move(id: string, uci: string, ply: number, aiName: string): Promise<MoveResult> {
  const who = await player();
  const r = await playMove(String(id), who, String(uci), Number(ply));
  const g = await load(String(id), who);
  if (!r.ok) return { ok: false, error: r.error, game: g ? view(g, who, aiName) : null };
  return { ok: true, game: view(g!, who, aiName) };
}

export async function resign(id: string, aiName: string): Promise<GameView | null> {
  const who = await player();
  const g = await db.game.findFirst({ where: { id, status: "active", ...mineWhere(who) } });
  if (g) await finish(g, colorOf(g, who) === "w" ? "0-1" : "1-0", "resign");
  const out = await load(id, who);
  return out ? view(out, who, aiName) : null;
}

/** Offer a draw, or accept / decline the opponent's offer (games with a classmate). */
export async function draw(id: string, op: "offer" | "accept" | "decline", aiName: string): Promise<GameView | null> {
  const who = await player();
  const mine = meId(who);
  const g = await db.game.findFirst({ where: { id, status: "active", mode: "pvp", ...mineWhere(who) } });
  if (g) {
    if (op === "offer" && !g.drawOfferBy) await db.game.update({ where: { id }, data: { drawOfferBy: mine } });
    else if (op === "accept" && g.drawOfferBy && g.drawOfferBy !== mine) await finish(g, "1/2-1/2", "agreement");
    else if (op === "decline" && g.drawOfferBy && g.drawOfferBy !== mine) await db.game.update({ where: { id }, data: { drawOfferBy: null } });
  }
  const out = await load(id, who);
  return out ? view(out, who, aiName) : null;
}

// ---- Staff (club admin / coach) ----

const STAFF_BASE = "/admin/games/play";

/** Staff: play the computer. */
export async function staffAiGame(fd: FormData) {
  const { user, clubId } = await requireStaff();
  const level = Number(fd.get("level")) as AiLevel;
  if (!AI_LEVELS.includes(level)) redirect(STAFF_BASE);
  if ((await openCount({ userId: user.id })) >= MAX_OPEN_GAMES) redirect(`${STAFF_BASE}?err=limit`);
  const g = await startAiGame(clubId, { userId: user.id }, level, color(fd.get("color")));
  redirect(`/admin/games/${g.id}`);
}

const activeStudent = (clubId: string, id: FormDataEntryValue | null) =>
  db.student.findFirst({ where: { id: String(id ?? ""), clubId, status: "active" } });

/** Staff: challenge a student (the student accepts in their portal). */
export async function staffChallenge(fd: FormData) {
  const { user, clubId } = await requireStaff();
  const opp = await activeStudent(clubId, fd.get("studentId"));
  if (!opp?.userId) redirect(`${STAFF_BASE}?err=opponent`);
  if ((await openCount({ userId: user.id })) >= MAX_OPEN_GAMES) redirect(`${STAFF_BASE}?err=limit`);
  const c = color(fd.get("color"));
  await db.game.create({
    data: { clubId, mode: "pvp", createdById: user.id, status: "pending", ...(c === "w" ? { whiteUserId: user.id, blackId: opp.id } : { whiteId: opp.id, blackUserId: user.id }) },
  });
  await notifyUser(clubId, opp.userId, { kind: "game", title: `Trener ${user.name} wyzywa Cię na partię!`, body: "Przyjmij lub odrzuć wyzwanie w zakładce Graj.", href: "/portal/play" });
  redirect(`${STAFF_BASE}?sent=1`);
}

/** Staff: start a game between two students (no acceptance needed; both see it in "Graj"). */
export async function staffPair(fd: FormData) {
  const { user, clubId } = await requireStaff();
  const [a, b] = await Promise.all([activeStudent(clubId, fd.get("whiteId")), activeStudent(clubId, fd.get("blackId"))]);
  if (!a?.userId || !b?.userId || a.id === b.id) redirect(`${STAFF_BASE}?err=pair`);
  const g = await db.game.create({ data: { clubId, mode: "pvp", createdById: user.id, status: "active", whiteId: a.id, blackId: b.id } });
  for (const [me, opp] of [[a, b], [b, a]] as const) {
    await notifyUser(clubId, me.userId, { kind: "game", title: `Nowa partia od trenera: grasz z ${opp.firstName} ${opp.lastName.charAt(0)}.`, body: me.id === a.id ? "Grasz białymi — Twój ruch." : "Grasz czarnymi.", href: `/portal/play/${g.id}` });
  }
  redirect(`/admin/games/${g.id}`);
}

/** Staff: cancel a challenge or stop a game that has not finished. */
export async function staffCancel(fd: FormData) {
  const { clubId } = await requireStaff();
  const g = await db.game.findFirst({ where: { id: String(fd.get("id")), clubId, status: { in: ["pending", "active"] } } });
  if (g) await db.game.update({ where: { id: g.id }, data: { status: "cancelled", finishedAt: new Date() } });
  revalidatePath("/admin/games");
  redirect(String(fd.get("back") ?? "") === "list" ? "/admin/games" : STAFF_BASE);
}
