import "server-only";
import { Chess } from "chess.js";
import type { Game, Student } from "@prisma/client";
import { db } from "../db";
import { dayKey } from "../format";
import { setXp } from "../gamification";
import { aiMove, type AiLevel } from "./engine";

/** XP for games. Computer games: XP for a win = level, counted for at most AI_XP_PER_DAY wins a day. */
export const GAME_XP = { pvpPlayed: 3, pvpWin: 5, pvpDraw: 1, aiPerLevelWin: 1, aiPerDay: 5 } as const;
export const MAX_OPEN_GAMES = 20;

type G = Game & { white?: Pick<Student, "firstName" | "lastName"> | null; black?: Pick<Student, "firstName" | "lastName"> | null };

export type GameView = {
  id: string; mode: string; status: string; fen: string; moves: string[]; turn: "w" | "b";
  white: string; black: string; you: "w" | "b" | null; aiLevel: number | null;
  result: string | null; reason: string | null; drawOfferBy: "w" | "b" | null; check: boolean; updatedAt: string;
};

export const shortName = (s: Pick<Student, "firstName" | "lastName"> | null | undefined) => (s ? `${s.firstName} ${s.lastName.charAt(0)}.` : "");

export function view(g: G, studentId: string | null, aiName: string): GameView {
  const chess = new Chess(g.fen);
  const you = studentId && g.whiteId === studentId ? "w" : studentId && g.blackId === studentId ? "b" : null;
  return {
    id: g.id, mode: g.mode, status: g.status, fen: g.fen, moves: g.moves ? g.moves.split(" ") : [], turn: chess.turn(),
    white: g.whiteId ? shortName(g.white) : aiName, black: g.blackId ? shortName(g.black) : aiName,
    you, aiLevel: g.aiLevel, result: g.result, reason: g.reason, check: chess.inCheck(),
    drawOfferBy: g.drawOfferBy ? (g.drawOfferBy === g.whiteId ? "w" : "b") : null, updatedAt: g.updatedAt.toISOString(),
  };
}

export const withPlayers = { white: { select: { firstName: true, lastName: true } }, black: { select: { firstName: true, lastName: true } } } as const;

/** Game over? Returns result and reason, or null. */
function ending(chess: Chess): { result: string; reason: string } | null {
  if (chess.isCheckmate()) return { result: chess.turn() === "w" ? "0-1" : "1-0", reason: "checkmate" };
  if (chess.isStalemate()) return { result: "1/2-1/2", reason: "stalemate" };
  if (chess.isInsufficientMaterial()) return { result: "1/2-1/2", reason: "material" };
  if (chess.isThreefoldRepetition()) return { result: "1/2-1/2", reason: "repetition" };
  if (chess.isDraw()) return { result: "1/2-1/2", reason: "fifty" };
  return null;
}

/** Rebuild the position from the move list (keeps repetition history for draw detection). */
function replay(moves: string) {
  const chess = new Chess();
  for (const u of moves.split(" ").filter(Boolean)) chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  return chess;
}

/** Finish a game and give XP. */
export async function finish(g: Game, result: string, reason: string) {
  const done = await db.game.update({ where: { id: g.id }, data: { status: "finished", result, reason, finishedAt: new Date(), drawOfferBy: null } });
  const win = (sid: string | null) => (sid === g.whiteId && result === "1-0") || (sid === g.blackId && result === "0-1");
  if (g.mode === "pvp") {
    for (const sid of [g.whiteId, g.blackId]) {
      if (!sid) continue;
      // A game must have a few moves to count (no XP for instant resignations).
      const plies = g.moves ? g.moves.split(" ").length : 0;
      const amount = plies < 6 ? 0 : GAME_XP.pvpPlayed + (win(sid) ? GAME_XP.pvpWin : result === "1/2-1/2" ? GAME_XP.pvpDraw : 0);
      if (amount) await setXp({ clubId: g.clubId, studentId: sid, sourceKey: `game:${g.id}`, amount, reason: "game", note: "partia z kolegą" });
    }
  } else {
    const sid = g.whiteId ?? g.blackId;
    if (sid && win(sid) && g.aiLevel) {
      const since = new Date(`${dayKey()}T00:00:00Z`);
      const today = await db.xpEvent.count({ where: { studentId: sid, reason: "game", sourceKey: { startsWith: "ai:" }, createdAt: { gte: since } } });
      if (today < GAME_XP.aiPerDay) {
        await setXp({ clubId: g.clubId, studentId: sid, sourceKey: `ai:${g.id}`, amount: g.aiLevel * GAME_XP.aiPerLevelWin, reason: "game", note: `wygrana z komputerem (poziom ${g.aiLevel})` });
      }
    }
  }
  return done;
}

/** Computer plays if it is its turn. */
async function aiReply(g: Game) {
  if (g.mode !== "ai" || g.status !== "active") return g;
  const chess = replay(g.moves);
  const aiColor = g.whiteId ? "b" : "w";
  if (chess.turn() !== aiColor) return g;
  const uci = aiMove(chess.fen(), (g.aiLevel ?? 1) as AiLevel);
  if (!uci) return g;
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const moves = (g.moves ? g.moves + " " : "") + uci;
  let next = await db.game.update({ where: { id: g.id }, data: { moves, fen: chess.fen() } });
  const end = ending(chess);
  if (end) next = await finish(next, end.result, end.reason);
  return next;
}

/** Start a game against the computer. */
export async function startAiGame(clubId: string, studentId: string, level: AiLevel, color: "w" | "b") {
  const g = await db.game.create({
    data: { clubId, mode: "ai", aiLevel: level, createdById: studentId, status: "active", ...(color === "w" ? { whiteId: studentId } : { blackId: studentId }) },
  });
  return aiReply(g); // computer moves first when it has White
}

export type MoveError = "not_your_turn" | "illegal" | "not_active" | "out_of_sync";

/** A student's move. `ply` = number of moves the client had (rejects double clicks / stale boards). */
export async function playMove(gameId: string, studentId: string, uci: string, ply: number): Promise<{ ok: true; game: Game } | { ok: false; error: MoveError }> {
  const g = await db.game.findUnique({ where: { id: gameId } });
  if (!g || g.status !== "active") return { ok: false, error: "not_active" };
  const color = g.whiteId === studentId ? "w" : g.blackId === studentId ? "b" : null;
  if (!color) return { ok: false, error: "not_your_turn" };
  const chess = replay(g.moves);
  const count = g.moves ? g.moves.split(" ").length : 0;
  if (ply !== count) return { ok: false, error: "out_of_sync" };
  if (chess.turn() !== color) return { ok: false, error: "not_your_turn" };
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return { ok: false, error: "illegal" };
  try {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? "q" });
  } catch {
    return { ok: false, error: "illegal" };
  }
  const last = chess.history({ verbose: true }).at(-1)!;
  const stored = last.from + last.to + (last.promotion ?? "");
  // Only update if nobody else moved meanwhile (same move count).
  const upd = await db.game.updateMany({
    where: { id: g.id, moves: g.moves, status: "active" },
    data: { moves: (g.moves ? g.moves + " " : "") + stored, fen: chess.fen(), drawOfferBy: null },
  });
  if (upd.count === 0) return { ok: false, error: "out_of_sync" };
  let next = (await db.game.findUnique({ where: { id: g.id } }))!;
  const end = ending(chess);
  if (end) next = await finish(next, end.result, end.reason);
  else next = await aiReply(next);
  return { ok: true, game: next };
}
