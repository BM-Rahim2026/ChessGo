/**
 * Builds data/lichess-puzzles.json from the Lichess puzzle database (CC0, database.lichess.org).
 *   curl -s https://database.lichess.org/lichess_db_puzzle.csv.zst | zstd -dc | npx tsx scripts/build-lichess-puzzles.ts
 * CSV: PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
 * FEN is the position before the opponent's move; Moves[0] is that move, the rest is the solution (UCI).
 * Output rows: [lichessId, startFen, solutionSan, rating, theme].
 */
import { createInterface } from "node:readline";
import { writeFileSync } from "node:fs";
import { Chess } from "chess.js";

const PER = 60; // puzzles per type and level
const BANDS = [400, 800, 1200, 1600, 2000];
const THEMES = ["mate1", "mate2", "mate3", "fork", "pin", "skewer", "xray", "double_check", "material", "promotion", "castling", "other"] as const;

function ourTheme(t: Set<string>): (typeof THEMES)[number] {
  if (t.has("mateIn1")) return "mate1";
  if (t.has("mateIn2")) return "mate2";
  if (t.has("mateIn3") || t.has("mateIn4") || t.has("mateIn5")) return "mate3";
  if (t.has("doubleCheck")) return "double_check";
  if (t.has("fork")) return "fork";
  if (t.has("pin")) return "pin";
  if (t.has("skewer")) return "skewer";
  if (t.has("xRayAttack")) return "xray";
  if (t.has("castling")) return "castling";
  if (t.has("promotion") || t.has("underPromotion")) return "promotion";
  if (t.has("hangingPiece") || t.has("trappedPiece")) return "material";
  return "other";
}

const count = new Map<string, number>();
const out: [string, string, string, number, string][] = [];
const need = THEMES.length * (BANDS.length - 1) * PER;
let lines = 0;

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (++lines === 1 && line.startsWith("PuzzleId")) return;
  if (lines > 4_000_000 || out.length >= need) { rl.close(); return; }
  const [id, fen, moves, ratingS, rdS, popS, playsS, themesS] = line.split(",");
  const rating = +ratingS;
  if (+rdS > 80 || +popS < 85 || +playsS < 500 || rating < BANDS[0] || rating >= BANDS.at(-1)!) return;
  const theme = ourTheme(new Set(themesS.split(" ")));
  const band = BANDS.findIndex((b, i) => rating >= b && rating < BANDS[i + 1]);
  const key = `${theme}:${band}`;
  if ((count.get(key) ?? 0) >= PER) return;
  try {
    const c = new Chess(fen);
    const uci = moves.split(" ");
    const mv = (u: string) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san;
    mv(uci[0]);
    const start = c.fen();
    const sol = uci.slice(1).map(mv);
    if (!sol.length) return;
    out.push([id, start, sol.join(" "), rating, theme]);
    count.set(key, (count.get(key) ?? 0) + 1);
  } catch { /* skip illegal rows */ }
});
rl.on("close", () => {
  out.sort((a, b) => a[3] - b[3]);
  writeFileSync("data/lichess-puzzles.json", JSON.stringify(out));
  const per: Record<string, number> = {};
  for (const r of out) per[r[4]] = (per[r[4]] ?? 0) + 1;
  console.error(`read ${lines} lines, kept ${out.length}`, per);
  process.exit(0);
});
