import { captureException } from "@sentry/nextjs";
import { err, ok, type Result } from "neverthrow";
import Stripe from "stripe";

import { WebhookParams } from "@/app/api/webhooks/stripe/webhook-params";
import { BaseError } from "@/lib/errors";
import { createLogger } from "@/lib/logger";
import { type NewStripeConfigInput } from "@/modules/app-config/trpc-handlers/new-stripe-config-input-schema";
import { type SaleorApiUrl } from "@/modules/saleor/saleor-api-url";
import { StripeClient } from "@/modules/stripe/stripe-client";
import { type StripeRestrictedKey } from "@/modules/stripe/stripe-restricted-key";
import { StripeWebhookUrlBuilder } from "@/modules/stripe/stripe-webhook-url-builder";
import {
  supportedStripeEvents,
  supportedThinAccountEvents,
} from "@/modules/stripe/supported-stripe-events";

import { STRIPE_API_VERSION } from "./stripe-api-version";

const CantCreateWebhookUrlError = BaseError.subclass("CantCreateWebhookUrlError", {
  props: {
    _internalName: "StripeWebhookManagerErrors.CantCreateWebhookUrlError" as const,
  },
});

const InvalidDataError = BaseError.subclass("InvalidDataError", {
  props: {
    _internalName: "StripeWebhookManagerErrors.InvalidDataError" as const,
  },
});

const CantCreateWebhookError = BaseError.subclass("CantCreateWebhookError", {
  props: {
    _internalName: "StripeWebhookManagerErrors.CantCreateWebhookError" as const,
  },
});

const CantRemoveWebhookError = BaseError.subclass("CantRemoveWebhookError", {
  props: {
    _internalName: "StripeWebhookManagerErrors.CantRemoveWebhookError" as const,
  },
});

const CantFetchWebhookError = BaseError.subclass("CantFetchWebhookError", {
  props: {
    _internalName: "StripeWebhookManagerErrors.CantFetchWebhookError" as const,
  },
});

const CantUpdateWebhookError = BaseError.subclass("CantUpdateWebhookError", {
  props: {
    _internalName: "StripeWebhookManagerErrors.CantUpdateWebhookError" as const,
  },
});

const CantFetchEventDestinationError = BaseError.subclass("CantFetchEventDestinationError", {
  props: {
    _internalName: "StripeWebhookManagerErrors.CantFetchEventDestinationError" as const,
  },
});

export const StripeWebhookManagerErrors = {
  CantCreateWebhookUrlError,
  CantCreateWebhookError,
  CantRemoveWebhookError,
  CantFetchWebhookError,
  CantUpdateWebhookError,
  CantFetchEventDestinationError,
};

export type ThinEventDestinationConfig = {
  name: string;
  restrictedKey: StripeRestrictedKey;
  configurationId: string;
};

const buildWebhookDescription = (configName: string) =>
  `Created by Saleor App Payment Stripe, config name: ${configName}`;

export class StripeWebhookManager {
  private logger = createLogger("StripeWebhookManager");
  private urlBuilder = new StripeWebhookUrlBuilder();

  async getWebhook({
    webhookId,
    restrictedKey,
  }: {
    webhookId: string;
    restrictedKey: StripeRestrictedKey;
  }) {
    try {
      const client = StripeClient.createFromRestrictedKey(restrictedKey);

      const webhook = await client.nativeClient.webhookEndpoints.retrieve(webhookId);

      return ok({
        status: webhook.status as "enabled" | "disabled",
      });
    } catch (e) {
      this.logger.warn("Error retrieving webhook", { error: e });

      return err(new CantFetchWebhookError("Error retrieving webhook", { cause: e }));
    }
  }

  /**
   * Tells whether the webhook created for a configuration is still reachable with the given
   * restricted key. Used when keys are rotated: a key from another Stripe account (or another
   * mode) cannot see the endpoint, so a new one has to be created.
   *
   * Only a missing resource resolves to `false`. Any other failure is returned as an error,
   * because recreating a webhook on a transient Stripe error would leave two endpoints pushing
   * the same events, and only one of them matching the stored signing secret.
   */
  async isWebhookReachableWithKey({
    webhookId,
    restrictedKey,
  }: {
    webhookId: string;
    restrictedKey: StripeRestrictedKey;
  }): Promise<
    Result<boolean, InstanceType<typeof StripeWebhookManagerErrors.CantFetchWebhookError>>
  > {
    try {
      const client = StripeClient.createFromRestrictedKey(restrictedKey);

      await client.nativeClient.webhookEndpoints.retrieve(webhookId);

      return ok(true);
    } catch (e) {
      if (e instanceof Stripe.errors.StripeInvalidRequestError && e.code === "resource_missing") {
        this.logger.info("Webhook not found for given restricted key", { webhookId });

        return ok(false);
      }

      this.logger.warn("Error checking if webhook is reachable", { error: e });

      return err(new CantFetchWebhookError("Error retrieving webhook", { cause: e }));
    }
  }

  /**
   * Same contract as isWebhookReachableWithKey, for the v2 thin-event destination created alongside
   * the v1 webhook. A key rotation must not silently leave the thin destination missing or pointing
   * at another account because only the v1 endpoint was checked.
   */
  async isThinDestinationReachableWithKey({
    thinWebhookId,
    restrictedKey,
  }: {
    thinWebhookId: string;
    restrictedKey: StripeRestrictedKey;
  }): Promise<
    Result<boolean, InstanceType<typeof StripeWebhookManagerErrors.CantFetchEventDestinationError>>
  > {
    try {
      const client = StripeClient.createFromRestrictedKey(restrictedKey);

      await client.nativeClient.v2.core.eventDestinations.retrieve(thinWebhookId);

      return ok(true);
    } catch (e) {
      if (e instanceof Stripe.errors.StripeInvalidRequestError && e.code === "resource_missing") {
        this.logger.info("Thin event destination not found for given restricted key", {
          thinWebhookId,
        });

        return ok(false);
      }

      this.logger.warn("Error checking if thin event destination is reachable", { error: e });

      return err(
        new CantFetchEventDestinationError("Error retrieving Stripe thin event destination", {
          cause: e,
        }),
      );
    }
  }

  /**
   * Creates only the v2 thin-event destination for an existing configuration. Used when the v1
   * webhook is still reachable on key rotation but the thin destination is missing (legacy config
   * or deleted endpoint), so we do not create a duplicate v1 webhook.
   */
  async createThinEventDestination(
    config: ThinEventDestinationConfig,
    { appUrl, saleorApiUrl, appId }: { appUrl: string; saleorApiUrl: SaleorApiUrl; appId: string },
  ): Promise<
    Result<
      { secret: string; id: string },
      InstanceType<
        | typeof StripeWebhookManagerErrors.CantCreateWebhookUrlError
        | typeof StripeWebhookManagerErrors.CantCreateWebhookError
      >
    >
  > {
    const webhookUrl = this.buildWebhookUrl({ config, appUrl, saleorApiUrl, appId });

    if (webhookUrl.isErr()) {
      return err(webhookUrl.error);
    }

    const client = StripeClient.createFromRestrictedKey(config.restrictedKey);

    try {
      const thinDestination = await client.nativeClient.v2.core.eventDestinations.create({
        name: `${config.name} (thin account events)`,
        description: buildWebhookDescription(config.name),
        type: "webhook_endpoint",
        event_payload: "thin",
        events_from: ["@self", "@accounts"],
        enabled_events: supportedThinAccountEvents,
        webhook_endpoint: { url: webhookUrl.value.toString() },
        include: ["webhook_endpoint.signing_secret"],
        metadata: {
          saleorAppConfigurationId: config.configurationId,
        },
      });

      const thinSecret = thinDestination.webhook_endpoint?.signing_secret;

      if (!thinSecret) {
        await client.nativeClient.v2.core.eventDestinations
          .del(thinDestination.id)
          .catch(() => undefined);
        throw new InvalidDataError(
          "Stripe did not return signing secret from thin event destination. This should not happen",
        );
      }

      this.logger.info("Successfully created Stripe thin event destination", {
        id: thinDestination.id,
      });

      return ok({ secret: thinSecret, id: thinDestination.id });
    } catch (e) {
      this.logger.warn("Error creating thin event destination", { error: e });

      if (e instanceof InvalidDataError) {
        captureException(e);

        return err(new CantCreateWebhookError("Result from Stripe was unexpected"));
      }

      return err(
        new CantCreateWebhookError("Error creating thin event destination", {
          cause: e,
        }),
      );
    }
  }

  private buildWebhookUrl({
    config,
    appUrl,
    saleorApiUrl,
    appId,
  }: {
    config: ThinEventDestinationConfig;
    appUrl: string;
    saleorApiUrl: SaleorApiUrl;
    appId: string;
  }) {
    const webhookUrl = this.urlBuilder.buildUrl({
      appUrl,
      webhookParams: WebhookParams.createFromParams({
        saleorApiUrl: saleorApiUrl,
        configurationId: config.configurationId,
        appId,
      }),
    });

    if (webhookUrl.isErr()) {
      captureException(
        new CantCreateWebhookUrlError("Failed to build URL", {
          cause: webhookUrl.error,
        }),
      );

      return err(new CantCreateWebhookUrlError("Cant create URL"));
    }

    return ok(webhookUrl.value);
  }

  async updateWebhookDescription({
    webhookId,
    restrictedKey,
    configName,
  }: {
    webhookId: string;
    restrictedKey: StripeRestrictedKey;
    configName: string;
  }) {
    try {
      const client = StripeClient.createFromRestrictedKey(restrictedKey);

      await client.nativeClient.webhookEndpoints.update(webhookId, {
        description: buildWebhookDescription(configName),
      });

      return ok(null);
    } catch (e) {
      this.logger.warn("Error updating webhook description", { error: e });

      return err(new CantUpdateWebhookError("Error updating webhook", { cause: e }));
    }
  }

  async removeWebhook({
    webhookId,
    thinWebhookId,
    restrictedKey,
  }: {
    webhookId: string;
    thinWebhookId?: string;
    restrictedKey: StripeRestrictedKey;
  }) {
    try {
      const client = StripeClient.createFromRestrictedKey(restrictedKey);

      await client.nativeClient.webhookEndpoints.del(webhookId);

      if (thinWebhookId) {
        await client.nativeClient.v2.core.eventDestinations.del(thinWebhookId);
      }

      this.logger.info("Successfully removed Stripe webhook", {
        id: webhookId,
        thinWebhookId,
      });

      return ok(null);
    } catch (e) {
      this.logger.warn("Error removing webhook", { error: e });

      return err(new CantRemoveWebhookError("Error removing webhook", { cause: e }));
    }
  }

  async createWebhook(
    config: Omit<NewStripeConfigInput, "customerCreationEnabled"> & {
      configurationId: string;
    },
    { appUrl, saleorApiUrl, appId }: { appUrl: string; saleorApiUrl: SaleorApiUrl; appId: string },
  ): Promise<
    Result<
      {
        secret: string;
        id: string;
        thinSecret?: string;
        thinId?: string;
      },
      InstanceType<
        | typeof StripeWebhookManagerErrors.CantCreateWebhookUrlError
        | typeof StripeWebhookManagerErrors.CantCreateWebhookError
      >
    >
  > {
    this.logger.debug("Will create Stripe webhook");
    const client = StripeClient.createFromRestrictedKey(config.restrictedKey);

    const webhookUrl = this.buildWebhookUrl({ config, appUrl, saleorApiUrl, appId });

    if (webhookUrl.isErr()) {
      return err(webhookUrl.error);
    }

    this.logger.debug("Resolved webhook url", {
      webhookUrl,
    });

    try {
      const result = await client.nativeClient.webhookEndpoints.create({
        url: webhookUrl.value.toString(),
        description: buildWebhookDescription(config.name),
        connect: true,
        enabled_events: supportedStripeEvents as Stripe.WebhookEndpointCreateParams.EnabledEvent[],
        metadata: {
          saleorAppConfigurationId: config.configurationId,
        },
        api_version: STRIPE_API_VERSION,
      });

      const { secret, id } = result;

      this.logger.info("Successfully created Stripe webhook", { id });

      if (!secret) {
        /**
         * According to docs, secret is optional, because it's only returned on creation.
         * Here we create it, so it must be there
         * If not, this is Panic
         */
        throw new InvalidDataError(
          "Stripe did not return secret from webhook. This should not happen",
        );
      }

      let thinDestination;

      try {
        thinDestination = await client.nativeClient.v2.core.eventDestinations.create({
          name: `${config.name} (thin account events)`,
          description: buildWebhookDescription(config.name),
          type: "webhook_endpoint",
          event_payload: "thin",
          events_from: ["@self", "@accounts"],
          enabled_events: supportedThinAccountEvents,
          webhook_endpoint: { url: webhookUrl.value.toString() },
          include: ["webhook_endpoint.signing_secret"],
          metadata: {
            saleorAppConfigurationId: config.configurationId,
          },
        });
      } catch (e) {
        // Do not leave a snapshot endpoint behind if the thin destination could not be created.
        await client.nativeClient.webhookEndpoints.del(id).catch(() => undefined);
        throw e;
      }

      const thinSecret = thinDestination.webhook_endpoint?.signing_secret;

      if (!thinSecret) {
        await client.nativeClient.webhookEndpoints.del(id).catch(() => undefined);
        await client.nativeClient.v2.core.eventDestinations
          .del(thinDestination.id)
          .catch(() => undefined);
        throw new InvalidDataError(
          "Stripe did not return signing secret from thin event destination. This should not happen",
        );
      }

      this.logger.info("Successfully created Stripe thin event destination", {
        id: thinDestination.id,
      });

      return ok({ secret, id, thinSecret, thinId: thinDestination.id });
    } catch (e) {
      this.logger.warn("Error creating webhook", { error: e });

      if (e instanceof InvalidDataError) {
        captureException(e);

        return err(new CantCreateWebhookError("Result from Stripe was unexpected"));
      }

      // todo handle exact errors
      return err(
        new CantCreateWebhookError("Error creating webhook", {
          cause: e,
        }),
      );
    }
  }
}
