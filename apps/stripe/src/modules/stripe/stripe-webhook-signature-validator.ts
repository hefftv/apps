import { fromThrowable } from "neverthrow";
import type Stripe from "stripe";

import { type StripeClient } from "@/modules/stripe/stripe-client";
import { type StripeWebhookSecret } from "@/modules/stripe/stripe-webhook-secret";

import { type IStripeEventVerify, StripeEventParsingError } from "./types";

export class StripeWebhookSignatureValidator implements IStripeEventVerify {
  private stripeSdkClient: Pick<Stripe, "webhooks" | "parseEventNotification">;

  private constructor(stripeApiWrapper: Pick<Stripe, "webhooks" | "parseEventNotification">) {
    this.stripeSdkClient = stripeApiWrapper;
  }

  static createFromClient(client: StripeClient) {
    return new StripeWebhookSignatureValidator(client.nativeClient);
  }

  verifyEvent = ({
    signatureHeader,
    webhookSecret,
    rawBody,
  }: {
    rawBody: string | Buffer;
    signatureHeader: string;
    webhookSecret: StripeWebhookSecret;
  }) => {
    return fromThrowable(
      /**
       * Bind Stripe because otherwise it lost it's internal this
       */
      this.stripeSdkClient.webhooks.constructEvent.bind(this.stripeSdkClient.webhooks),
      (err) =>
        new StripeEventParsingError("Failed to validate Stripe Event", {
          cause: err,
        }),
    )(rawBody, signatureHeader, webhookSecret);
  };

  verifyEventNotification = ({
    signatureHeader,
    webhookSecret,
    rawBody,
  }: {
    rawBody: string | Buffer;
    signatureHeader: string;
    webhookSecret: StripeWebhookSecret;
  }) => {
    return fromThrowable(
      this.stripeSdkClient.parseEventNotification.bind(this.stripeSdkClient),
      (err) =>
        new StripeEventParsingError("Failed to validate Stripe thin event", {
          cause: err,
        }),
    )(rawBody, signatureHeader, webhookSecret);
  };
}
