import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({
      status: "ok",
      service: "thirdshot",
      database: "up",
      paymentMode: process.env.PAYMENT_MODE === "stripe" && process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET ? "stripe" : "demo",
      time: new Date().toISOString(),
    });
  } catch (error) {
    console.error("health check failed", error);
    return Response.json({ status: "error", service: "thirdshot", database: "down", time: new Date().toISOString() }, { status: 503 });
  }
}
