// Run: node --experimental-strip-types --test tests/orders.test.ts  (Node 22+)
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLineItems, newLicenceKey, LICENCE_KEY_PATTERN, slugsFromMetadata, escapeHtml } from "../src/lib/orders.ts";
import { products, type Product } from "../src/lib/products.ts";

function product(over: Partial<Product>): Product {
  return {
    id: "p", slug: "p", name: "P", description: "d", price: 15900, available: true,
    features: [], category: "EQ", system: [], license: [], ...over,
  } as Product;
}

test("unit_amount is the catalogue price in cents, not multiplied again", () => {
  const cat = new Map([["p", product({})]]);
  const r = buildLineItems(["p"], cat);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.lineItems[0].price_data.unit_amount, 15900);
  assert.equal(r.totalCents, 15900);
  assert.equal(r.lineItems[0].price_data.currency, "cad");
});

test("duplicate slugs are charged once", () => {
  const cat = new Map([["p", product({})]]);
  const r = buildLineItems(["p", "p"], cat);
  assert.ok(r.ok && r.lineItems.length === 1 && r.totalCents === 15900);
});

test("unavailable, unknown and empty requests are refused", () => {
  const cat = new Map([["p", product({ available: false })]]);
  assert.deepEqual(buildLineItems(["p"], cat), { ok: false, status: 400, error: "Product not available: p" });
  assert.deepEqual(buildLineItems(["x"], cat), { ok: false, status: 400, error: "Product not found: x" });
  assert.equal(buildLineItems([], cat).ok, false);
});

test("mixed currencies are refused", () => {
  const cat = new Map([["p", product({ currency: "USD" })]]);
  assert.equal(buildLineItems(["p"], cat).ok, false);
});

test("the current catalogue sells nothing (archived prototypes)", () => {
  for (const p of products) assert.equal(p.available, false, p.slug);
});

test("licence keys are random and well-formed", () => {
  const keys = new Set(Array.from({ length: 2000 }, () => newLicenceKey()));
  assert.equal(keys.size, 2000);
  for (const k of keys) assert.match(k, LICENCE_KEY_PATTERN);
});

test("metadata slugs are filtered to the catalogue", () => {
  const cat = new Map([["a", product({ slug: "a" })], ["b", product({ slug: "b" })]]);
  assert.deepEqual(slugsFromMetadata("a, b,evil,a", cat), ["a", "b"]);
  assert.deepEqual(slugsFromMetadata(undefined, cat), []);
});

test("email HTML is escaped", () => {
  assert.equal(escapeHtml(`<b a="x">&'`), "&lt;b a=&quot;x&quot;&gt;&amp;&#39;");
});

import { emailDecision, chargedBySlug, EMAIL_RESEND_WINDOW_MS } from "../src/lib/orders.ts";

test("line items carry the product slug for the webhook", () => {
  const r = buildLineItems(["p"], new Map([["p", product({})]]));
  assert.ok(r.ok && r.lineItems[0].price_data.product_data.metadata.slug === "p");
});

test("email decision: send, done, and no resend after the idempotency window", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);
  assert.equal(emailDecision({ emailAttemptAt: null, emailSentAt: null }, now), "send");
  assert.equal(emailDecision({ emailAttemptAt: ago(60_000), emailSentAt: null }, now), "send");
  assert.equal(emailDecision({ emailAttemptAt: ago(EMAIL_RESEND_WINDOW_MS), emailSentAt: null }, now), "send");
  assert.equal(emailDecision({ emailAttemptAt: ago(EMAIL_RESEND_WINDOW_MS + 1), emailSentAt: null }, now), "needs_review");
  assert.equal(emailDecision({ emailAttemptAt: ago(3 * 86_400_000), emailSentAt: ago(1) }, now), "done");
});

test("order lines use the amount Stripe charged, never a guess", () => {
  const m = chargedBySlug([{ amount_total: 14900, quantity: 1, slug: "p" }, { amount_total: 500, quantity: 1, slug: null }], ["p"]);
  assert.equal(m.get("p"), 14900);
  assert.equal(chargedBySlug([{ amount_total: 3000, quantity: 2, slug: "q" }], ["q"]).get("q"), 1500);
  assert.throws(() => chargedBySlug([], ["p"]), /no Stripe line item for p/);
});
