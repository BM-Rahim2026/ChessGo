import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { portalContext } from "@/lib/portal";
import { PageHeader } from "@/components/ui";
import { getLocale } from "@/lib/i18n/server";
import { makeT } from "@/lib/i18n/core";
import { newAiGame, challenge, answer } from "@/app/actions/games";
import { shortName, withPlayers, GAME_XP } from "@/lib/games/service";
import { AI_NAMES, AI_ICONS, aiName } from "@/lib/gameLabels";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

const LEVEL_HINT: Record<number, string> = {
  1: "Just learning the moves",
  2: "Takes free pieces",
  3: "Thinks a few moves ahead",
  4: "A strong club player",
  5: "The toughest — good luck!",
};

export default async function PlayPage({ searchParams }: { searchParams: Promise<{ err?: string; sent?: string }> }) {
  const { student } = await portalContext();
  if (!student) redirect("/portal");
  const sp = await searchParams;
  const t = makeT(await getLocale());
  const mine = { OR: [{ whiteId: student.id }, { blackId: student.id }] };

  const [classmates, open, finished] = await Promise.all([
    db.student.findMany({
      where: { clubId: student.clubId, status: "active", userId: { not: null }, NOT: { id: student.id } },
      select: { id: true, firstName: true, lastName: true, groupId: true, group: { select: { name: true } } },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
    db.game.findMany({ where: { ...mine, status: { in: ["pending", "active"] } }, include: withPlayers, orderBy: { updatedAt: "desc" } }),
    db.game.findMany({ where: { ...mine, status: "finished" }, include: withPlayers, orderBy: { finishedAt: "desc" }, take: 10 }),
  ]);
  // Own group first, then the rest of the club.
  classmates.sort((a, b) => Number(b.groupId === student.groupId) - Number(a.groupId === student.groupId));

  const youAre = (g: { whiteId: string | null }) => (g.whiteId === student.id ? "w" : "b");
  const opponent = (g: (typeof open)[number]) =>
    g.mode === "ai" ? aiName(t, g.aiLevel) : shortName(youAre(g) === "w" ? g.black : g.white);
  const incoming = open.filter((g) => g.status === "pending" && g.createdById !== student.id);
  const outgoing = open.filter((g) => g.status === "pending" && g.createdById === student.id);
  const active = open.filter((g) => g.status === "active");
  const turnOf = (g: (typeof open)[number]) => (g.fen.split(" ")[1] === youAre(g));
  const errors: Record<string, string> = {
    opponent: t("That classmate can't play right now."),
    limit: t("You have too many games open. Finish some first!"),
    pending: t("You already have a challenge waiting with this classmate."),
  };

  return (
    <div className="space-y-6">
      {(outgoing.length > 0 || active.some((g) => g.mode === "pvp" && !turnOf(g))) && <AutoRefresh />}
      <PageHeader title={t("Play chess")} sub={t("Play against the computer or challenge a classmate.")} />
      {sp.err && errors[sp.err] && <p className="rounded-control bg-red-50 px-4 py-3 text-sm text-red-800">{errors[sp.err]}</p>}
      {sp.sent && <p className="rounded-control bg-go/40 px-4 py-3 text-sm font-semibold text-forest">{t("Challenge sent! The game starts when your classmate accepts.")}</p>}

      {incoming.length > 0 && (
        <section className="card-learner border-2 border-chess">
          <h2 className="h2">⚔️ {t("You've been challenged!")}</h2>
          <ul className="mt-3 space-y-2">
            {incoming.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-3 rounded-control bg-cream px-3 py-2">
                <span className="font-semibold text-forest">{opponent(g)}</span>
                <span className="text-sm text-ink-soft">{t("You play {color}", { color: youAre(g) === "w" ? t("white") : t("black") })}</span>
                <div className="ml-auto flex gap-2">
                  <AnswerButton id={g.id} op="accept" className="btn btn-sm">{t("Accept & play")}</AnswerButton>
                  <AnswerButton id={g.id} op="decline" className="btn-secondary btn-sm">{t("Decline")}</AnswerButton>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {active.length > 0 && (
        <section className="card">
          <h2 className="h2">{t("Your games")}</h2>
          <ul className="mt-3 divide-y divide-ink/10">
            {active.map((g) => {
              const mineTurn = turnOf(g);
              return (
                <li key={g.id}>
                  <Link href={`/portal/play/${g.id}`} className="flex flex-wrap items-center gap-3 py-2 hover:bg-cream">
                    <span className="text-xl">{youAre(g) === "w" ? "♔" : "♚"}</span>
                    <span className="font-semibold text-forest">{t("vs {name}", { name: opponent(g) })}</span>
                    <span className="text-sm text-ink-soft">{t("{n} moves", { n: Math.ceil((g.moves ? g.moves.split(" ").length : 0) / 2) })}</span>
                    <span className={`ml-auto pill ${mineTurn ? "pill-green" : ""}`}>{mineTurn ? t("Your move!") : t("Waiting…")}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="card-learner">
        <h2 className="h2">🤖 {t("Play against the computer")}</h2>
        <p className="muted">{t("Pick an opponent. Win to earn XP — the stronger the opponent, the more XP!")}</p>
        <form action={newAiGame} className="mt-4 space-y-4">
          <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <legend className="sr-only">{t("Level")}</legend>
            {[1, 2, 3, 4, 5].map((lv) => (
              <label key={lv} className="cursor-pointer rounded-card border-2 border-ink/10 bg-white p-3 text-center has-[:checked]:border-chess has-[:checked]:bg-chess/10">
                <input type="radio" name="level" value={lv} defaultChecked={lv === 1} className="sr-only" />
                <span className="block text-4xl leading-none text-forest">{AI_ICONS[lv]}</span>
                <span className="mt-1 block font-semibold text-forest">{t(AI_NAMES[lv])}</span>
                <span className="block text-xs text-ink-soft">{t("Level {n}", { n: lv })} · {t(LEVEL_HINT[lv])}</span>
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <ColorPicker t={t} name="color" />
            <button className="btn">▶ {t("Start game")}</button>
          </div>
        </form>
      </section>

      <section className="card-learner">
        <h2 className="h2">⚔️ {t("Challenge a classmate")}</h2>
        <p className="muted">{t("Win: +{w} XP, draw: +{d} XP, and +{p} XP just for playing.", { w: GAME_XP.pvpWin, d: GAME_XP.pvpDraw, p: GAME_XP.pvpPlayed })}</p>
        {classmates.length === 0 ? <p className="mt-3 text-sm text-ink-soft">{t("No classmates with an account yet.")}</p> : (
          <form action={challenge} className="mt-4 flex flex-wrap items-end gap-3">
            <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-sm font-semibold text-forest">
              {t("Opponent")}
              <select name="opponentId" required className="input" defaultValue="">
                <option value="" disabled>{t("Choose a classmate…")}</option>
                {classmates.map((c) => (
                  <option key={c.id} value={c.id}>{shortName(c)}{c.group ? ` — ${c.group.name}` : ""}</option>
                ))}
              </select>
            </label>
            <ColorPicker t={t} name="color" />
            <button className="btn">⚔️ {t("Send challenge")}</button>
          </form>
        )}
        {outgoing.length > 0 && (
          <ul className="mt-4 space-y-2">
            {outgoing.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-3 rounded-control bg-cream px-3 py-2 text-sm">
                <span>⏳ {t("Waiting for {name} to accept", { name: opponent(g) })}</span>
                <AnswerButton id={g.id} op="cancel" className="btn-secondary btn-sm ml-auto">{t("Cancel")}</AnswerButton>
              </li>
            ))}
          </ul>
        )}
      </section>

      {finished.length > 0 && (
        <section className="card">
          <h2 className="h2">{t("Recent games")}</h2>
          <ul className="mt-3 divide-y divide-ink/10">
            {finished.map((g) => {
              const c = youAre(g);
              const res = g.result === "1/2-1/2" ? "draw" : (g.result === "1-0") === (c === "w") ? "win" : "loss";
              return (
                <li key={g.id}>
                  <Link href={`/portal/play/${g.id}`} className="flex flex-wrap items-center gap-3 py-2 hover:bg-cream">
                    <span className={`pill ${res === "win" ? "pill-green" : ""}`}>{res === "win" ? t("Win") : res === "draw" ? t("Draw") : t("Loss")}</span>
                    <span className="text-forest">{t("vs {name}", { name: opponent(g) })}</span>
                    <span className="ml-auto text-sm text-ink-soft">{g.finishedAt?.toLocaleDateString("pl-PL")}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function ColorPicker({ t, name }: { t: (s: string) => string; name: string }) {
  const opts = [["w", "♔", t("White")], ["random", "🎲", t("Random")], ["b", "♚", t("Black")]] as const;
  return (
    <fieldset className="flex overflow-hidden rounded-control border border-ink/15">
      <legend className="sr-only">{t("Your colour")}</legend>
      {opts.map(([v, icon, label]) => (
        <label key={v} className="flex cursor-pointer items-center gap-1 px-3 py-2 text-sm has-[:checked]:bg-forest has-[:checked]:text-white">
          <input type="radio" name={name} value={v} defaultChecked={v === "random"} className="sr-only" />
          <span aria-hidden>{icon}</span>{label}
        </label>
      ))}
    </fieldset>
  );
}

/** One form per button: the submit button's own name/value is not sent with server actions. */
function AnswerButton({ id, op, className, children }: { id: string; op: string; className: string; children: React.ReactNode }) {
  return (
    <form action={answer} className={className.includes("ml-auto") ? "ml-auto" : undefined}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="op" value={op} />
      <button className={className.replace("ml-auto", "").trim()}>{children}</button>
    </form>
  );
}
