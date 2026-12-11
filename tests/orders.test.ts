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
