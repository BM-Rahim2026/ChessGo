import { test } from "node:test";
import assert from "node:assert/strict";
import { autopayHash, startFields, parseItn, itnResponse, xmlLeaves, cleanDescription, type AutopayConfig } from "./autopayCore";

const c: AutopayConfig = { serviceId: "100123", key: "sekretnyKlucz", test: true, gateway: "https://testpay.autopay.eu" };

test("start form: fields in Autopay order, signed", () => {
  const f = startFields({ orderId: "abc123", amountCts: 8500, description: "Oplata za zajecia Ola 2026-12", currency: "pln", email: "rodzic@example.com" }, c);
  assert.equal(f.action, "https://testpay.autopay.eu/payment");
  assert.deepEqual(f.fields.map(([k]) => k), ["ServiceID", "OrderID", "Amount", "Description", "Currency", "CustomerEmail", "Hash"]);
  assert.equal(f.fields[2][1], "85.00");
  assert.equal(f.fields.at(-1)![1], "7df7116d0c4fa05100040423675f9bc938d742f39393b980043feec0091eb571");
});

test("start form: bad e-mail left out of fields and hash", () => {
  const f = startFields({ orderId: "abc123", amountCts: 8500, description: "x", currency: "PLN", email: "nope" }, c);
  assert.ok(!f.fields.some(([k]) => k === "CustomerEmail"));
  assert.equal(f.fields.at(-1)![1], autopayHash(["100123", "abc123", "85.00", "x", "PLN"], c.key));
});

test("description is cleaned and shortened", () => {
  assert.equal(cleanDescription("Opłata – Zoë <b>\"styczeń\"</b>"), "Opłata - Zo bstyczeń/b");
  assert.equal(cleanDescription("a".repeat(120)).length, 79);
});

const itnXml = (hash: string, status = "SUCCESS") => `<?xml version="1.0" encoding="UTF-8"?>
<transactionList><serviceID>100123</serviceID><transactions><transaction>
<orderID>abc123</orderID><remoteID>91113GHJ</remoteID><amount>85.00</amount><currency>PLN</currency><gatewayID>106</gatewayID>
<paymentDate>20261222101500</paymentDate><paymentStatus>${status}</paymentStatus><paymentStatusDetails>AUTHORIZED</paymentStatusDetails>
</transaction></transactions><hash>${hash}</hash></transactionList>`;
const b64 = (s: string) => Buffer.from(s).toString("base64");

test("ITN with a valid hash is accepted", () => {
  const r = parseItn(b64(itnXml("eb90864ba9fec12054dd6d484268d56ace911387a3338ad9a306cd58877ec7f9")), c);
  assert.ok(r);
  assert.deepEqual(r!.transactions, [{ orderID: "abc123", remoteID: "91113GHJ", amount: "85.00", currency: "PLN", paymentStatus: "SUCCESS" }]);
});

test("ITN with a wrong hash or changed status is rejected", () => {
  assert.equal(parseItn(b64(itnXml("00")), c), null);
  assert.equal(parseItn(b64(itnXml("eb90864ba9fec12054dd6d484268d56ace911387a3338ad9a306cd58877ec7f9", "FAILURE")), c), null);
  assert.equal(parseItn(b64(itnXml("eb90864ba9fec12054dd6d484268d56ace911387a3338ad9a306cd58877ec7f9")), { ...c, serviceId: "999" }), null);
});

test("ITN customer data is part of the hash", () => {
  const xml = (h: string) => `<?xml version="1.0" encoding="UTF-8"?><transactionList><serviceID>100123</serviceID><transactions><transaction><orderID>o1</orderID><amount>1.00</amount><customerData><fName>Jan</fName><lName></lName></customerData><paymentStatus>PENDING</paymentStatus></transaction></transactions><hash>${h}</hash></transactionList>`;
  const h = autopayHash(["100123", "o1", "1.00", "Jan", "PENDING"], c.key);
  assert.ok(parseItn(b64(xml(h)), c));
});

test("ITN answer is signed", () => {
  const x = itnResponse("100123", [{ orderID: "abc123", ok: true }], c);
  assert.match(x, /<confirmation>CONFIRMED<\/confirmation>/);
  assert.match(x, /<hash>ad0e62a799f5100ea1ad0403f43bdad11ef0a62555a884fd463e5f0fd0f22dea<\/hash>/);
});

test("return page hash", () => {
  assert.equal(autopayHash(["100123", "abc123"], c.key), "3ad867c64050c4d747c6c94c094dbc53fe080d85c0b5d6fbd62aa2e4da23fe88");
});

test("xml leaves keep order and unescape", () => {
  assert.deepEqual(xmlLeaves("<a><b>1 &amp; 2</b><c><d>x</d></c></a>").map((l) => [l.path, l.value]), [["a/b", "1 & 2"], ["a/c/d", "x"]]);
});
