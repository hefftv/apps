import { afterEach, describe, expect, it, vi } from "vitest";

import { StripeConnectAccountsApi } from "@/modules/connect/stripe-connect-accounts-api";
import { StripeClient } from "@/modules/stripe/stripe-client";
import { type StripeRestrictedKey } from "@/modules/stripe/stripe-restricted-key";

vi.unmock("@/modules/connect/stripe-connect-accounts-api");

const key = "rk_test_connect" as StripeRestrictedKey;
const create = vi.fn();
const retrieve = vi.fn();
const createAccountSession = vi.fn();

describe("StripeConnectAccountsApi", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("creates accounts with the locked configuration and server idempotency key", async () => {
    create.mockResolvedValue({ id: "acct_test" });
    vi.spyOn(StripeClient, "createFromRestrictedKey").mockReturnValue({
      nativeClient: { v2: { core: { accounts: { create, retrieve } } } },
    } as never);
    const api = new StripeConnectAccountsApi(key);
    const result = await api.createAccount(
      {
        channelId: "channel_test",
        email: "seller@example.com",
        brand: "Test Brand",
        country: "US",
        website: "https://example.com",
      },
      "idem_test",
    );

    expect(result._unsafeUnwrap().stripeAccountId).toBe("acct_test");
    expect(create).toHaveBeenCalledWith(
      {
        display_name: "Test Brand",
        contact_email: "seller@example.com",
        dashboard: "full",
        defaults: {
          profile: { business_url: "https://example.com" },
          responsibilities: { fees_collector: "stripe", losses_collector: "stripe" },
        },
        identity: { country: "US", entity_type: "company" },
        configuration: {
          merchant: { capabilities: { card_payments: { requested: true } } },
          customer: {},
        },
        metadata: { saleor_channel_id: "channel_test" },
      },
      { idempotencyKey: "idem_test" },
    );
  });

  it("requires active card payments before checkout", async () => {
    retrieve.mockResolvedValue({
      configuration: { merchant: { capabilities: { card_payments: { status: "active" } } } },
      requirements: { entries: [] },
      future_requirements: { entries: [] },
    });
    vi.spyOn(StripeClient, "createFromRestrictedKey").mockReturnValue({
      nativeClient: { v2: { core: { accounts: { create, retrieve } } } },
    } as never);
    const result = await new StripeConnectAccountsApi(key).getAccountStatus("acct_test");

    expect(retrieve).toHaveBeenCalledWith("acct_test", {
      include: ["configuration.merchant", "requirements", "future_requirements"],
    });
    expect(result._unsafeUnwrap()).toStrictEqual({ status: "active", outstandingRequirements: [] });
  });

  it("maps restricted card payments and returns outstanding requirements", async () => {
    retrieve.mockResolvedValue({
      configuration: { merchant: { capabilities: { card_payments: { status: "restricted" } } } },
      requirements: { entries: [{ description: "configuration.merchant.mcc" }] },
      future_requirements: { entries: [{ description: "external_account" }] },
    });
    vi.spyOn(StripeClient, "createFromRestrictedKey").mockReturnValue({
      nativeClient: { v2: { core: { accounts: { create, retrieve } } } },
    } as never);
    const result = await new StripeConnectAccountsApi(key).getAccountStatus("acct_test");

    expect(result._unsafeUnwrap()).toStrictEqual({
      status: "restricted",
      outstandingRequirements: ["configuration.merchant.mcc", "external_account"],
    });
  });

  it("creates embedded Account Sessions with both required components", async () => {
    createAccountSession.mockResolvedValue({ client_secret: "session_secret" });
    vi.spyOn(StripeClient, "createFromRestrictedKey").mockReturnValue({
      nativeClient: { accountSessions: { create: createAccountSession } },
    } as never);

    const result = await new StripeConnectAccountsApi(key).createAccountSession({
      stripeAccountId: "acct_test",
      idempotencyKey: "idem_session",
    });

    expect(result._unsafeUnwrap()).toStrictEqual({ clientSecret: "session_secret" });
    expect(createAccountSession).toHaveBeenCalledWith(
      {
        account: "acct_test",
        components: {
          account_onboarding: { enabled: true },
          notification_banner: { enabled: true },
        },
      },
      { idempotencyKey: "idem_session" },
    );
  });
});
