"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Square } from "chess.js";
import type { GameView } from "@/lib/games/service";
import { move as sendMove, resign as sendResign, draw as sendDraw } from "@/app/actions/games";
import { sanToLocale, type Locale } from "@/lib/i18n/core";

// Live game board: students play here (vs classmate or computer); staff can watch (spectator).

const GLYPH: Record<string, string> = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const FILES = "abcdefgh";

export type GameLabels = Record<
  | "yourMove" | "theirMove" | "thinking" | "check" | "waitingAccept" | "youWon" | "youLost" | "draw" | "whiteWon" | "blackWon"
  | "resign" | "resignConfirm" | "cancel" | "offerDraw" | "drawOffered" | "drawOfferedToYou" | "acceptDraw" | "declineDraw"
  | "moves" | "noMoves" | "promote" | "error" | "outOfSync" | "spectating" | "declined" | "cancelled"
  | "r_checkmate" | "r_resign" | "r_stalemate" | "r_repetition" | "r_fifty" | "r_material" | "r_agreement", string>;

function san(moves: string[], locale: Locale) {
  const c = new Chess();
  return moves.map((u) => sanToLocale(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san, locale));
}

export function GameBoard({ initial, labels, locale, aiName, spectator = false }: {
  initial: GameView; labels: GameLabels; locale: Locale; aiName: string; spectator?: boolean;
}) {
  const [g, setG] = useState<GameView>(initial);
  const [sel, setSel] = useState<Square | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [localFen, setLocalFen] = useState<string | null>(null); // optimistic position while the server answers
  const dragFrom = useRef<Square | null>(null);
  const busyRef = useRef(false); // ignore polls while our own move is on its way
  busyRef.current = busy;

  const fen = localFen ?? g.fen;
  const chess = useMemo(() => new Chess(fen), [fen]);
  const flipped = g.you === "b";
  const myTurn = !spectator && g.status === "active" && g.you === g.turn && !busy && !localFen;
  const lastUci = g.moves.at(-1);
  const sanList = useMemo(() => san(g.moves, locale), [g.moves, locale]);
  const targets = useMemo(() => (sel ? new Set(chess.moves({ square: sel, verbose: true }).map((m) => m.to)) : new Set<string>()), [sel, chess]);

  // Live updates for games with a classmate (moves, draw offers, resignations) and for spectators.
  // Faster while waiting for the opponent's move.
  useEffect(() => {
    const live = g.status === "pending" || (g.status === "active" && (spectator || g.mode === "pvp"));
    if (!live) return;
    const every = spectator || g.status === "pending" || g.turn !== g.you ? 2000 : 4000;
    const id = setInterval(async () => {
      if (busyRef.current) return;
      try {
        const r = await fetch(`/api/games/${g.id}?ai=${encodeURIComponent(aiName)}`, { cache: "no-store" });
        if (r.ok && !busyRef.current) { const v = (await r.json()) as GameView; if (v.updatedAt !== g.updatedAt) setG(v); }
      } catch { /* offline for a moment: try again next tick */ }
    }, every);
    return () => clearInterval(id);
  }, [g, spectator, aiName]);

  async function play(from: Square, to: Square, promotion?: string) {
    if (!myTurn) return;
    const legal = chess.moves({ square: from, verbose: true }).find((m) => m.to === to);
    if (!legal) { setSel(null); return; }
    if (legal.isPromotion() && !promotion) { setPromo({ from, to }); return; }
    const c = new Chess(fen);
    c.move({ from, to, promotion: promotion ?? "q" });
    setLocalFen(c.fen()); setSel(null); setBusy(true); setMsg(null);
    try {
      const r = await sendMove(g.id, from + to + (promotion ?? ""), g.moves.length, aiName);
      if (r.game) setG(r.game);
      if (!r.ok) setMsg(r.error === "out_of_sync" ? labels.outOfSync : labels.error);
    } catch { setMsg(labels.error); }
    setLocalFen(null); setBusy(false);
  }

  const onSquare = (sq: Square) => {
    if (!myTurn) return;
    if (sel && targets.has(sq)) { play(sel, sq); return; }
    const p = chess.get(sq);
    setSel(p && p.color === g.you ? (sq === sel ? null : sq) : null);
  };

  const youWon = (g.result === "1-0" && g.you === "w") || (g.result === "0-1" && g.you === "b");
  const status =
    g.status === "pending" ? labels.waitingAccept
    : g.status === "declined" ? labels.declined
    : g.status === "cancelled" ? labels.cancelled
    : g.status === "finished"
      ? `${g.result === "1/2-1/2" ? labels.draw : spectator || !g.you ? (g.result === "1-0" ? labels.whiteWon : labels.blackWon) : youWon ? labels.youWon : labels.youLost}${g.reason ? ` (${labels[`r_${g.reason}` as keyof GameLabels] ?? g.reason})` : ""}`
      : spectator ? labels.spectating
      : busy && g.mode === "ai" ? labels.thinking
      : g.turn === g.you ? labels.yourMove + (g.check ? ` — ${labels.check}` : "") : labels.theirMove;
  const tone = g.status === "finished" ? (g.result === "1/2-1/2" ? "bg-mint" : youWon ? "bg-go" : spectator ? "bg-mint" : "bg-red-50 text-red-800") : myTurn ? "bg-chess/30" : "bg-cream";

  const cell = "min(60px, calc((100vw - 112px) / 8))";
  const ranks = flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const files = flipped ? [...FILES].reverse() : [...FILES];
  const board = chess.board();
  const top = flipped ? g.white : g.black;
  const bottom = flipped ? g.black : g.white;
  const theirOffer = g.drawOfferBy && g.drawOfferBy !== g.you;

  return (
    <div className="flex flex-wrap gap-6">
      <div className="min-w-0" style={{ ["--cell" as string]: cell }}>
        <p className="mb-1 text-sm font-semibold text-ink">{flipped ? "♔" : "♚"} {top}</p>
        <div className="flex">
          <div className="grid w-4 text-xs text-ink-soft" style={{ gridTemplateRows: "repeat(8, var(--cell))" }}>
            {ranks.map((r) => <span key={r} className="flex items-center">{r}</span>)}
          </div>
          <div className="relative grid touch-none select-none overflow-hidden rounded-md shadow-sm" style={{ gridTemplateColumns: "repeat(8, var(--cell))", gridTemplateRows: "repeat(8, var(--cell))" }}>
            {ranks.map((r, ri) => files.map((f, fi) => {
              const sq = `${f}${r}` as Square;
              const p = board[8 - r][FILES.indexOf(f)];
              const dark = (ri + fi) % 2 === 1;
              const isLast = lastUci && !localFen && (lastUci.slice(0, 2) === sq || lastUci.slice(2, 4) === sq);
              const inCheck = chess.inCheck() && p?.type === "k" && p.color === chess.turn();
              const bg = sel === sq ? "rgba(89,215,6,.55)" : inCheck ? "rgba(220,38,38,.45)" : isLast ? "rgba(253,218,5,.5)" : null;
              return (
                <button key={sq} type="button" aria-label={`${sq}${p ? ` ${p.color === "w" ? "white" : "black"} ${p.type}` : ""}`}
                  onClick={() => onSquare(sq)}
                  onDragOver={(e) => { if (dragFrom.current) e.preventDefault(); }}
                  onDrop={(e) => { e.preventDefault(); const from = dragFrom.current; dragFrom.current = null; if (from && from !== sq) play(from, sq); }}
                  className="relative flex items-center justify-center p-0" style={{ background: dark ? "#648273" : "#F4F1E5" }}>
                  {bg && <span className="absolute inset-0" style={{ background: bg }} />}
                  {targets.has(sq) && <span className="absolute rounded-full" style={p ? { inset: "6%", border: "calc(var(--cell) / 14) solid rgba(11,61,46,.45)" } : { width: "28%", height: "28%", background: "rgba(11,61,46,.4)" }} />}
                  {p && (
                    <span draggable={myTurn && p.color === g.you} onDragStart={() => { dragFrom.current = sq; setSel(sq); }}
                      className="relative cursor-pointer leading-none"
                      style={{ fontSize: "calc(var(--cell) * 0.78)", ...(p.color === "w" ? { color: "#FFFFFF", WebkitTextStroke: "calc(var(--cell) / 18) #0B3D2E", paintOrder: "stroke fill" } : { color: "#0B3D2E" }) }}>
                      {GLYPH[p.type]}
                    </span>
                  )}
                </button>
              );
            }))}
            {promo && (
              <div className="absolute inset-0 flex items-center justify-center bg-ink/40">
                <div className="rounded-card bg-white p-3 shadow-lg">
                  <p className="mb-2 text-center text-sm font-semibold text-forest">{labels.promote}</p>
                  <div className="flex gap-2">
                    {(["q", "r", "b", "n"] as const).map((k) => (
                      <button key={k} type="button" className="h-12 w-12 rounded-control border border-ink/15 text-3xl hover:bg-mint" onClick={() => { const pr = promo; setPromo(null); play(pr.from, pr.to, k); }}>
                        <span style={g.you === "w" ? { color: "#fff", WebkitTextStroke: "2px #0B3D2E", paintOrder: "stroke fill" } : { color: "#0B3D2E" }}>{GLYPH[k]}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="flex text-xs text-ink-soft"><span className="w-4" />{files.map((f) => <span key={f} className="text-center" style={{ width: "var(--cell)" }}>{f}</span>)}</div>
        <p className="mt-1 text-sm font-semibold text-ink">{flipped ? "♚" : "♔"} {bottom}</p>
      </div>

      <div className="min-w-[15rem] flex-1 space-y-3">
        <div role="status" aria-live="polite" className={`rounded-control px-4 py-3 text-lg font-semibold text-forest ${tone}`}>
          {busy && g.mode === "ai" && <span className="mr-2 inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-chess" />}{status}
        </div>
        {msg && <p className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-800">{msg}</p>}

        {!spectator && g.status === "active" && (
          <div className="space-y-2">
            {theirOffer && (
              <div className="rounded-control bg-go/40 p-3 text-sm">
                <p className="font-semibold text-forest">{labels.drawOfferedToYou}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" className="btn btn-sm" onClick={async () => { const v = await sendDraw(g.id, "accept", aiName); if (v) setG(v); }}>{labels.acceptDraw}</button>
                  <button type="button" className="btn-secondary btn-sm" onClick={async () => { const v = await sendDraw(g.id, "decline", aiName); if (v) setG(v); }}>{labels.declineDraw}</button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {g.mode === "pvp" && !g.drawOfferBy && <button type="button" className="btn-secondary btn-sm" onClick={async () => { const v = await sendDraw(g.id, "offer", aiName); if (v) setG(v); }}>½ {labels.offerDraw}</button>}
              {g.mode === "pvp" && g.drawOfferBy === g.you && <span className="pill">{labels.drawOffered}</span>}
              {!confirmResign
                ? <button type="button" className="btn-secondary btn-sm" onClick={() => setConfirmResign(true)}>🏳 {labels.resign}</button>
                : (
                  <span className="flex items-center gap-2 rounded-control bg-red-50 px-2 py-1 text-sm text-red-800">
                    {labels.resignConfirm}
                    <button type="button" className="btn-danger btn-sm" onClick={async () => { const v = await sendResign(g.id, aiName); if (v) setG(v); setConfirmResign(false); }}>{labels.resign}</button>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => setConfirmResign(false)}>{labels.cancel}</button>
                  </span>
                )}
            </div>
          </div>
        )}

        <div className="rounded-card border border-ink/10 bg-white p-3">
          <h3 className="mb-1 text-sm font-semibold text-forest">{labels.moves}</h3>
          {sanList.length === 0 ? <p className="text-sm text-ink-soft">{labels.noMoves}</p> : (
            <ol className="grid max-h-72 grid-cols-[2rem_1fr_1fr] gap-x-2 overflow-y-auto font-mono text-sm">
              {Array.from({ length: Math.ceil(sanList.length / 2) }, (_, i) => (
                <li key={i} className="contents">
                  <span className="text-ink-soft">{i + 1}.</span><span>{sanList[i * 2]}</span><span>{sanList[i * 2 + 1] ?? ""}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
