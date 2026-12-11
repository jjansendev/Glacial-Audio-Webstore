import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";
import { Resend } from "resend";
import { stripe } from "@/lib/stripe";
import { prisma } from "@/lib/prisma";
import { productMap } from "@/lib/products";
import { escapeHtml, newLicenceKey, slugsFromMetadata } from "@/lib/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stripe webhook. On checkout.session.completed (paid):
 *  1. upsert the Order by stripeSessionId (idempotent: Stripe retries and duplicates are safe),
 *  2. create one OrderItem and one License per product, once,
 *  3. email the keys; only then mark the order "fulfilled".
 * Any failure returns 500 so Stripe retries; a retry reuses the stored keys and never issues new ones.
 */
export async function POST(request: NextRequest) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });

  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing stripe-signature header" }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(await request.text(), signature, webhookSecret);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") {
    return NextResponse.json({ received: true });
  }

  const session = event.data.object as Stripe.Checkout.Session;
  if (session.payment_status !== "paid") {
    // Delayed payment methods: fulfilled later by checkout.session.async_payment_succeeded.
    return NextResponse.json({ received: true });
  }

  try {
    await fulfil(session);
    return NextResponse.json({ received: true });
  } catch (error) {
    console.error(`Fulfilment failed for ${session.id}:`, error);
    return NextResponse.json({ error: "Fulfilment failed" }, { status: 500 });
  }
}

async function fulfil(session: Stripe.Checkout.Session) {
  const email = session.customer_details?.email ?? session.customer_email;
  if (!email) throw new Error("paid session without an email address");
  const slugs = slugsFromMetadata(session.metadata?.productSlugs, productMap);
  if (slugs.length === 0) throw new Error("paid session without known products");

  const order = await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { stripeSessionId: session.id },
      include: { items: true, licenses: true },
    });
    if (existing?.status === "fulfilled") return existing;

    const base =
      existing ??
      (await tx.order.create({
        data: {
          stripeSessionId: session.id,
          stripePaymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : null,
          email,
          status: "paid",
          totalCents: session.amount_total ?? 0,
          currency: session.currency ?? "cad",
        },
      }));

    for (const slug of slugs) {
      const product = productMap.get(slug)!;
      const row = await tx.product.upsert({
        where: { slug },
        update: {},
        create: {
          slug,
          name: product.name,
          tagline: product.tagline,
          description: product.description,
          priceCents: product.price,
          currency: (product.currency ?? "CAD").toLowerCase(),
          categories: [product.category],
          formats: product.systemRequirements?.formats ?? [],
          os: product.systemRequirements?.os ?? [],
          galleryImages: product.images ?? [],
          isBundle: product.isBundle ?? false,
        },
      });
      const hasItem = existing?.items.some((i) => i.productId === row.id);
      if (!hasItem) {
        await tx.orderItem.create({ data: { orderId: base.id, productId: row.id, unitPriceCents: product.price } });
      }
      const hasLicence = existing?.licenses.some((l) => l.productSlug === slug);
      if (!hasLicence) {
        await tx.license.create({ data: { orderId: base.id, productSlug: slug, key: newLicenceKey() } });
      }
    }
    return tx.order.findUniqueOrThrow({ where: { id: base.id }, include: { items: true, licenses: true } });
  });

  if (order.status === "fulfilled") return;

  await sendLicenceEmail(email, session.id, order.licenses);
  await prisma.order.update({ where: { id: order.id }, data: { status: "fulfilled" } });
}

async function sendLicenceEmail(
  to: string,
  sessionId: string,
  licences: Array<{ productSlug: string; key: string }>,
) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) throw new Error("email not configured (RESEND_API_KEY / RESEND_FROM_EMAIL)");

  const rows = licences
    .map((l) => `<li><strong>${escapeHtml(productMap.get(l.productSlug)?.name ?? l.productSlug)}</strong>: <code>${escapeHtml(l.key)}</code></li>`)
    .join("");
  const text = licences.map((l) => `${productMap.get(l.productSlug)?.name ?? l.productSlug}: ${l.key}`).join("\n");

  const { error } = await new Resend(apiKey).emails.send(
    {
      from,
      to,
      subject: "Your Glacial Audio licence",
      html: `<p>Thank you for your order.</p><ul>${rows}</ul><p>Order reference: ${escapeHtml(sessionId)}</p>`,
      text: `Thank you for your order.\n\n${text}\n\nOrder reference: ${sessionId}`,
    },
    { idempotencyKey: `licence-email-${sessionId}` },
  );
  if (error) throw new Error(`email failed: ${error.message}`);
}
