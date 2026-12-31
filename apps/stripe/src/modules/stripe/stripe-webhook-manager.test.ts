import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mockedConfigurationId, mockedSaleorAppId } from "@/__tests__/mocks/constants";
import { mockedStripePublishableKey } from "@/__tests__/mocks/mocked-stripe-publishable-key";
import { mockedStripeRestrictedKey } from "@/__tests__/mocks/mocked-stripe-restricted-key";
import { mockedSaleorApiUrl } from "@/__tests__/mocks/saleor-api-url";
import { mockStripeWebhookSecret } from "@/__tests__/mocks/stripe-webhook-secret";
import { StripeClient } from "@/modules/stripe/stripe-client";
import { StripeWebhookManager } from "@/modules/stripe/stripe-webhook-manager";

describe("StripeWebhookManager", () => {
  const stripeSdkMock = new Stripe("test");
  const instance = new StripeWebhookManager();

  beforeEach(() => {
    vi.spyOn(stripeSdkMock.webhookEndpoints, "create");
    vi.spyOn(stripeSdkMock.webhookEndpoints, "del");
    vi.spyOn(stripeSdkMock.webhookEndpoints, "retrieve");
    vi.spyOn(stripeSdkMock.webhookEndpoints, "update");
    vi.spyOn(stripeSdkMock.v2.core.eventDestinations, "create");
    vi.spyOn(stripeSdkMock.v2.core.eventDestinations, "del");
    vi.spyOn(stripeSdkMock.v2.core.eventDestinations, "retrieve");

    vi.spyOn(StripeClient, "createFromRestrictedKey").mockImplementation(
      () => new StripeClient(stripeSdkMock),
    );
  });

  describe("isWebhookReachableWithKey", () => {
    it("Returns true when Stripe can retrieve the webhook", async () => {
      vi.mocked(stripeSdkMock.webhookEndpoints.retrieve).mockResolvedValueOnce({
        id: "we_123",
      } as unknown as Stripe.Response<Stripe.WebhookEndpoint>);

      const result = await instance.isWebhookReachableWithKey({
        webhookId: "we_123",
        restrictedKey: mockedStripeRestrictedKey,
      });

      expect(result._unsafeUnwrap()).toBe(true);
      expect(stripeSdkMock.webhookEndpoints.retrieve).toHaveBeenCalledWith("we_123");
    });

    it("Returns false when the webhook is missing for that key (other account or mode)", async () => {
      vi.mocked(stripeSdkMock.webhookEndpoints.retrieve).mockRejectedValueOnce(
        new Stripe.errors.StripeInvalidRequestError({
          message: "No such webhook endpoint",
          type: "invalid_request_error",
          code: "resource_missing",
        }),
      );

      const result = await instance.isWebhookReachableWithKey({
        webhookId: "we_123",
        restrictedKey: mockedStripeRestrictedKey,
      });

      expect(result._unsafeUnwrap()).toBe(false);
    });

    it("Returns CantFetchWebhookError on any other Stripe failure", async () => {
      vi.mocked(stripeSdkMock.webhookEndpoints.retrieve).mockRejectedValueOnce(
        new Error("Stripe is down"),
      );

      const result = await instance.isWebhookReachableWithKey({
        webhookId: "we_123",
        restrictedKey: mockedStripeRestrictedKey,
      });

      expect(result._unsafeUnwrapErr()).toMatchInlineSnapshot(`
        [CantFetchWebhookError: Stripe is down
        Error retrieving webhook]
      `);
    });
  });

  describe("isThinDestinationReachableWithKey", () => {
    it("Returns true when Stripe can retrieve the thin destination", async () => {
      vi.mocked(stripeSdkMock.v2.core.eventDestinations.retrieve).mockResolvedValueOnce({
        id: "ed_123",
      } as unknown as Stripe.Response<Stripe.V2.Core.EventDestination>);

      const result = await instance.isThinDestinationReachableWithKey({
        thinWebhookId: "ed_123",
        restrictedKey: mockedStripeRestrictedKey,
      });

      expect(result._unsafeUnwrap()).toBe(true);
      expect(stripeSdkMock.v2.core.eventDestinations.retrieve).toHaveBeenCalledWith("ed_123");
    });

    it("Returns false when the thin destination is missing for that key", async () => {
      vi.mocked(stripeSdkMock.v2.core.eventDestinations.retrieve).mockRejectedValueOnce(
        new Stripe.errors.StripeInvalidRequestError({
          message: "No such event destination",
          type: "invalid_request_error",
          code: "resource_missing",
        }),
      );

      const result = await instance.isThinDestinationReachableWithKey({
        thinWebhookId: "ed_123",
        restrictedKey: mockedStripeRestrictedKey,
      });

      expect(result._unsafeUnwrap()).toBe(false);
    });

    it("Returns CantFetchEventDestinationError on any other Stripe failure", async () => {
      vi.mocked(stripeSdkMock.v2.core.eventDestinations.retrieve).mockRejectedValueOnce(
        new Error("Stripe is down"),
      );

      const result = await instance.isThinDestinationReachableWithKey({
        thinWebhookId: "ed_123",
        restrictedKey: mockedStripeRestrictedKey,
      });

      expect(result.isErr()).toBe(true);
      expect(result._unsafeUnwrapErr()).toMatchObject({
        _internalName: "StripeWebhookManagerErrors.CantFetchEventDestinationError",
      });
    });
  });

  describe("createThinEventDestination", () => {
    it("Creates a thin destination without touching the v1 webhook", async () => {
      vi.mocked(stripeSdkMock.v2.core.eventDestinations.create).mockResolvedValueOnce({
        id: "ed_new",
        webhook_endpoint: { signing_secret: "whsec_thin_new" },
      } as unknown as Stripe.Response<Stripe.V2.Core.EventDestination>);

      const result = await instance.createThinEventDestination(
        {
          configurationId: mockedConfigurationId,
          name: "config name",
          restrictedKey: mockedStripeRestrictedKey,
        },
        {
          appUrl: "http://localhost:3000",
          saleorApiUrl: mockedSaleorApiUrl,
          appId: mockedSaleorAppId,
        },
      );

      expect(result._unsafeUnwrap()).toStrictEqual({
        id: "ed_new",
        secret: "whsec_thin_new",
      });
      expect(stripeSdkMock.webhookEndpoints.create).not.toHaveBeenCalled();
      expect(stripeSdkMock.v2.core.eventDestinations.create).toHaveBeenCalledOnce();
    });

    it("Cleans up the thin destination when Stripe omits the signing secret", async () => {
      vi.mocked(stripeSdkMock.v2.core.eventDestinations.create).mockResolvedValueOnce({
        id: "ed_bad",
        webhook_endpoint: {},
      } as unknown as Stripe.Response<Stripe.V2.Core.EventDestination>);

      const result = await instance.createThinEventDestination(
        {
          configurationId: mockedConfigurationId,
          name: "config name",
          restrictedKey: mockedStripeRestrictedKey,
        },
        {
          appUrl: "http://localhost:3000",
          saleorApiUrl: mockedSaleorApiUrl,
          appId: mockedSaleorAppId,
        },
      );

      expect(result.isErr()).toBe(true);
      expect(stripeSdkMock.v2.core.eventDestinations.del).toHaveBeenCalledWith("ed_bad");
    });
  });

  describe("updateWebhookDescription", () => {
    it("Updates the endpoint description from the configuration name", async () => {
      vi.mocked(stripeSdkMock.webhookEndpoints.update).mockResolvedValueOnce({
        id: "we_123",
      } as unknown as Stripe.Response<Stripe.WebhookEndpoint>);

      const result = await instance.updateWebhookDescription({
        webhookId: "we_123",
        restrictedKey: mockedStripeRestrictedKey,
        configName: "UK Live",
      });

      expect(result.isOk()).toBe(true);
      expect(stripeSdkMock.webhookEndpoints.update).toHaveBeenCalledWith("we_123", {
        description: "Created by Saleor App Payment Stripe, config name: UK Live",
      });
    });

    it("Returns CantUpdateWebhookError when Stripe rejects the update", async () => {
      vi.mocked(stripeSdkMock.webhookEndpoints.update).mockRejectedValueOnce(
        new Error("Test error"),
      );

      const result = await instance.updateWebhookDescription({
        webhookId: "we_123",
        restrictedKey: mockedStripeRestrictedKey,
        configName: "UK Live",
      });

      expect(result._unsafeUnwrapErr()).toMatchInlineSnapshot(`
        [CantUpdateWebhookError: Test error
        Error updating webhook]
      `);
    });
  });

  describe("error cases", () => {
    it("Returns CantCreateWebhookUrlError if base app url is broken", async () => {
      vi.mocked(stripeSdkMock.webhookEndpoints.create).mockImplementationOnce(
        async () =>
          ({
            secret: mockStripeWebhookSecret,
            id: "test-id",
          }) as unknown as Stripe.Response<Stripe.WebhookEndpoint>,
      );

      const result = await instance.createWebhook(
        {
          configurationId: mockedConfigurationId,
          name: "config name",
          publishableKey: mockedStripePublishableKey,
          restrictedKey: mockedStripeRestrictedKey,
        },
        {
          appUrl: "not url",
          saleorApiUrl: mockedSaleorApiUrl,
          appId: mockedSaleorAppId,
        },
      );

      expect(result._unsafeUnwrapErr()).toMatchInlineSnapshot(
        `[CantCreateWebhookUrlError: Cant create URL]`,
      );
    });

    it("Returns InvalidDataError if Stripe secret was not returned", async () => {
      vi.mocked(stripeSdkMock.webhookEndpoints.create).mockImplementationOnce(
        async () =>
          ({
            // Secret missing here
            id: "test-id",
          }) as unknown as Stripe.Response<Stripe.WebhookEndpoint>,
      );

      const result = await instance.createWebhook(
        {
          configurationId: mockedConfigurationId,
          name: "config name",
          publishableKey: mockedStripePublishableKey,
          restrictedKey: mockedStripeRestrictedKey,
        },
        {
          appUrl: "http://localhost:3000",
          saleorApiUrl: mockedSaleorApiUrl,
          appId: mockedSaleorAppId,
        },
      );

      expect(result._unsafeUnwrapErr()).toMatchInlineSnapshot(
        `[CantCreateWebhookError: Result from Stripe was unexpected]`,
      );
    });

    it("Returns CantCreateWebhookError if Stripe SDK returns any error", async () => {
      vi.mocked(stripeSdkMock.webhookEndpoints.create).mockImplementationOnce(async () => {
        throw new Error("Test error");
      });

      const result = await instance.createWebhook(
        {
          configurationId: mockedConfigurationId,
          name: "config name",
          publishableKey: mockedStripePublishableKey,
          restrictedKey: mockedStripeRestrictedKey,
        },
        {
          appUrl: "http://localhost:3000",
          saleorApiUrl: mockedSaleorApiUrl,
          appId: mockedSaleorAppId,
        },
      );

      expect(result._unsafeUnwrapErr()).toMatchInlineSnapshot(`
        [CantCreateWebhookError: Test error
        Error creating webhook]
      `);
    });

    it("Returns CantRemoveWebhookError if Stripe SDK returns any error", async () => {
      vi.mocked(stripeSdkMock.webhookEndpoints.del).mockImplementationOnce(async () => {
        return Promise.reject(new Error("Test error"));
      });

      const result = await instance.removeWebhook({
        webhookId: "we_123",
        restrictedKey: mockedStripeRestrictedKey,
      });

      expect(result.isErr()).toBe(true);
      expect(result._unsafeUnwrapErr()).toMatchInlineSnapshot(`
        [CantRemoveWebhookError: Test error
        Error removing webhook]
      `);
    });
  });

  it("Calls stripe client to create endpoints with valid arguments, returns created ID and secret", async () => {
    vi.mocked(stripeSdkMock.webhookEndpoints.create).mockImplementationOnce(
      async () =>
        ({
          secret: mockStripeWebhookSecret,
          id: "test-id",
        }) as unknown as Stripe.Response<Stripe.WebhookEndpoint>,
    );
    vi.mocked(stripeSdkMock.v2.core.eventDestinations.create).mockImplementationOnce(
      async () =>
        ({
          id: "ed_test",
          webhook_endpoint: { signing_secret: "whsec_thin_test" },
        }) as unknown as Stripe.Response<Stripe.V2.Core.EventDestination>,
    );

    const result = await instance.createWebhook(
      {
        configurationId: mockedConfigurationId,
        name: "config name",
        publishableKey: mockedStripePublishableKey,
        restrictedKey: mockedStripeRestrictedKey,
      },
      {
        appUrl: "http://localhost:3000",
        saleorApiUrl: mockedSaleorApiUrl,
        appId: mockedSaleorAppId,
      },
    );

    expect(result._unsafeUnwrap()).toStrictEqual({
      id: "test-id",
      secret: mockStripeWebhookSecret,
      thinId: "ed_test",
      thinSecret: "whsec_thin_test",
    });
    expect(
      vi.mocked(stripeSdkMock.v2.core.eventDestinations.create).mock.calls[0][0],
    ).toStrictEqual({
      name: "config name (thin account events)",
      description: "Created by Saleor App Payment Stripe, config name: config name",
      type: "webhook_endpoint",
      event_payload: "thin",
      events_from: ["@self", "@accounts"],
      enabled_events: [
        "v2.core.account.updated",
        "v2.core.account[requirements].updated",
        "v2.core.account[configuration.merchant].capability_status_updated",
        "v2.core.account[configuration.customer].capability_status_updated",
      ],
      webhook_endpoint: {
        url: "http://localhost:3000/api/webhooks/stripe?configurationId=81f323bd-91e2-4838-ab6e-5affd81ffc3b&saleorApiUrl=https%3A%2F%2Ffoo.bar.saleor.cloud%2Fgraphql%2F&appId=saleor-app-id",
      },
      include: ["webhook_endpoint.signing_secret"],
      metadata: { saleorAppConfigurationId: mockedConfigurationId },
    });

    /**
     * Ensure we send proper webhook params to Stripe
     */
    expect(vi.mocked(stripeSdkMock.webhookEndpoints.create).mock.calls[0][0])
      .toMatchInlineSnapshot(`
        {
          "api_version": "2026-12-16.endive",
          "connect": true,
          "description": "Created by Saleor App Payment Stripe, config name: config name",
          "enabled_events": [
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
          ],
          "metadata": {
            "saleorAppConfigurationId": "81f323bd-91e2-4838-ab6e-5affd81ffc3b",
          },
          "url": "http://localhost:3000/api/webhooks/stripe?configurationId=81f323bd-91e2-4838-ab6e-5affd81ffc3b&saleorApiUrl=https%3A%2F%2Ffoo.bar.saleor.cloud%2Fgraphql%2F&appId=saleor-app-id",
        }
      `);
  });

  it("Calls stripe client to remove endpoint based on it's ID", async () => {
    vi.mocked(stripeSdkMock.webhookEndpoints.del).mockImplementationOnce(async () => {
      return {
        id: "we_123",
        object: "webhook_endpoint",
        deleted: true,
        lastResponse: {} as never,
      };
    });

    const result = await instance.removeWebhook({
      webhookId: "we_123",
      restrictedKey: mockedStripeRestrictedKey,
    });

    expect(result.isOk()).toBe(true);
    expect(stripeSdkMock.webhookEndpoints.del).toHaveBeenCalledWith("we_123");
  });
});
