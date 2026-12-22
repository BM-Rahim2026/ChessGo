import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/ui";
import { AssistantCard } from "@/components/Assistant";
import { money, dayKey } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

/** 1 = Monday … 7 = Sunday, in Polish time. */
function weekdayToday() {
  const d = new Date(`${dayKey()}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

function Tile({ href, label, value, hint }: { href: string; label: string; value: React.ReactNode; hint?: string }) {
  return (
    <Link href={href} className="card block transition hover:-translate-y-0.5 hover:border-forest/40 hover:shadow-md">
      <div className="label">{label}</div>
      <div className="font-display text-2xl font-semibold text-forest">{value}</div>
      {hint && <div className="muted mt-1">{hint}</div>}
      <div className="mt-2 text-sm font-semibold text-brand">→</div>
    </Link>
  );
}

export default async function Dashboard() {
  const t = await getT();
  const { clubId, club, user } = await requireStaff();
  const isAdmin = user.role === "club_admin";
  const now = new Date();
  const today = dayKey();
  const [active, inactive, groups, newSubs, toApprove, overdue, openOrders, unreadMail, dailyToday, todaySlots, topXp] = await Promise.all([
    db.student.count({ where: { clubId, status: "active" } }),
    db.student.count({ where: { clubId, status: "inactive" } }),
    db.group.count({ where: { clubId } }),
    db.formSubmission.count({ where: { clubId, status: "new" } }),
    db.formSubmission.count({ where: { clubId, status: { not: "converted" }, emailConfirmedAt: { not: null } } }),
    db.feeInvoice.aggregate({ where: { clubId, paidAt: null, dueDate: { lt: now } }, _sum: { amountCts: true }, _count: true }),
    db.order.count({ where: { clubId, status: { in: ["pending", "ready"] } } }),
    db.mailMessage.count({ where: { clubId, direction: "in", archived: false, readAt: null } }).catch(() => 0),
    db.puzzle.count({ where: { clubId, dailyDate: today } }),
    db.scheduleSlot.findMany({
      where: { weekday: weekdayToday(), group: { clubId, ...(isAdmin ? {} : { coachId: user.id }) } },
      include: { group: { include: { lessons: { where: { date: new Date(`${today}T00:00:00.000Z`) }, include: { _count: { select: { attendance: true } } } } } } },
      orderBy: { startTime: "asc" },
    }),
    db.student.findMany({ where: { clubId, status: "active" }, orderBy: { xp: "desc" }, take: 5, include: { group: true } }),
  ]);

  // What needs doing, most urgent first. Each item links straight to the place where it is done.
  const todo: { icon: string; text: string; href: string; action: string }[] = [];
  for (const s of todaySlots) {
    const done = (s.group.lessons[0]?._count.attendance ?? 0) > 0;
    if (!done) todo.push({ icon: "✓", text: t("Today {time}: take attendance for {group}", { time: s.startTime, group: s.group.name }), href: `/admin/attendance?group=${s.groupId}&date=${today}`, action: t("Take attendance") });
  }
  if (isAdmin) {
    if (toApprove) todo.push({ icon: "✅", text: t("{n} parent account(s) waiting for your approval", { n: toApprove }), href: "/admin/inbox", action: t("Approve") });
    if (newSubs) todo.push({ icon: "✉", text: t("{n} new registration(s) or trial request(s)", { n: newSubs }), href: "/admin/inbox", action: t("Open inbox") });
    if (unreadMail) todo.push({ icon: "📨", text: t("{n} unread email(s)", { n: unreadMail }), href: "/admin/mail", action: t("Read") });
    if (overdue._count) todo.push({ icon: "💳", text: t("{n} overdue payment(s), {sum} in total", { n: overdue._count, sum: money(overdue._sum.amountCts ?? 0, club.currency) }), href: "/admin/payments", action: t("See who") });
    if (openOrders) todo.push({ icon: "📦", text: t("{n} shop order(s) to hand over", { n: openOrders }), href: "/admin/orders", action: t("Open orders") });
  }
  if (!dailyToday) todo.push({ icon: "🧩", text: t("No daily puzzle for today — students see none"), href: "/admin/puzzles?show=unscheduled", action: t("Pick a puzzle") });

  const quick = [
    { href: "/admin/attendance", icon: "✓", label: t("Take attendance") },
    ...(isAdmin ? [{ href: "/admin/students#add", icon: "➕", label: t("Add student") }] : []),
    { href: "/admin/puzzles#new", icon: "🧩", label: t("New puzzle") },
    { href: "/admin/games/play", icon: "♞", label: t("Play a game") },
    ...(isAdmin ? [{ href: "/admin/mail", icon: "📨", label: t("Write to parents") }, { href: "/admin/payments", icon: "💳", label: t("Payments") }] : []),
  ];

  return (
    <div>
      <PageHeader title={t("Welcome, {name}", { name: user.name.split(" ")[0] })} sub={club.name} />

      <div className="card mb-6">
        <h2 className="h2 mb-3">{t("To do")}</h2>
        {todo.length === 0 ? (
          <p className="text-forest">✓ {t("All done — nothing waiting for you.")}</p>
        ) : (
          <ul className="divide-y divide-ink/10">
            {todo.map((x, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex items-center gap-2"><span className="w-6 text-center text-lg" aria-hidden>{x.icon}</span>{x.text}</span>
                <Link href={x.href} className="btn btn-sm">{x.action} →</Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <h2 className="h2 mb-3">{t("Quick actions")}</h2>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {quick.map((q) => (
          <Link key={q.href} href={q.href} className="card flex flex-col items-center gap-1 p-4 text-center font-semibold text-forest transition hover:-translate-y-0.5 hover:bg-mint">
            <span className="text-2xl" aria-hidden>{q.icon}</span>{q.label}
          </Link>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile href="/admin/students" label={t("Active students")} value={active} hint={t("{n} inactive", { n: inactive })} />
        <Tile href="/admin/groups" label={t("Groups")} value={groups} />
        {isAdmin && <Tile href="/admin/inbox" label={t("New inquiries")} value={newSubs} />}
        {isAdmin && <Tile href="/admin/payments" label={t("Overdue tuition")} value={money(overdue._sum.amountCts ?? 0, club.currency)} hint={t("{n} invoices", { n: overdue._count })} />}
      </div>

      {isAdmin && <div className="mt-6"><AssistantCard /></div>}

      <div className="card mt-6">
        <h2 className="h2 mb-3">{t("Top XP this club")}</h2>
        <table className="table">
          <thead><tr><th>{t("Student")}</th><th>{t("Group")}</th><th className="text-right">{t("XP")}</th></tr></thead>
          <tbody>
            {topXp.map((s) => (
              <tr key={s.id}><td><Link className="text-brand" href={`/admin/students/${s.id}`}>{s.firstName} {s.lastName}</Link></td><td>{s.group?.name ?? "—"}</td><td className="text-right tabular-nums">{s.xp}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
