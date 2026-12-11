import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/ui";
import { getLocale } from "@/lib/i18n/server";
import { makeT } from "@/lib/i18n/core";
import { view, withPlayers } from "@/lib/games/service";
import { GameBoard } from "@/components/GameBoard";
import { aiName, gameLabels } from "@/lib/gameLabels";

export const dynamic = "force-dynamic";

export default async function WatchGame({ params }: { params: Promise<{ id: string }> }) {
  const { clubId } = await requireStaff();
  const { id } = await params;
  const g = await db.game.findFirst({ where: { id, clubId }, include: withPlayers });
  if (!g) notFound();
  const locale = await getLocale();
  const t = makeT(locale);
  const ai = aiName(t, g.aiLevel);
  const v = view(g, null, ai);
  return (
    <div>
      <PageHeader title={`${v.white} – ${v.black}`} sub={g.mode === "ai" ? t("Game against the computer") : t("Game with a classmate")}>
        <Link href="/admin/games" className="btn-secondary btn-sm">← {t("All games")}</Link>
      </PageHeader>
      <div className="card"><GameBoard initial={v} labels={gameLabels(t)} locale={locale} aiName={ai} spectator /></div>
    </div>
  );
}
