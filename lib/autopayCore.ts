import { createHash, timingSafeEqual } from "node:crypto";

/** Pure Autopay helpers (no database), see lib/autopay.ts for the format notes. */

export type AutopayConfig = { serviceId: string; key: string; test: boolean; gateway: string };

export const cfg = (): AutopayConfig | null => {
  const serviceId = process.env.AUTOPAY_SERVICE_ID?.trim();
  const key = process.env.AUTOPAY_SHARED_KEY?.trim();
  if (!serviceId || !key) return null;
  const test = /^(1|true|yes)$/i.test(process.env.AUTOPAY_TEST?.trim() ?? "");
  return { serviceId, key, test, gateway: test ? "https://testpay.autopay.eu" : "https://pay.autopay.eu" };
};

export const autopayEnabled = () => cfg() !== null;
export const autopayMode = () => (cfg()?.test ? "test" : "live");

export function autopayHash(values: (string | number | null | undefined)[], key: string) {
  const parts = values.map((v) => (v == null ? "" : String(v))).filter((v) => v.length > 0);
  return createHash("sha256").update([...parts, key].join("|"), "utf8").digest("hex");
}

const sameHash = (a: string, b: string) => {
  const x = Buffer.from(a.toLowerCase()), y = Buffer.from(b.toLowerCase());
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Autopay accepts a limited character set in Description; keep it short and plain. */
export function cleanDescription(s: string) {
  return s.replace(/[–—]/g, "-").replace(/[^0-9A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż .,\-/]/g, "").replace(/\s+/g, " ").trim().slice(0, 79);
}

export const validEmail = (e?: string | null) => (e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : undefined);

/** Hidden form fields for the redirect to the gateway (field order = hash order). */
export function startFields(p: { orderId: string; amountCts: number; description: string; currency: string; email?: string | null }, c = cfg()) {
  if (!c) throw new Error("Autopay is not configured");
  const fields: [string, string][] = [
    ["ServiceID", c.serviceId],
    ["OrderID", p.orderId],
    ["Amount", (p.amountCts / 100).toFixed(2)],
    ["Description", cleanDescription(p.description)],
    ["Currency", p.currency.toUpperCase()],
  ];
  const email = validEmail(p.email);
  if (email) fields.push(["CustomerEmail", email]);
  const nonEmpty = fields.filter(([, v]) => v);
  nonEmpty.push(["Hash", autopayHash(nonEmpty.map(([, v]) => v), c.key)]);
  return { action: `${c.gateway}/payment`, fields: nonEmpty };
}

// ---------- ITN (payment status notification) ----------

const unescapeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Leaf elements of a small XML document, in document order. */
export function xmlLeaves(xml: string) {
  const body = xml.replace(/<\?xml[^>]*\?>/, "").replace(/<!--[\s\S]*?-->/g, "");
  const out: { path: string; name: string; value: string }[] = [];
  const stack: string[] = [];
  let text = "";
  let leafOpen = false; // true while inside an element that has no child elements yet
  for (const m of body.matchAll(/<(\/?)([A-Za-z_][\w.-]*)[^>]*?(\/?)>|([^<]+)/g)) {
    if (m[4] !== undefined) { text += m[4]; continue; }
    const [, close, name, self] = m;
    if (close) {
      if (stack.pop() !== name) throw new Error("Bad XML");
      if (leafOpen) out.push({ path: [...stack, name].join("/"), name, value: unescapeXml(text.trim()) });
      leafOpen = false;
    } else if (!self) {
      stack.push(name);
      leafOpen = true;
    } else leafOpen = false;
    text = "";
  }
  if (stack.length) throw new Error("Bad XML");
  return out;
}

export type ItnTransaction = { orderID: string; remoteID?: string; amount?: string; currency?: string; paymentStatus?: string };

/** Verifies an ITN message; returns the transactions or null when the signature is wrong. */
export function parseItn(base64: string, c = cfg()) {
  if (!c) return null;
  const xml = Buffer.from(base64, "base64").toString("utf8");
  const leaves = xmlLeaves(xml);
  const hash = leaves.find((l) => l.path.endsWith("hash") && !l.path.includes("transaction/"))?.value ?? "";
  const serviceID = leaves.find((l) => l.name === "serviceID")?.value ?? "";
  const signed = leaves.filter((l) => !(l.name === "hash" && !l.path.includes("transaction/")));
  if (!hash || serviceID !== c.serviceId || !sameHash(autopayHash(signed.map((l) => l.value), c.key), hash)) return null;
  const txs: ItnTransaction[] = [];
  for (const l of leaves) {
    if (!l.path.includes("transactions/transaction/")) continue;
    if (l.name === "orderID") txs.push({ orderID: l.value });
    const cur = txs[txs.length - 1];
    if (cur && ["remoteID", "amount", "currency", "paymentStatus"].includes(l.name)) (cur as Record<string, string>)[l.name] = l.value;
  }
  return { serviceID, transactions: txs };
}

export function itnResponse(serviceID: string, txs: { orderID: string; ok: boolean }[], c = cfg()) {
  if (!c) throw new Error("Autopay is not configured");
  const values: string[] = [serviceID];
  let items = "";
  for (const t of txs) {
    const conf = t.ok ? "CONFIRMED" : "NOTCONFIRMED";
    values.push(t.orderID, conf);
    items += `<transactionConfirmed><orderID>${t.orderID}</orderID><confirmation>${conf}</confirmation></transactionConfirmed>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?><confirmationList><serviceID>${serviceID}</serviceID><transactionsConfirmations>${items}</transactionsConfirmations><hash>${autopayHash(values, c.key)}</hash></confirmationList>`;
}


export { sameHash };
