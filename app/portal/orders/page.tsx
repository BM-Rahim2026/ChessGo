import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { portalContext } from "@/lib/portal";
import { syncCheckout, cancelOrder } from "@/lib/shop";
import { startAutopay, autopayEnabled } from "@/lib/autopay";
import { PageHeader, Pill, Empty } from "@/components/ui";
import { money, fmtDate, str } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

async function cancel(fd: FormData) {
  "use server";
  const { parent } = await portalContext();
  if (!parent) redirect("/portal");
  const o = await db.order.findFirst({ where: { id: str(fd.get("id")), parentId: parent.id, paymentStatus: "unpaid", status: "pending" } });
  if (o) await cancelOrder(o.id);
  redirect("/portal/orders");
}

async function payAgain(fd: FormData) {
  "use server";
  const { parent, club } = await portalContext();
  if (!parent || !autopayEnabled()) redirect("/portal/orders");
  const o = await db.order.findFirst({ where: { id: str(fd.get("id")), parentId: parent.id, paymentMethod: "autopay", paymentStatus: "unpaid", status: "pending" } });
  if (!o) redirect("/portal/orders");
  redirect(await startAutopay({ clubId: club.id, orderId: o.id, amountCts: o.totalCts, currency: club.currency }));
}

export default async function MyOrders({ searchParams }: { searchParams: Promise<{ placed?: string; paid?: string; session_id?: string; cancelled?: string; returned?: string }> }) {
  const { parent, club } = await portalContext();
  if (!parent) redirect("/portal");
  const sp = await searchParams;
  // Confirm payment on return from Stripe, even before the webhook lands.
  if (sp.session_id) {
    const own = await db.order.findFirst({ where: { stripeSessionId: sp.session_id, parentId: parent.id } });
    if (own) await syncCheckout(sp.session_id).catch(() => null);
  }
  if (sp.cancelled) {
    const o = await db.order.findFirst({ where: { id: sp.cancelled, parentId: parent.id, paymentMethod: "stripe", paymentStatus: "unpaid" } });
    if (o) await cancelOrder(o.id);
  }
  let returned: "paid" | "pending" | "failed" | null = null;
  if (sp.returned) {
    const o = await db.order.findFirst({ where: { id: sp.returned, parentId: parent.id } });
    const last = o ? await db.onlinePayment.findFirst({ where: { orderId: o.id }, orderBy: { createdAt: "desc" } }) : null;
    returned = o?.paymentStatus === "paid" ? "paid" : last?.status === "failed" ? "failed" : "pending";
  }
  const t = await getT();
  const orders = await db.order.findMany({ where: { parentId: parent.id }, include: { lines: true }, orderBy: { createdAt: "desc" } });
  return (
    <div>
      <PageHeader title={t("My orders")} />
      {sp.placed && <p className="mb-4 rounded-control bg-mint p-3 text-sm text-forest">{t("Order placed! Pay and collect it at the club.")}</p>}
      {sp.paid && <p className="mb-4 rounded-control bg-mint p-3 text-sm text-forest">{t("Thank you, payment received. We'll tell you when it's ready to collect.")}</p>}
      {returned === "paid" && <p className="mb-4 rounded-control bg-mint p-3 text-sm text-forest">{t("Thank you, payment received. We'll tell you when it's ready to collect.")}</p>}
      {returned === "pending" && <p className="mb-4 rounded-control bg-amber-50 p-3 text-sm text-amber-900">{t("Thank you! We are waiting for the bank to confirm the payment. Refresh this page in a minute.")}</p>}
      {returned === "failed" && <p className="mb-4 rounded-control bg-red-50 p-3 text-sm text-red-800">{t("The payment did not go through. You can try again or cancel the order.")}</p>}
      {sp.cancelled && <p className="mb-4 rounded-control bg-amber-50 p-3 text-sm text-amber-900">{t("Payment cancelled; the order was cancelled.")}</p>}
      {orders.length === 0 ? <Empty>{t("No orders yet.")}</Empty> : (
        <div className="space-y-3">
          {orders.map((o) => (
            <div key={o.id} className="card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{t("Order")} #{o.id.slice(-6).toUpperCase()} <span className="muted font-normal">· {fmtDate(o.createdAt)}</span></div>
                  <ul className="mt-1 text-sm">{o.lines.map((l) => <li key={l.id}>{l.qty} × {l.name}</li>)}</ul>
                </div>
                <div className="text-right">
                  <div className="font-semibold">{money(o.totalCts, club.currency)}</div>
                  <div className="mt-1 flex gap-1"><Pill v={o.paymentStatus} /><Pill v={o.status} /></div>
                </div>
              </div>
              {o.status === "pending" && o.paymentStatus === "unpaid" && (
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  {o.paymentMethod === "autopay" && autopayEnabled() && <form action={payAgain}><input type="hidden" name="id" value={o.id} /><button className="btn btn-sm">{t("Pay online")}</button></form>}
                  <form action={cancel}><input type="hidden" name="id" value={o.id} /><button className="text-xs text-red-600 underline">{t("Cancel order")}</button></form>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
