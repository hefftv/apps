import { err, ok, type Result } from "neverthrow";

import { BaseError } from "@/lib/errors";
import {
  type ConnectAccount,
  type ConnectCapabilityStatus,
  DEFAULT_PLATFORM_FEE_BASIS_POINTS,
  resolvePlatformFeeBasisPoints,
} from "@/modules/connect/domain/connect-account";
import { StripeClient } from "@/modules/stripe/stripe-client";
import { type StripeRestrictedKey } from "@/modules/stripe/stripe-restricted-key";

export type CreateConnectAccountInput = {
  channelId: string;
  email: string;
  brand: string;
  country: string;
  website: string;
};

export class StripeConnectAccountsApi {
  private readonly restrictedKey: StripeRestrictedKey;

  constructor(restrictedKey: StripeRestrictedKey) {
    this.restrictedKey = restrictedKey;
  }

  async createAccount(
    input: CreateConnectAccountInput,
    idempotencyKey: string,
    platformFeeBasisPoints: number = DEFAULT_PLATFORM_FEE_BASIS_POINTS,
  ): Promise<Result<ConnectAccount, InstanceType<typeof BaseError>>> {
    try {
      const stripe = StripeClient.createFromRestrictedKey(this.restrictedKey).nativeClient;
      const account = await stripe.v2.core.accounts.create(
        {
          display_name: input.brand,
          contact_email: input.email,
          dashboard: "full",
          defaults: {
            profile: { business_url: input.website },
            responsibilities: {
              fees_collector: "stripe",
              losses_collector: "stripe",
            },
          },
          identity: {
            country: input.country,
            entity_type: "company",
          },
          configuration: {
            merchant: {
              capabilities: {
                card_payments: { requested: true },
              },
            },
            customer: {},
          },
          metadata: { saleor_channel_id: input.channelId },
        },
        { idempotencyKey },
      );

      return ok({
        channelId: input.channelId,
        stripeAccountId: account.id,
        email: input.email,
        brand: input.brand,
        country: input.country,
        website: input.website,
        platformFeeBasisPoints: resolvePlatformFeeBasisPoints(platformFeeBasisPoints),
        cardPaymentsStatus: "pending",
      });
    } catch (error) {
      return err(new BaseError("Failed to create connected account", { cause: error }));
    }
  }

  async createAccountSession({
    stripeAccountId,
    idempotencyKey,
  }: {
    stripeAccountId: string;
    idempotencyKey: string;
  }): Promise<Result<{ clientSecret: string }, InstanceType<typeof BaseError>>> {
    try {
      const stripe = StripeClient.createFromRestrictedKey(this.restrictedKey).nativeClient;
      const session = await stripe.accountSessions.create(
        {
          account: stripeAccountId,
          components: {
            account_onboarding: { enabled: true },
            notification_banner: { enabled: true },
          },
        },
        { idempotencyKey },
      );

      if (!session.client_secret) {
        return err(new BaseError("Stripe returned no Account Session client secret"));
      }

      return ok({ clientSecret: session.client_secret });
    } catch (error) {
      return err(new BaseError("Failed to create Account Session", { cause: error }));
    }
  }

  async getAccountStatus(stripeAccountId: string): Promise<
    Result<
      {
        status: ConnectCapabilityStatus;
        outstandingRequirements: string[];
      },
      InstanceType<typeof BaseError>
    >
  > {
    try {
      const stripe = StripeClient.createFromRestrictedKey(this.restrictedKey).nativeClient;
      const account = await stripe.v2.core.accounts.retrieve(stripeAccountId, {
        include: ["configuration.merchant", "requirements", "future_requirements"],
      });
      const capabilityStatus = account.configuration?.merchant?.capabilities?.card_payments?.status;
      const status: ConnectCapabilityStatus =
        capabilityStatus &&
        ["active", "pending", "inactive", "disabled", "restricted"].includes(capabilityStatus)
          ? (capabilityStatus as ConnectCapabilityStatus)
          : "unknown";

      return ok({
        status,
        outstandingRequirements: Array.from(
          new Set(
            [
              ...(account.requirements?.entries ?? []),
              ...(account.future_requirements?.entries ?? []),
            ].map((entry) => entry.description),
          ),
        ),
      });
    } catch (error) {
      return err(new BaseError("Failed to fetch connected account status", { cause: error }));
    }
  }
}
