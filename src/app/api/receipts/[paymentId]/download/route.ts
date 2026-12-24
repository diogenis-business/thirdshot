import { getCurrentUser } from "@/lib/auth";
import { renderReceiptHtml } from "@/lib/receipt-html";
import { canViewReceipt, loadReceipt } from "@/lib/receipts";

/** Download a standalone HTML receipt file. Works where window.print() is blocked. */
export async function GET(_request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  const user = await getCurrentUser();
  if (!user) return new Response("Please sign in to download a receipt.", { status: 401, headers: { "Content-Type": "text/plain; charset=utf-8" } });

  const receipt = await loadReceipt(paymentId);
  if (!receipt) return new Response("Receipt not found.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  if (!(await canViewReceipt(user, receipt))) {
    return new Response("Receipt not found.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  const filename = `thirdshot-receipt-${receipt.payment.reference.replace(/[^A-Za-z0-9_-]/g, "")}.html`;
  return new Response(renderReceiptHtml(receipt), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
