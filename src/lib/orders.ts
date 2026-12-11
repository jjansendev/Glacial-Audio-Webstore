import crypto from "crypto";
import type { Product } from "./products";

/** ISO currency used for display and for Stripe (lower-cased there). */
export const STORE_CURRENCY = "CAD";

/** Only products marked available, with a positive integer price in cents, can be sold. */
export function isPurchasable(product: Product): boolean {
  return product.available === true && Number.isInteger(product.price) && product.price > 0;
}

/** One Stripe line item, priced from the server-side catalogue only. */
export type LineItem = {
  price_data: {
    currency: string;
    product_data: { name: string; description: string };
    unit_amount: number;
  };
  quantity: number;
};

export type LineItemResult =
  | { ok: true; lineItems: LineItem[]; totalCents: number; slugs: string[] }
  | { ok: false; status: 400; error: string };

/**
 * Builds Stripe line items from product slugs. Prices are taken from the catalogue in cents and
 * sent as-is (Stripe's unit_amount is already in cents: never multiply again).
 */
export function buildLineItems(slugs: string[], catalogue: Map<string, Product>): LineItemResult {
  const unique = Array.from(new Set(slugs));
  if (unique.length === 0) return { ok: false, status: 400, error: "No products" };
  const lineItems: LineItem[] = [];
  let totalCents = 0;
  for (const slug of unique) {
    const product = catalogue.get(slug);
    if (!product) return { ok: false, status: 400, error: `Product not found: ${slug}` };
    if (!isPurchasable(product)) return { ok: false, status: 400, error: `Product not available: ${slug}` };
    const currency = (product.currency ?? STORE_CURRENCY).toLowerCase();
    if (currency !== STORE_CURRENCY.toLowerCase()) {
      return { ok: false, status: 400, error: `Mixed currencies are not supported: ${slug}` };
    }
    lineItems.push({
      price_data: {
        currency,
        product_data: { name: product.name, description: product.tagline ?? product.name },
        unit_amount: product.price,
      },
      quantity: 1,
    });
    totalCents += product.price;
  }
  return { ok: true, lineItems, totalCents, slugs: unique };
}

const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * A random licence key: 5 groups of 5 from a 32-symbol alphabet (125 bits of entropy), drawn with
 * crypto.randomInt. Keys are never derived from customer data, so they cannot be recomputed.
 */
export function newLicenceKey(): string {
  const groups: string[] = [];
  for (let g = 0; g < 5; g += 1) {
    let group = "";
    for (let i = 0; i < 5; i += 1) group += KEY_ALPHABET[crypto.randomInt(0, KEY_ALPHABET.length)];
    groups.push(group);
  }
  return groups.join("-");
}

export const LICENCE_KEY_PATTERN = /^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){4}$/;

/** Slugs recorded in the checkout session metadata, validated against the catalogue. */
export function slugsFromMetadata(raw: string | null | undefined, catalogue: Map<string, Product>): string[] {
  if (!raw) return [];
  return Array.from(new Set(raw.split(",").map((s) => s.trim()).filter((s) => catalogue.has(s))));
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}
