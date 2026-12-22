import { test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import rows from "../data/lichess-puzzles.json";
import { isTheme } from "./puzzleThemes";

test("every bundled Lichess puzzle is a legal position with a legal solution", () => {
  const ids = new Set<string>();
  for (const [id, fen, sol, rating, theme] of rows as [string, string, string, number, string][]) {
    assert.ok(!ids.has(id), `duplicate ${id}`); ids.add(id);
    assert.ok(isTheme(theme), `${id} theme ${theme}`);
    assert.ok(rating >= 400 && rating < 2000);
    const c = new Chess(fen);
    for (const m of sol.split(" ")) c.move(m);
    if (/^mate\d$/.test(theme)) assert.ok(c.isCheckmate(), `${id} should end in mate`);
  }
  assert.ok(ids.size > 2000);
});
