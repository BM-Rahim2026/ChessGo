// Puzzle types used to filter and label puzzles. Keys are stored in Puzzle.theme.
export const PUZZLE_THEMES = [
  ["mate1", "Mate in 1"],
  ["mate2", "Mate in 2"],
  ["mate3", "Mate in 3+"],
  ["fork", "Fork"],
  ["pin", "Pin"],
  ["skewer", "Skewer"],
  ["xray", "X-ray"],
  ["double_check", "Double check"],
  ["material", "Win material"],
  ["promotion", "Promotion"],
  ["castling", "Castling"],
  ["other", "Other"],
] as const;
export type PuzzleTheme = (typeof PUZZLE_THEMES)[number][0];
const KEYS = new Set<string>(PUZZLE_THEMES.map(([k]) => k));
export const isTheme = (v: unknown): v is PuzzleTheme => typeof v === "string" && KEYS.has(v);
export const themeLabel = (k: string | null | undefined) => PUZZLE_THEMES.find(([key]) => key === k)?.[1] ?? "Other";

// Best guess from the title (Polish or English) and the solution line.
export function guessTheme(title: string, solution: string): PuzzleTheme {
  const s = title.toLowerCase();
  const has = (...w: string[]) => w.some((x) => s.includes(x));
  if (has("widełk", "fork")) return "fork";
  if (has("związan", "zwiazan", "pin")) return "pin";
  if (has("rożen", "rozen", "skewer")) return "skewer";
  if (has("rentgen", "x-ray", "xray")) return "xray";
  if (has("podwójny szach", "podwojny szach", "double check")) return "double_check";
  if (has("roszad", "castl")) return "castling";
  if (has("promoc", "przemian", "promot")) return "promotion";
  const moves = solution.trim().split(/\s+/).filter(Boolean);
  const m = s.match(/mat\w* w (\d)|mate in (\d)/);
  const isMate = !!m || /\bmate?\b/.test(s) || has("mata", "matuj", "checkmate") || /#$/.test(moves.at(-1) ?? "");
  if (isMate) {
    const n = m ? Number(m[1] ?? m[2]) : Math.ceil(moves.length / 2);
    return n <= 1 ? "mate1" : n === 2 ? "mate2" : "mate3";
  }
  if (has("zdobą", "zdoby", "zdobad", "przewag", "win ")) return "material";
  return "other";
}
