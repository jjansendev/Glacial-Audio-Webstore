import Link from "next/link";
import { stripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

type Props = { params: { sessionId: string } };

/**
 * Stripe success page. Shows the payment state only; licence keys are sent by email from the
 * webhook and are never shown here (anyone holding this URL would see them).
 */
export default async function OrderPage({ params }: Props) {
  let state: "paid" | "pending" | "unknown" = "unknown";
  if (process.env.STRIPE_SECRET_KEY && /^cs_[A-Za-z0-9_]+$/.test(params.sessionId)) {
    try {
      const session = await stripe.checkout.sessions.retrieve(params.sessionId);
      state = session.payment_status === "paid" ? "paid" : "pending";
    } catch {
      state = "unknown";
    }
  }

  const copy = {
    paid: {
      title: "Payment received",
      body: "Your licence key is on its way to the email address you used at checkout. It usually arrives within a few minutes.",
    },
    pending: {
      title: "Payment processing",
      body: "Your payment has not completed yet. We will email your licence key as soon as it does.",
    },
    unknown: {
      title: "Order not found",
      body: "We could not find this order. If you were charged, contact support with your receipt.",
    },
  }[state];

  return (
    <section className="px-6 py-16 md:px-12">
      <div className="glass mx-auto max-w-2xl rounded-panel p-8">
        <h1 className="text-3xl font-semibold">{copy.title}</h1>
        <p className="mt-4 text-white/70">{copy.body}</p>
        <div className="mt-8 flex gap-6 text-sm">
          <Link href="/support" className="text-arctic-cyan underline-offset-4 hover:underline">
            Support
          </Link>
          <Link href="/products" className="text-white/70 underline-offset-4 hover:underline">
            Back to products
          </Link>
        </div>
      </div>
    </section>
  );
}
