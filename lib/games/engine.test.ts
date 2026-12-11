import { test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { aiMove, AI_LEVELS } from "./engine";

const legal = (fen: string, uci: string) => new Chess(fen).moves({ verbose: true }).some((m) => m.from + m.to === uci.slice(0, 4));

test("every level plays a legal move from the start position", () => {
  const start = new Chess().fen();
  for (const lv of AI_LEVELS) {
    const m = aiMove(start, lv);
    assert.ok(m && legal(start, m), `level ${lv} played ${m}`);
  }
});

test("levels 2-5 find mate in one", () => {
  const scholar = "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4";
  const backRank = "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1";
  for (const lv of [2, 3, 4, 5] as const) {
    assert.equal(aiMove(scholar, lv), "h5f7", `level ${lv}`);
    assert.equal(aiMove(backRank, lv), "d1d8", `level ${lv}`);
  }
});

test("strong levels take a free queen", () => {
  const fen = "4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1";
  assert.equal(aiMove(fen, 4), "d2d5");
});

test("no move when the game is over", () => {
  const mated = "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3";
  assert.equal(aiMove(mated, 3), null);
});

test("a random computer game always stays legal and ends", () => {
  const c = new Chess();
  for (let i = 0; i < 120 && !c.isGameOver(); i++) {
    const m = aiMove(c.fen(), i % 2 ? 1 : 2)!;
    c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
  }
  assert.ok(c.history().length > 0);
});
