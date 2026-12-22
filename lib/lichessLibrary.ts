import "server-only";
import rows from "@/data/lichess-puzzles.json";
import { db } from "./db";
import { isTheme, themeLabel } from "./puzzleThemes";

/**
 * A curated set of puzzles from the Lichess puzzle database (CC0 public domain), built by
 * scripts/build-lichess-puzzles.ts: popular, well-rated puzzles in every type and four levels.
 */
type Row = [id: string, fen: string, solution: string, rating: number, theme: string];
const LIB = rows as Row[];

export const LEVELS = [
  ["beginner", 400, 800, "Beginner (400–799)"],
  ["easy", 800, 1200, "Easy (800–1199)"],
  ["medium", 1200, 1600, "Intermediate (1200–1599)"],
  ["hard", 1600, 2000, "Advanced (1600–1999)"],
] as const;
export const libraryCount = () => LIB.length;

const pick = (theme: string, level: string) => {
  const lv = LEVELS.find(([k]) => k === level);
  return LIB.filter((r) => (theme === "any" || r[4] === theme) && (!lv || (r[3] >= lv[1] && r[3] < lv[2])));
};

/** Adds up to `count` random library puzzles to the club, skipping positions the club already has. */
export async function importLichess(clubId: string, theme: string, level: string, count: number, t: (s: string) => string) {
  if (theme !== "any" && !isTheme(theme)) return 0;
  const pool = pick(theme, level);
  const have = new Set((await db.puzzle.findMany({ where: { clubId, fen: { in: pool.map((r) => r[1]) } }, select: { fen: true } })).map((p) => p.fen));
  const fresh = pool.filter((r) => !have.has(r[1]));
  for (let i = fresh.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [fresh[i], fresh[j]] = [fresh[j], fresh[i]]; }
  const chosen = fresh.slice(0, Math.max(1, Math.min(100, count)));
  if (!chosen.length) return 0;
  await db.puzzle.createMany({
    data: chosen.map(([id, fen, solution, rating, th]) => ({
      clubId, fen, solution, rating, theme: th,
      title: `${t(themeLabel(th))} · Lichess ${id}`,
      hint: fen.split(" ")[1] === "w" ? t("White to move.") : t("Black to move."),
    })),
  });
  return chosen.length;
}
