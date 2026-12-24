// Policy wording shown at registration and kept on the payment record for the receipt.

export type PolicyKind = "tournament" | "league";

/** The event rules and refund policy sentence a player ticks at registration. */
export function rulesAcceptanceText(kind: PolicyKind, eventName: string): string {
  const subject = kind === "tournament" ? "event details and rules" : "league format and scoring rules";
  return `I have read the ${subject} for ${eventName}, and I agree to the refund policy. If I cancel a paid entry, the organizer may process a refund to the original payment method.`;
}
