import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { stripe } from "@/lib/stripe";
import { productMap } from "@/lib/products";
import { buildLineItems } from "@/lib/orders";

const checkoutSchema = z.object({
  productSlugs: z.array(z.string().min(1).max(100)).min(1).max(20),
});

export async function POST(request: NextRequest) {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!process.env.STRIPE_SECRET_KEY || !siteUrl) {
    return NextResponse.json({ error: "Checkout is not configured" }, { status: 503 });
  }
  try {
    const body = await request.json();
    const { productSlugs } = checkoutSchema.parse(body);

    // Prices come from the server-side catalogue, in cents, unchanged.
    const result = buildLineItems(productSlugs, productMap);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: result.lineItems,
      success_url: `${siteUrl}/order/{CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}/checkout?canceled=true`,
      metadata: { productSlugs: result.slugs.join(",") },
    });

    return NextResponse.json({ sessionId: session.id, url: session.url });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid request data", details: error.issues }, { status: 400 });
    }
    console.error("Checkout error:", error);
    return NextResponse.json({ error: "Failed to create checkout session" }, { status: 500 });
  }
}
