import { NextResponse } from "next/server";
import { returnTarget } from "@/lib/autopay";
import { appUrl } from "@/lib/appUrl";

export const dynamic = "force-dynamic";

/** Where Autopay sends the parent back after paying (set as the return address in the Autopay panel). */
export async function GET(req: Request) {
  const q = Object.fromEntries(new URL(req.url).searchParams);
  const to = await returnTarget(q).catch(() => null);
  return NextResponse.redirect(to ?? `${appUrl()}/portal`, 303);
}
