import Link from "next/link";
import { db } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { getLocale } from "@/lib/i18n/server";

const ICON: Record<string, string> = { registration: "✉", approve: "✅", payment: "💳", order: "📦", game: "♞", badge: "🏅", fee: "🧾", account: "👋" };

/** List of a user's notifications; opening the list marks them read. */
export async function NotificationList({ userId }: { userId: string }) {
  const t = await getT();
  const locale = await getLocale();
  const items = await db.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 100 });
  const unread = items.filter((n) => !n.readAt).map((n) => n.id);
  if (unread.length) await db.notification.updateMany({ where: { id: { in: unread } }, data: { readAt: new Date() } });
  // Keep the list short: drop read notifications older than 90 days.
  await db.notification.deleteMany({ where: { userId, readAt: { not: null }, createdAt: { lt: new Date(Date.now() - 90 * 86400_000) } } }).catch(() => {});
  const fmt = new Intl.DateTimeFormat(locale === "pl" ? "pl-PL" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Warsaw" });
  return (
    <div>
      <h1 className="h1 mb-4">{t("Notifications")}</h1>
      {items.length === 0 ? <p className="muted">{t("No notifications yet.")}</p> : (
        <ul className="card divide-y divide-ink/10 p-0">
          {items.map((n) => {
            const isNew = unread.includes(n.id);
            const inner = (
              <div className={`flex gap-3 px-4 py-3 ${isNew ? "bg-mint/60" : ""}`}>
                <span className="text-xl" aria-hidden>{ICON[n.kind] ?? "🔔"}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className={isNew ? "font-semibold text-forest" : "text-ink"}>{n.title}</span>
                    <span className="text-xs text-ink-soft">{isNew && <b className="mr-2 text-red-600">{t("New")}</b>}{fmt.format(n.createdAt)}</span>
                  </div>
                  {n.body && <p className="text-sm text-ink-soft">{n.body}</p>}
                </div>
              </div>
            );
            return <li key={n.id}>{n.href ? <Link href={n.href} className="block hover:bg-mint">{inner}</Link> : inner}</li>;
          })}
        </ul>
      )}
    </div>
  );
}
