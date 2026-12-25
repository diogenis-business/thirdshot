import { getCurrentUser } from "@/lib/auth";
import { renderReceiptPdf } from "@/lib/receipt-pdf";
import { canViewReceipt, loadReceipt } from "@/lib/receipts";

export const runtime = "nodejs";

/** Download a PDF receipt made on the server for card and demo payments. */
export async function GET(_request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  const user = await getCurrentUser();
  if (!user) {
    return new Response("Please sign in to download a receipt.", {
      status: 401,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const receipt = await loadReceipt(paymentId);
  if (!receipt) {
    return new Response("Receipt not found.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  if (!(await canViewReceipt(user, receipt))) {
    return new Response("Receipt not found.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  const pdf = await renderReceiptPdf(receipt);
  const filename = `thirdshot-receipt-${receipt.payment.reference.replace(/[^A-Za-z0-9_-]/g, "")}.pdf`;
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
