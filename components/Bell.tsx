"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** The bell in the panel header. Refreshes its count on every page change and every 30 s. */
export function Bell({ href, initial, label, labelNew }: { href: string; initial: number; label: string; labelNew: string }) {
  const path = usePathname();
  const [count, setCount] = useState(initial);
  useEffect(() => {
    let alive = true;
    const load = () => fetch("/api/notifications", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (alive && d) setCount(d.count); }).catch(() => {});
    // On the list itself everything is being marked read.
    if (path === href) setCount(0); else load();
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 30_000);
    return () => { alive = false; clearInterval(id); };
  }, [path, href]);
  const shown = path === href ? 0 : count;
  const text = shown ? labelNew.replace("{n}", String(shown)) : label;
  return (
    <Link href={href} aria-label={text} title={text} className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-ink/10 bg-white text-lg hover:bg-mint">
      <span aria-hidden>🔔</span>
      {shown > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1 text-center text-xs font-bold leading-5 text-white">{shown > 99 ? "99+" : shown}</span>}
    </Link>
  );
}
