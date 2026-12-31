import { type Result, ResultAsync } from "neverthrow";
import type Stripe from "stripe";

import { StripeClient } from "@/modules/stripe/stripe-client";

import { type StripePaymentIntentId } from "./stripe-payment-intent-id";
import { type StripeRestrictedKey } from "./stripe-restricted-key";
import {
  type AllowedStripeObjectMetadata,
  type CreatePaymentIntentArgs,
  type IStripePaymentIntentsApi,
} from "./types";

export class StripePaymentIntentsApi implements IStripePaymentIntentsApi {
  private stripeApiWrapper: Pick<Stripe, "paymentIntents">;

  private constructor(stripeApiWrapper: Pick<Stripe, "paymentIntents">) {
    this.stripeApiWrapper = stripeApiWrapper;
  }

  static createFromKey(args: { key: StripeRestrictedKey }) {
    const stripeApiWrapper = StripeClient.createFromRestrictedKey(args.key);

    return new StripePaymentIntentsApi(stripeApiWrapper.nativeClient);
  }

  static createFromClient(client: StripeClient) {
    return new StripePaymentIntentsApi(client.nativeClient);
  }

  async createPaymentIntent(
    args: CreatePaymentIntentArgs,
  ): Promise<Result<Stripe.PaymentIntent, unknown>> {
    return ResultAsync.fromPromise(
      this.stripeApiWrapper.paymentIntents.create(
        {
          ...args.intentParams,
          amount: args.stripeMoney.amount,
          currency: args.stripeMoney.currency,
          ...(args.metadata && { metadata: args.metadata }),
          ...(args.applicationFeeAmount !== undefined && {
            application_fee_amount: args.applicationFeeAmount,
          }),
        },
        {
          idempotencyKey: args.idempotencyKey,
          ...(args.stripeAccount ? { stripeAccount: args.stripeAccount } : undefined),
        },
      ),
      (error) => error,
    );
  }

  async getPaymentIntent(args: {
    id: StripePaymentIntentId;
    stripeAccount?: string;
  }): Promise<Result<Stripe.PaymentIntent, unknown>> {
    return ResultAsync.fromPromise(
      this.stripeApiWrapper.paymentIntents.retrieve(
        args.id,
        { expand: ["payment_method"] },
        args.stripeAccount ? { stripeAccount: args.stripeAccount } : undefined,
      ),
      (error) => error,
    );
  }

  async capturePaymentIntent(args: {
    id: StripePaymentIntentId;
    stripeAccount?: string;
    idempotencyKey: string | undefined;
    metadata?: AllowedStripeObjectMetadata;
  }): Promise<Result<Stripe.PaymentIntent, unknown>> {
    return ResultAsync.fromPromise(
      this.stripeApiWrapper.paymentIntents.capture(
        args.id,
        args.metadata && { metadata: args.metadata },
        {
          idempotencyKey: args.idempotencyKey,
          ...(args.stripeAccount ? { stripeAccount: args.stripeAccount } : undefined),
        },
      ),
      (error) => error,
    );
  }

  async cancelPaymentIntent(args: {
    id: StripePaymentIntentId;
    stripeAccount?: string;
    idempotencyKey: string | undefined;
  }): Promise<Result<Stripe.PaymentIntent, unknown>> {
    return ResultAsync.fromPromise(
      this.stripeApiWrapper.paymentIntents.cancel(args.id, undefined, {
        idempotencyKey: args.idempotencyKey,
        ...(args.stripeAccount ? { stripeAccount: args.stripeAccount } : undefined),
      }),
      (error) => error,
    );
  }

  async updatePaymentIntent(args: {
    id: StripePaymentIntentId;
    metadata: AllowedStripeObjectMetadata;
    description?: string;
    stripeAccount?: string;
  }): Promise<Result<Stripe.PaymentIntent, unknown>> {
    return ResultAsync.fromPromise(
      this.stripeApiWrapper.paymentIntents.update(
        args.id,
        {
          metadata: args.metadata,
          ...(args.description && { description: args.description }),
        },
        args.stripeAccount ? { stripeAccount: args.stripeAccount } : undefined,
      ),
      (error) => error,
    );
  }
}
