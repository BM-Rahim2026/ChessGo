import { Chess, type Move } from "chess.js";

/**
 * Small chess engine for "play against the computer" (kids' levels, runs on the server).
 * Alpha-beta search with material + piece-square tables. Levels:
 *  1 Pionek  – random moves, grabs free material sometimes
 *  2 Skoczek – 1 ply, plenty of randomness
 *  3 Goniec  – 2 ply, a little randomness
 *  4 Wieża   – 3 ply
 *  5 Hetman  – 3 ply + capture search (quiescence)
 */

export const AI_LEVELS = [1, 2, 3, 4, 5] as const;
export type AiLevel = (typeof AI_LEVELS)[number];

const VALUE: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

// Piece-square tables from White's point of view, a8..h8 first row (index 0 = a8).
const PST: Record<string, number[]> = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
};

const MATE = 100000;

/** Static evaluation from the side to move's point of view. */
function evaluate(chess: Chess): number {
  let score = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p) continue;
      const idx = p.color === "w" ? r * 8 + f : (7 - r) * 8 + f;
      const v = VALUE[p.type] + PST[p.type][idx];
      score += p.color === "w" ? v : -v;
    }
  }
  return chess.turn() === "w" ? score : -score;
}

/** Captures and promotions first (most valuable victim), then the rest. */
function ordered(moves: Move[]) {
  const key = (m: Move) => (m.captured ? 10 * VALUE[m.captured] - VALUE[m.piece] : 0) + (m.promotion ? 800 : 0) + (m.san.includes("+") ? 50 : 0);
  return moves.sort((a, b) => key(b) - key(a));
}

type Ctx = { nodes: number; maxNodes: number; quiesce: boolean; deadline: number };

function quiescence(chess: Chess, alpha: number, beta: number, ctx: Ctx, depth = 0): number {
  ctx.nodes++;
  const stand = evaluate(chess);
  if (stand >= beta) return beta;
  if (stand > alpha) alpha = stand;
  if (depth >= 3 || ctx.nodes > ctx.maxNodes || Date.now() > ctx.deadline) return alpha;
  for (const m of ordered(chess.moves({ verbose: true }).filter((x) => x.captured || x.promotion))) {
    chess.move(m);
    const score = -quiescence(chess, -beta, -alpha, ctx, depth + 1);
    chess.undo();
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function search(chess: Chess, depth: number, alpha: number, beta: number, ply: number, ctx: Ctx): number {
  ctx.nodes++;
  if (depth === 0) {
    if (chess.isCheckmate()) return -MATE + ply;
    return ctx.quiesce ? quiescence(chess, alpha, beta, ctx) : evaluate(chess);
  }
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return chess.inCheck() ? -MATE + ply : 0; // mate (prefer faster ones) or stalemate
  if (chess.isInsufficientMaterial()) return 0;
  for (const m of ordered(moves)) {
    chess.move(m);
    const score = -search(chess, depth - 1, -beta, -alpha, ply + 1, ctx);
    chess.undo();
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
    if (ctx.nodes > ctx.maxNodes || Date.now() > ctx.deadline) break;
  }
  return alpha;
}

/** Best move (UCI) for the side to move. `random` lets tests make it deterministic. */
export function aiMove(fen: string, level: AiLevel, random: () => number = Math.random): string | null {
  const chess = new Chess(fen);
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return null;
  const uci = (m: Move) => m.from + m.to + (m.promotion ?? "");

  if (level === 1) {
    // Mostly random; sometimes takes a free piece or gives mate.
    const mate = moves.find((m) => m.san.endsWith("#"));
    if (mate && random() < 0.5) return uci(mate);
    const captures = moves.filter((m) => m.captured);
    if (captures.length && random() < 0.35) return uci(captures[Math.floor(random() * captures.length)]);
    return uci(moves[Math.floor(random() * moves.length)]);
  }

  const depth = level === 2 ? 1 : level === 3 ? 2 : 3;
  const noise = level === 2 ? 120 : level === 3 ? 30 : 0; // centipawns of randomness: weaker levels blunder sometimes
  // Hard time limit so a move never takes long (server request).
  const ctx: Ctx = { nodes: 0, maxNodes: 150000, quiesce: level === 5, deadline: Date.now() + (level === 5 ? 1500 : 1000) };
  let best: Move | null = null;
  let bestScore = -Infinity;
  for (const m of ordered(moves)) {
    chess.move(m);
    // Without noise we can narrow the window with the best score so far (much faster).
    const alpha = noise ? -MATE - 1 : Math.max(-MATE - 1, bestScore);
    let score = -search(chess, depth - 1, -MATE - 1, -alpha, 1, ctx);
    chess.undo();
    if (noise) score += (random() - 0.5) * 2 * noise;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best ? uci(best) : uci(moves[0]);
}
