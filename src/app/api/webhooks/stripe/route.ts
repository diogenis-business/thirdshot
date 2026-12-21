import Stripe from "stripe";
import { fulfillPayment, paymentMode } from "@/lib/payments";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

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

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const paymentId = session.metadata?.paymentId;
    if (paymentId) {
      const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
      if (payment && payment.status === "PENDING") {
        const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
        await fulfillPayment(paymentId, { provider: "STRIPE", method: "CARD", providerPaymentId: paymentIntent });
      }
    }
  }

  return Response.json({ received: true });
}
