import Stripe from "stripe";
import { handlePaidStripeSession, paymentMode, syncStripeRefundState } from "@/lib/payments";
import { releaseAbandonedStripeCheckout } from "@/lib/registration-admin";

export const runtime = "nodejs";

/**
 * Stripe webhook. Subscribe the endpoint to these events:
 * - checkout.session.completed
 * - checkout.session.async_payment_succeeded
 * - checkout.session.async_payment_failed
 * - checkout.session.expired
 * - charge.refunded
 * - refund.failed
 * - refund.updated
 * Every handler is safe to run more than once. Errors return 500 so Stripe retries the event.
 */
export async function POST(request: Request) {
  if (paymentMode() !== "stripe") {
    return Response.json({ error: "Stripe webhook is not configured." }, { status: 400 });
  }
  const signature = request.headers.get("stripe-signature");
  if (!signature) return Response.json({ error: "Missing stripe-signature header." }, { status: 400 });

  const payload = await request.text();
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(payload, signature, process.env.STRIPE_WEBHOOK_SECRET as string);
  } catch (error) {
    return Response.json({ error: `Invalid webhook signature: ${error instanceof Error ? error.message : "unknown"}` }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        // Delayed payment methods finish as "unpaid" here; wait for async_payment_succeeded.
        if (session.payment_status === "paid") await handlePaidStripeSession(session);
        break;
      }
      case "checkout.session.async_payment_failed":
      case "checkout.session.expired": {
        // The checkout page can no longer be paid: release the pending payment and its spot.
        const session = event.data.object as Stripe.Checkout.Session;
        await releaseAbandonedStripeCheckout(session);
        break;
      }
      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        const paymentIntent = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id ?? null;
        if (paymentIntent) await syncStripeRefundState(paymentIntent);
        break;
      }
      case "refund.failed":
      case "refund.updated": {
        const refund = event.data.object as Stripe.Refund;
        if (event.type === "refund.failed" || refund.status === "failed") {
          const paymentIntent = typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id ?? null;
          if (paymentIntent) await syncStripeRefundState(paymentIntent);
        }
        break;
      }
      default:
        break;
    }
  } catch (error) {
    console.error("Stripe webhook handling failed", event.type, event.id, error);
    return Response.json({ error: "Webhook handling failed." }, { status: 500 });
  }

  return Response.json({ received: true });
}
