import { createStripeWebhookSecret } from "@/modules/stripe/stripe-webhook-secret";

export const mockStripeWebhookSecret = createStripeWebhookSecret("whsec_XYZ")._unsafeUnwrap();

export const mockStripeThinWebhookSecret =
  createStripeWebhookSecret("whsec_THIN_XYZ")._unsafeUnwrap();
