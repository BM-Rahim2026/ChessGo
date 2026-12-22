import { Shell } from "@/components/Shell";
import { portalContext } from "@/lib/portal";
import { getT } from "@/lib/i18n/server";
import { db } from "@/lib/db";
import { unreadCount } from "@/lib/notify";

/** Games that need the student: their turn, or a challenge waiting for an answer. */
async function playBadge(studentId: string) {
  const games = await db.game.findMany({
    where: { status: { in: ["pending", "active"] }, OR: [{ whiteId: studentId }, { blackId: studentId }] },
    select: { status: true, fen: true, whiteId: true, createdById: true },
  });
  return games.filter((g) => (g.status === "pending" ? g.createdById !== studentId : g.fen.split(" ")[1] === (g.whiteId === studentId ? "w" : "b"))).length;
}

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const { user, club, student } = await portalContext();
  const t = await getT();
  const [waiting, unreadNotes] = await Promise.all([student ? playBadge(student.id) : 0, unreadCount(user.id)]);
  const nav = user.role === "student"
    ? [
        { href: "/portal", label: t("My progress"), icon: "★" },
        { href: "/portal/puzzle", label: t("Daily puzzle"), icon: "🧩" },
        { href: "/portal/play", label: waiting ? `${t("Play")} (${waiting})` : t("Play"), icon: "♞" },
        { href: "/nauka", label: t("Learn to play"), icon: "🎓" },
      ]
    : [{ href: "/portal", label: t("My children"), icon: "☺" }, { href: "/portal/shop", label: t("Club shop"), icon: "🛍" }, { href: "/portal/orders", label: t("My orders"), icon: "📦" }];
  return <Shell title={club.name} sub={user.role === "student" ? t("Student") : t("Parent")} nav={nav} userName={user.name} notifications={{ href: "/portal/notifications", count: unreadNotes }}>{children}</Shell>;
}
