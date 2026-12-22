import "server-only";
import { db } from "./db";
import { appUrl } from "./appUrl";
import { notifyAdmins } from "./notify";

/**
 * Autopay (Blue Media) payment gateway: BLIK, pay-by-link bank transfers and cards.
 * Formats follow Autopay's official SDK (bluepayment-plugin/bm-sdk):
 *  - every hash is SHA-256 over the values joined with "|", followed by "|" + shared key;
 *  - start: POST form to <gateway>/payment, hashed fields in order
 *    ServiceID, OrderID, Amount, Description, Currency, CustomerEmail (empty ones skipped);
 *  - ITN: POST field "transactions" = base64 XML; hash over all values in document order;
 *    we answer with a signed <confirmationList>;
 *  - return page: GET ServiceID, OrderID, Hash = hash(ServiceID, OrderID).
 */

import { cfg, autopayHash, sameHash, startFields, autopayEnabled, validEmail } from "./autopayCore";
export { autopayEnabled, autopayMode, autopayHash, cleanDescription, startFields, xmlLeaves, parseItn, itnResponse, type ItnTransaction } from "./autopayCore";
import type { ItnTransaction } from "./autopayCore";

/** Creates a payment attempt and returns our URL that forwards the browser to Autopay. */
export async function startAutopay(p: { clubId: string; feeId?: string; orderId?: string; amountCts: number; currency: string }) {
  if (!autopayEnabled()) throw new Error("Autopay is not configured");
  const pay = await db.onlinePayment.create({ data: { clubId: p.clubId, feeId: p.feeId, orderId: p.orderId, amountCts: p.amountCts, currency: p.currency.toUpperCase() } });
  return `/api/autopay/start/${pay.id}`;
}

/** What to send for one payment attempt (description and payer e-mail come from the fee/order). */
export async function paymentForm(paymentId: string) {
  const pay = await db.onlinePayment.findUnique({ where: { id: paymentId } });
  if (!pay || pay.status !== "started") return null;
  let description = "Platnosc";
  let email: string | null | undefined;
  if (pay.feeId) {
    const f = await db.feeInvoice.findUnique({ where: { id: pay.feeId }, include: { club: true, student: { include: { parents: { include: { parent: true } } } } } });
    if (!f || f.paidAt) return null;
    description = `${f.title ?? "Oplata za zajecia"} ${f.student.firstName} ${f.period} ${f.club.name}`;
    email = f.student.parents.map((x) => x.parent.email).find((e) => validEmail(e));
  } else if (pay.orderId) {
    const o = await db.order.findUnique({ where: { id: pay.orderId }, include: { club: true, parent: true } });
    if (!o || o.paymentStatus !== "unpaid" || o.status === "cancelled") return null;
    description = `Zamowienie ${o.id.slice(-6).toUpperCase()} ${o.club.name}`;
    email = o.parent.email;
  }
  return startFields({ orderId: pay.id, amountCts: pay.amountCts, currency: pay.currency, description, email });
}

/** Applies one verified ITN transaction. Returns false when the order is unknown or the amount does not match. */
export async function applyItn(t: ItnTransaction) {
  const pay = await db.onlinePayment.findUnique({ where: { id: t.orderID } });
  if (!pay) return false;
  if (t.amount && Math.round(parseFloat(t.amount) * 100) !== pay.amountCts) return false;
  const status = t.paymentStatus === "SUCCESS" ? "paid" : t.paymentStatus === "FAILURE" ? "failed" : "pending";
  if (pay.status === "paid") return true; // already done; repeated ITNs are normal
  await db.onlinePayment.update({ where: { id: pay.id }, data: { status, remoteId: t.remoteID ?? pay.remoteId } });
  if (status !== "paid") return true;
  if (pay.feeId) {
    const r = await db.feeInvoice.updateMany({ where: { id: pay.feeId, paidAt: null }, data: { paidAt: new Date(), method: "autopay" } });
    if (r.count) {
      const f = await db.feeInvoice.findUnique({ where: { id: pay.feeId }, include: { student: true, club: true } });
      if (f) await notifyAdmins(f.clubId, { kind: "payment", title: `Opłacono online: ${f.student.firstName} ${f.student.lastName}`, body: `${(f.amountCts / 100).toFixed(2)} ${f.club.currency.toUpperCase()} · ${f.title ?? f.period}`, href: "/admin/payments" });
    }
  } else if (pay.orderId) {
    const r = await db.order.updateMany({ where: { id: pay.orderId, paymentStatus: "unpaid" }, data: { paymentStatus: "paid", paidAt: new Date() } });
    if (r.count) {
      const o = await db.order.findUnique({ where: { id: pay.orderId }, include: { parent: true, club: true } });
      if (o) await notifyAdmins(o.clubId, { kind: "order", title: `Zamówienie opłacone: ${o.parent.firstName} ${o.parent.lastName}`, body: `${(o.totalCts / 100).toFixed(2)} ${o.club.currency.toUpperCase()}`, href: "/admin/orders" });
    }
  }
  return true;
}

/** Return page check: where to send the parent back to after paying. */
export async function returnTarget(q: { ServiceID?: string; OrderID?: string; Hash?: string }, c = cfg()) {
  if (!c || !q.ServiceID || !q.OrderID || !q.Hash) return null;
  if (q.ServiceID !== c.serviceId || !sameHash(autopayHash([q.ServiceID, q.OrderID], c.key), q.Hash)) return null;
  const pay = await db.onlinePayment.findUnique({ where: { id: q.OrderID } });
  if (!pay) return null;
  if (pay.feeId) {
    const f = await db.feeInvoice.findUnique({ where: { id: pay.feeId }, select: { payToken: true } });
    return f?.payToken ? `${appUrl()}/pay/${f.payToken}?returned=1` : null;
  }
  if (pay.orderId) return `${appUrl()}/portal/orders?returned=${pay.orderId}`;
  return null;
}
