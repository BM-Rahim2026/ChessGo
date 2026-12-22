import { requireStaff } from "@/lib/auth";
import { Shell, type NavItem } from "@/components/Shell";
import { trialDaysLeft } from "@/lib/billing";
import { getT } from "@/lib/i18n/server";
import { db } from "@/lib/db";
import { Assistant } from "@/components/Assistant";
import { unreadCount } from "@/lib/notify";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, club } = await requireStaff();
  const isAdmin = user.role === "club_admin";
  const t = await getT();
  const [unreadMail, newInquiries] = isAdmin
    ? await Promise.all([
        db.mailMessage.count({ where: { clubId: club.id, direction: "in", archived: false, readAt: null } }).catch(() => 0),
        db.formSubmission.count({ where: { clubId: club.id, status: "new" } }).catch(() => 0),
      ])
    : [0, 0];
  const unreadNotes = await unreadCount(user.id);
  // Grouped so people find things by what they want to do.
  const daily = t("Every day"), learn = t("Learning & games"), money = t("Money"), comms = t("Messages"), clubS = t("Club & settings");
  const nav: NavItem[] = [
    { href: "/admin", label: t("Dashboard"), icon: "▦", section: daily },
    { href: "/admin/attendance", label: t("Attendance"), icon: "✓", section: daily },
    { href: "/admin/students", label: t("Students"), icon: "☺", section: daily },
    { href: "/admin/groups", label: t("Groups & schedule"), icon: "◫", section: daily },
    { href: "/admin/puzzles", label: t("Puzzles"), icon: "🧩", section: learn },
    { href: "/admin/games", label: t("Games"), icon: "♞", section: learn },
    { href: "/admin/tournaments", label: t("Tournaments"), icon: "♜", section: learn },
    { href: "/admin/gamification", label: t("XP & badges"), icon: "★", section: learn },
    ...(isAdmin
      ? [
          { href: "/admin/inbox", label: t("Inbox"), icon: "✉", badge: newInquiries, section: comms },
          { href: "/admin/mail", label: t("Mail"), icon: "📨", badge: unreadMail, section: comms },
          { href: "/admin/payments", label: t("Tuition payments"), icon: "💳", section: money },
          { href: "/admin/plans", label: t("Price plans"), icon: "🏷", section: money },
          { href: "/admin/shop", label: t("Shop"), icon: "🛍", section: money },
          { href: "/admin/orders", label: t("Orders"), icon: "📦", section: money },
          { href: "/admin/reports", label: t("Reports"), icon: "📈", section: money },
          { href: "/admin/club", label: t("Club page & news"), icon: "🌐", section: clubS },
          { href: "/admin/staff", label: t("Coaches & staff"), icon: "👤", section: clubS },
          { href: "/admin/crm", label: t("Schools CRM"), icon: "🏫", section: clubS },
          { href: "/admin/import", label: t("Import students"), icon: "⇪", section: clubS },
          { href: "/admin/billing", label: t("Subscription"), icon: "⚙", section: clubS },
        ]
      : []),
  ];
  const days = trialDaysLeft(club.trialEndsAt);
  return (
    <Shell title={club.name} sub={isAdmin ? t("Club admin") : t("Coach")} nav={nav} userName={user.name} notifications={{ href: "/admin/notifications", count: unreadNotes }}>
      {isAdmin && club.billingStatus === "trial" && (
        <div className="mb-4 rounded-control bg-sky-50 px-4 py-2 text-sm text-sky-900">
          {t("Free trial: {n} days left.", { n: days })}
        </div>
      )}
      {children}
      {isAdmin && <Assistant />}
    </Shell>
  );
}
