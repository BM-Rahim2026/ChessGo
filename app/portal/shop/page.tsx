import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { portalContext } from "@/lib/portal";
import { placeOrder, startCheckout, cancelOrder, StockError } from "@/lib/shop";
import { logStripeError } from "@/lib/stripe";
import { startAutopay } from "@/lib/autopay";
import { onlineProvider } from "@/lib/payments";
import { appUrl } from "@/lib/appUrl";
import { PageHeader, Empty } from "@/components/ui";
import { money, optStr } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

async function order(fd: FormData) {
  "use server";
  const { parent, club } = await portalContext();
  if (!parent) redirect("/portal");
  const lines = [...fd.entries()]
    .filter(([k]) => k.startsWith("qty_"))
    .map(([k, v]) => ({ variantId: k.slice(4), qty: Math.trunc(Number(v)) || 0 }));
  const provider = onlineProvider();
  const method = fd.get("method") === "online" && provider ? provider : "at_club";
  let o;
  try {
    o = await placeOrder(club.id, parent.id, lines, method, optStr(fd.get("note")));
  } catch (e) {
    if (e instanceof StockError) redirect(`/portal/shop?error=${encodeURIComponent((await getT())(e.message, e.vars))}`);
    throw e;
  }
  if (method !== "at_club") {
    let url: string;
    try {
      url = method === "autopay"
        ? await startAutopay({ clubId: club.id, orderId: o.id, amountCts: o.totalCts, currency: club.currency })
        : await startCheckout(o.id, appUrl());
    } catch (e) {
      logStripeError("shop-checkout", e);
      await cancelOrder(o.id);
      redirect(`/portal/shop?error=${encodeURIComponent((await getT())("Online payment is unavailable right now. Please choose pay at club."))}`);
    }
    redirect(url);
  }
  redirect(`/portal/orders?placed=${o.id}`);
}

export default async function Shop({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { club, parent } = await portalContext();
  if (!parent) redirect("/portal");
  const { error } = await searchParams;
  const t = await getT();
  const items = await db.shopItem.findMany({ where: { clubId: club.id, active: true }, include: { variants: { orderBy: { label: "asc" } } }, orderBy: [{ category: "asc" }, { name: "asc" }] });
  const provider = onlineProvider();
  return (
    <div>
      <PageHeader title={t("Club shop")} sub={t("Pick quantities, then choose how to pay.")} />
      {error && <p className="mb-4 rounded-control bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {items.length === 0 ? <Empty>{t("The shop is empty right now.")}</Empty> : (
        <form action={order}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((it) => (
              <div key={it.id} className="card flex flex-col">
                {it.imageUrl ? <img src={it.imageUrl} alt="" className="mb-3 h-40 w-full rounded object-cover" /> : <div className="mb-3 flex h-40 items-center justify-center rounded-control bg-mint text-5xl">{it.category === "tshirt" ? "👕" : it.category === "book" ? "📘" : "♟"}</div>}
                <div className="flex items-baseline justify-between"><h2 className="font-semibold">{it.name}</h2><span className="font-semibold">{money(it.priceCts, club.currency)}</span></div>
                {it.description && <p className="muted mt-1">{it.description}</p>}
                <div className="mt-3 space-y-1">
                  {it.variants.map((v) => (
                    <label key={v.id} className="flex items-center justify-between gap-2 text-sm">
                      <span>{v.label} {v.stock === 0 ? <span className="text-red-700">· {t("sold out")}</span> : v.stock < 3 ? <span className="text-amber-800">· {t("{n} left", { n: v.stock })}</span> : null}</span>
                      <input className="input w-20 py-1" type="number" name={`qty_${v.id}`} min={0} max={Math.min(v.stock, 20)} defaultValue={0} disabled={v.stock === 0} aria-label={`${it.name} ${v.label}: ${t("quantity")}`} />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="card mt-6 space-y-3">
            <h2 className="h2">{t("Payment")}</h2>
            {provider && <label className="flex items-center gap-2 text-sm"><input type="radio" name="method" value="online" defaultChecked /> {provider === "autopay" ? t("Pay now online (BLIK, bank transfer, card)") : t("Pay now by card (Stripe)")}</label>}
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="method" value="at_club" defaultChecked={!provider} /> {t("Pay at the club when collecting")}</label>
            <input className="input" name="note" placeholder={t("Note for the club (optional)")} maxLength={300} />
            <p className="muted">{t("By placing an order you accept the")} <a href="/regulamin" target="_blank" className="font-semibold text-forest underline">{t("Terms of service")}</a>{t(", including pickup at the club and the 14-day right of withdrawal.")}</p>
            <button className="btn btn-lg">{t("Place order")}</button>
          </div>
        </form>
      )}
    </div>
  );
}
