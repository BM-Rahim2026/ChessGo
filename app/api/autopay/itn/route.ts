import { parseItn, itnResponse, applyItn } from "@/lib/autopay";

export const dynamic = "force-dynamic";

/** Autopay ITN: payment status notifications. Autopay retries until we confirm. */
export async function POST(req: Request) {
  let b64 = "";
  try {
    const fd = await req.formData();
    b64 = String(fd.get("transactions") ?? "");
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  let itn: ReturnType<typeof parseItn> = null;
  try { itn = parseItn(b64); } catch { itn = null; }
  if (!itn) {
    console.error("[autopay:itn] rejected: bad signature or not configured");
    return new Response("Bad signature", { status: 400 });
  }
  const results: { orderID: string; ok: boolean }[] = [];
  for (const t of itn.transactions) {
    let ok = false;
    try { ok = await applyItn(t); } catch (e) { console.error("[autopay:itn]", t.orderID, (e as Error).message); }
    results.push({ orderID: t.orderID, ok });
  }
  return new Response(itnResponse(itn.serviceID, results), { headers: { "content-type": "application/xml; charset=utf-8" } });
}
