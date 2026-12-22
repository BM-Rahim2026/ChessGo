"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export type SideItem = { href: string; label: string; icon?: string; badge?: number; section?: string };

const isActive = (path: string, href: string, all: SideItem[]) => {
  if (path === href) return true;
  if (!path.startsWith(href + "/")) return false;
  // The most specific matching item wins (e.g. /admin/games/play over /admin/games).
  return !all.some((i) => i.href !== href && i.href.startsWith(href + "/") && (path === i.href || path.startsWith(i.href + "/")));
};

/** Panel menu: grouped in sections, current page highlighted; on phones it folds into a Menu button. */
export function SideNav({ items, menuLabel }: { items: SideItem[]; menuLabel: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const sections: { title?: string; items: SideItem[] }[] = [];
  for (const i of items) {
    const last = sections[sections.length - 1];
    if (last && last.title === i.section) last.items.push(i);
    else sections.push({ title: i.section, items: [i] });
  }
  const current = items.find((i) => isActive(path, i.href, items));
  const fold = items.length > 6;
  return (
    <div className="px-2 pb-2">
      {fold && (
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
          className="mb-1 flex min-h-[44px] w-full items-center justify-between rounded-control border border-ink/15 bg-white px-3 text-[15px] font-semibold text-forest md:hidden">
          <span>☰ {current ? `${current.icon ?? ""} ${current.label}` : menuLabel}</span><span aria-hidden>{open ? "▴" : "▾"}</span>
        </button>
      )}
      <nav className={fold ? `${open ? "block" : "hidden"} md:block` : "flex gap-1 overflow-x-auto md:block"}>
        {sections.map((s, k) => (
          <div key={k} className={fold ? "mb-2" : "contents md:block"}>
            {s.title && <div className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-ink-soft">{s.title}</div>}
            {s.items.map((n) => {
              const active = isActive(path, n.href, items);
              return (
                <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
                  className={`flex min-h-[40px] items-center whitespace-nowrap rounded-control px-3 text-[15px] ${active ? "bg-forest font-semibold text-white" : "text-ink hover:bg-mint hover:text-forest"}`}>
                  <span className="mr-2 inline-block w-5 text-center" aria-hidden>{n.icon}</span>
                  <span className="flex-1">{n.label}</span>
                  {!!n.badge && <span className={`ml-2 min-w-6 rounded-full px-1.5 text-center text-xs font-bold leading-5 ${active ? "bg-white text-forest" : "bg-red-600 text-white"}`}>{n.badge}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </div>
  );
}
