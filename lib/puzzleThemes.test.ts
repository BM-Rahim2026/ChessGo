import { test } from "node:test";
import assert from "node:assert/strict";
import { guessTheme } from "./puzzleThemes";

test("guessTheme reads Polish titles and solutions", () => {
  const cases: [string, string, string][] = [
    ["Mat w 1", "Qh7#", "mate1"],
    ["Mat w 2 ruchach", "Qh5 g6 Qxf7#", "mate2"],
    ["Mat w 3 posunięciach", "a b c d e#", "mate3"],
    ["Daj mata jak arcymistrz #5", "Rd8#", "mate1"],
    ["Związanie – goniec", "Bb5 a6 Bxc6 bxc6 Qd8#", "pin"],
    ["Widełki skoczkiem", "Nc7+ Kd8 Nxa8", "fork"],
    ["Rożen wieżą czarnymi", "Re1+ Kd2 Rxh1", "skewer"],
    ["Rentgen – hetman za hetmanem", "Qxd8+ Kxd8 Rxd1", "xray"],
    ["Podwójny szach wieżą", "a b c", "double_check"],
    ["Którą roszadę wybrać?", "O-O-O#", "castling"],
    ["Doprowadź piona do pola promocji", "e7 Kf7 e8=Q+", "promotion"],
    ["Zdobądź figurę", "Qa4+ c6 Qxe4", "material"],
    ["Practice: Ladder mate", "Ra1", "mate1"],
    ["Zagraj jak mistrz świata", "e4 e5 Nf3", "other"],
  ];
  for (const [title, sol, want] of cases) assert.equal(guessTheme(title, sol), want, title);
});
