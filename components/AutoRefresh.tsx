"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-render the server page every few seconds (e.g. while waiting for a challenge to be accepted). */
export function AutoRefresh({ every = 8000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, every);
    return () => clearInterval(id);
  }, [router, every]);
  return null;
}
