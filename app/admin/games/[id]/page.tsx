import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/ui";
import { getLocale } from "@/lib/i18n/server";
import { makeT } from "@/lib/i18n/core";
import { colorOf, view, withPlayers } from "@/lib/games/service";
import { GameBoard } from "@/components/GameBoard";
import { aiName, gameLabels } from "@/lib/gameLabels";
import { staffCancel } from "@/app/actions/games";

export const dynamic = "force-dynamic";

export default async function StaffGame({ params }: { params: Promise<{ id: string }> }) {
  const { user, clubId } = await requireStaff();
  const { id } = await params;
  const g = await db.game.findFirst({ where: { id, clubId }, include: withPlayers });
  if (!g) notFound();
  const locale = await getLocale();
  const t = makeT(locale);
  const ai = aiName(t, g.aiLevel);
  const me = { userId: user.id };
  const playing = colorOf(g, me) !== null; // staff member is one of the players
  const v = view(g, playing ? me : null, ai);
  // Staff see full names.
  const full = (s: { firstName: string; lastName: string } | null) => (s ? `${s.firstName} ${s.lastName}` : null);
  v.white = full(g.white) ?? v.white;
  v.black = full(g.black) ?? v.black;
  return (
    <div>
      <PageHeader title={`${v.white} – ${v.black}`} sub={g.mode === "ai" ? t("Game against the computer") : playing ? t("You are playing this game") : t("Game with a classmate")}>
        <div className="flex flex-wrap gap-2">
          <Link href={playing ? "/admin/games/play" : "/admin/games"} className="btn-secondary btn-sm">← {t("All games")}</Link>
          {!playing && (g.status === "active" || g.status === "pending") && (
            <form action={staffCancel}>
              <input type="hidden" name="id" value={g.id} /><input type="hidden" name="back" value="list" />
              <button className="btn-secondary btn-sm">{t("Stop game")}</button>
            </form>
          )}
        </div>
      </PageHeader>
      <div className="card"><GameBoard initial={v} labels={gameLabels(t)} locale={locale} aiName={ai} spectator={!playing} /></div>
      {playing && g.status === "finished" && <div className="mt-4"><Link href="/admin/games/play" className="btn">▶ {t("Play again")}</Link></div>}
    </div>
  );
}
