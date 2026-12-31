import type Stripe from "stripe";

export const supportedStripeEvents: Array<Stripe.WebhookEndpointCreateParams.EnabledEvent> = [
  "payment_intent.amount_capturable_updated",
  "payment_intent.payment_failed",
  "payment_intent.processing",
  "payment_intent.requires_action",
  "payment_intent.succeeded",
  "payment_intent.canceled",

  "charge.refund.updated",
  "charge.refunded",
  "charge.dispute.created",
  "payout.failed",
];

/** Thin events are delivered by a separate v2 event destination. */
export const supportedThinAccountEvents = [
  "v2.core.account.updated",
  "v2.core.account[requirements].updated",
  "v2.core.account[configuration.merchant].capability_status_updated",
  "v2.core.account[configuration.customer].capability_status_updated",
];
