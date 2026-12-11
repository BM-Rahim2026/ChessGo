import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/ui";
import { getT } from "@/lib/i18n/server";
import { staffAiGame, staffChallenge, staffPair, staffCancel } from "@/app/actions/games";
import { colorOf, mineWhere, withPlayers } from "@/lib/games/service";
import { aiName } from "@/lib/gameLabels";
import { LevelPicker, ColorPicker } from "@/components/GamePickers";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

export default async function StaffPlay({ searchParams }: { searchParams: Promise<{ err?: string; sent?: string }> }) {
  const t = await getT();
  const { user, clubId } = await requireStaff();
  const sp = await searchParams;
  const me = { userId: user.id };
  const [students, open] = await Promise.all([
    db.student.findMany({
      where: { clubId, status: "active", userId: { not: null } },
      select: { id: true, firstName: true, lastName: true, group: { select: { name: true } } },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
    db.game.findMany({ where: { ...mineWhere(me), status: { in: ["pending", "active"] } }, include: withPlayers, orderBy: { updatedAt: "desc" } }),
  ]);
  const opp = (g: (typeof open)[number]) => {
    if (g.mode === "ai") return aiName(t, g.aiLevel);
    const s = colorOf(g, me) === "w" ? g.black : g.white;
    return s ? `${s.firstName} ${s.lastName}` : "";
  };
  const myTurn = (g: (typeof open)[number]) => g.status === "active" && g.fen.split(" ")[1] === colorOf(g, me);
  const errors: Record<string, string> = {
    opponent: t("This student has no login yet, so they can't play online."),
    limit: t("Too many open games. Finish or cancel some first."),
    pair: t("Choose two different students who have a login."),
  };
  const studentOptions = (placeholder: string) => (
    <>
      <option value="" disabled>{placeholder}</option>
      {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}{s.group ? ` — ${s.group.name}` : ""}</option>)}
    </>
  );

  return (
    <div className="space-y-6">
      {open.some((g) => g.status === "pending") && <AutoRefresh />}
      <PageHeader title={t("Play a game")} sub={t("Play the computer, challenge a student, or set up a game between two students.")}>
        <Link href="/admin/games" className="btn-secondary btn-sm">← {t("All games")}</Link>
      </PageHeader>
      {sp.err && errors[sp.err] && <p className="rounded-control bg-red-50 px-4 py-3 text-sm text-red-800">{errors[sp.err]}</p>}
      {sp.sent && <p className="rounded-control bg-go/40 px-4 py-3 text-sm font-semibold text-forest">{t("Challenge sent! The student sees it under “Graj” in their portal.")}</p>}

      {open.length > 0 && (
        <section className="card">
          <h2 className="h2">{t("Your games")}</h2>
          <ul className="mt-3 divide-y divide-ink/10">
            {open.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="text-xl">{colorOf(g, me) === "w" ? "♔" : "♚"}</span>
                <Link href={`/admin/games/${g.id}`} className="font-semibold text-forest hover:underline">{t("vs {name}", { name: opp(g) })}</Link>
                <span className={`pill ${myTurn(g) ? "pill-green" : ""}`}>
                  {g.status === "pending" ? t("Waiting for the student to accept") : myTurn(g) ? t("Your move!") : t("Waiting…")}
                </span>
                <form action={staffCancel} className="ml-auto">
                  <input type="hidden" name="id" value={g.id} />
                  <button className="btn-secondary btn-sm">{g.status === "pending" ? t("Cancel") : t("Stop game")}</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2 className="h2">🤖 {t("Play against the computer")}</h2>
        <form action={staffAiGame} className="mt-4 space-y-4">
          <LevelPicker t={t} />
          <div className="flex flex-wrap items-center gap-3">
            <ColorPicker t={t} name="color" />
            <button className="btn">▶ {t("Start game")}</button>
          </div>
        </form>
      </section>

      <section className="card">
        <h2 className="h2">⚔️ {t("Challenge a student")}</h2>
        <p className="muted">{t("The student gets the challenge in their portal and plays you from home or in class.")}</p>
        {students.length === 0 ? <p className="mt-3 text-sm text-ink-soft">{t("No students with a login yet.")}</p> : (
          <form action={staffChallenge} className="mt-4 flex flex-wrap items-end gap-3">
            <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-sm font-semibold text-forest">
              {t("Student")}
              <select name="studentId" required className="input" defaultValue="">{studentOptions(t("Choose a student…"))}</select>
            </label>
            <ColorPicker t={t} name="color" />
            <button className="btn">⚔️ {t("Send challenge")}</button>
          </form>
        )}
      </section>

      <section className="card">
        <h2 className="h2">♟ {t("Set up a game between two students")}</h2>
        <p className="muted">{t("The game starts right away — both students find it under “Graj”. Great for lessons and practice matches.")}</p>
        {students.length < 2 ? <p className="mt-3 text-sm text-ink-soft">{t("You need at least two students with a login.")}</p> : (
          <form action={staffPair} className="mt-4 flex flex-wrap items-end gap-3">
            <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-sm font-semibold text-forest">
              ♔ {t("White")}
              <select name="whiteId" required className="input" defaultValue="">{studentOptions(t("Choose a student…"))}</select>
            </label>
            <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-sm font-semibold text-forest">
              ♚ {t("Black")}
              <select name="blackId" required className="input" defaultValue="">{studentOptions(t("Choose a student…"))}</select>
            </label>
            <button className="btn">▶ {t("Start game")}</button>
          </form>
        )}
      </section>
    </div>
  );
}
