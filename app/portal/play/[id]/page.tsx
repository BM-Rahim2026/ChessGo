import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { portalContext } from "@/lib/portal";
import { PageHeader } from "@/components/ui";
import { getLocale } from "@/lib/i18n/server";
import { makeT } from "@/lib/i18n/core";
import { view, withPlayers } from "@/lib/games/service";
import { GameBoard } from "@/components/GameBoard";
import { aiName, gameLabels } from "@/lib/gameLabels";

export const dynamic = "force-dynamic";

export default async function GamePage({ params }: { params: Promise<{ id: string }> }) {
  const { student } = await portalContext();
  if (!student) redirect("/portal");
  const { id } = await params;
  const g = await db.game.findFirst({ where: { id, OR: [{ whiteId: student.id }, { blackId: student.id }] }, include: withPlayers });
  if (!g) notFound();
  const locale = await getLocale();
  const t = makeT(locale);
  const ai = aiName(t, g.aiLevel);
  const v = view(g, { studentId: student.id }, ai);
  return (
    <div>
      <PageHeader title={`${v.white} – ${v.black}`} sub={g.mode === "ai" ? t("Game against the computer") : t("Game with a classmate")}>
        <Link href="/portal/play" className="btn-secondary btn-sm">← {t("All games")}</Link>
      </PageHeader>
      <div className="card-learner">
        <GameBoard initial={v} labels={gameLabels(t)} locale={locale} aiName={ai} />
      </div>
      {g.status === "finished" && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/portal/play" className="btn">▶ {t("Play again")}</Link>
        </div>
      )}
    </div>
  );
}
