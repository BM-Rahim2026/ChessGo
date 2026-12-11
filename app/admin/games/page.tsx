import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageHeader, Tabs, Empty } from "@/components/ui";
import { getT } from "@/lib/i18n/server";
import { aiName } from "@/lib/gameLabels";

export const dynamic = "force-dynamic";

const FILTERS = ["active", "finished", "pending", "all"] as const;
type Filter = (typeof FILTERS)[number];

export default async function AdminGames({ searchParams }: { searchParams: Promise<{ s?: string; mode?: string }> }) {
  const t = await getT();
  const { clubId } = await requireStaff();
  const sp = await searchParams;
  const s: Filter = (FILTERS as readonly string[]).includes(sp.s ?? "") ? (sp.s as Filter) : "active";
  const mode = sp.mode === "ai" || sp.mode === "pvp" ? sp.mode : undefined;
  const where = { clubId, ...(s === "all" ? {} : { status: s }), ...(mode ? { mode } : {}) };
  const names = { select: { firstName: true, lastName: true } };
  const uname = { select: { name: true } };
  const [games, counts] = await Promise.all([
    db.game.findMany({ where, include: { white: names, black: names, whiteUser: uname, blackUser: uname }, orderBy: { updatedAt: "desc" }, take: 100 }),
    db.game.groupBy({ by: ["status"], where: { clubId }, _count: true }),
  ]);
  const n = (st: string) => counts.find((c) => c.status === st)?._count ?? 0;
  const label: Record<Filter, string> = {
    active: `${t("In progress")} (${n("active")})`, finished: `${t("Finished")} (${n("finished")})`,
    pending: `${t("Challenges")} (${n("pending")})`, all: t("All"),
  };
  const player = (p: { firstName: string; lastName: string } | null, u: { name: string } | null, lvl: number | null) =>
    p ? `${p.firstName} ${p.lastName}` : u ? `${u.name} (${t("Coach")})` : aiName(t, lvl);
  const q = (o: Record<string, string | undefined>) => "?" + new URLSearchParams(Object.entries({ s, mode, ...o }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <div>
      <PageHeader title={t("Games")} sub={t("Games students play in the portal — against the computer or each other. Click a game to watch it live.")}>
        <Link href="/admin/games/play" className="btn">♞ {t("Play a game")}</Link>
      </PageHeader>
      <Tabs active={s} items={FILTERS.map((f) => ({ key: f, label: label[f], href: `/admin/games${q({ s: f })}` }))} />
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        {[[undefined, t("All games")], ["pvp", t("Student vs student")], ["ai", t("Vs computer")]].map(([m, l]) => (
          <Link key={l} href={`/admin/games${q({ mode: m ?? "" })}`} className={`pill ${mode === m ? "pill-green" : ""}`}>{l}</Link>
        ))}
      </div>
      {games.length === 0 ? <Empty>{t("No games here yet.")}</Empty> : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-cream text-left text-ink-soft">
              <tr><th className="px-3 py-2">{t("White")}</th><th className="px-3 py-2">{t("Black")}</th><th className="px-3 py-2">{t("Moves")}</th><th className="px-3 py-2">{t("Result")}</th><th className="px-3 py-2">{t("Last activity")}</th></tr>
            </thead>
            <tbody>
              {games.map((g) => (
                <tr key={g.id} className="border-t border-ink/10 hover:bg-cream">
                  <td className="px-3 py-2"><Link href={`/admin/games/${g.id}`} className="font-semibold text-forest hover:underline">{player(g.white, g.whiteUser, g.aiLevel)}</Link></td>
                  <td className="px-3 py-2">{player(g.black, g.blackUser, g.aiLevel)}</td>
                  <td className="px-3 py-2">{Math.ceil((g.moves ? g.moves.split(" ").length : 0) / 2)}</td>
                  <td className="px-3 py-2">
                    {g.status === "finished" ? <span className="pill">{g.result?.replace("1/2-1/2", "½–½")}</span>
                      : g.status === "active" ? <span className="pill pill-green">● {t("Live")}</span>
                      : <span className="pill">{t(g.status === "pending" ? "Waiting" : g.status === "declined" ? "Declined" : "Cancelled")}</span>}
                  </td>
                  <td className="px-3 py-2 text-ink-soft">{g.updatedAt.toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
