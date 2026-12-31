import { describe, expect, it, vi } from "vitest";

import { StripeClient } from "@/modules/stripe/stripe-client";
import { StripeMoney } from "@/modules/stripe/stripe-money";
import { StripePaymentIntentsApi } from "@/modules/stripe/stripe-payment-intents-api";

const stripeMoney = StripeMoney.createFromSaleorAmount({
  amount: 1000,
  currency: "usd",
})._unsafeUnwrap();

describe("direct charges", () => {
  it("creates a PaymentIntent on the connected account with only the platform fee", async () => {
    const create = vi.fn().mockResolvedValue({ id: "pi_test" });
    const client = { nativeClient: { paymentIntents: { create } } };

    vi.spyOn(StripeClient, "createFromRestrictedKey").mockReturnValue(client as never);
    const api = StripePaymentIntentsApi.createFromKey({ key: "rk_test_connect" as never });

    await api.createPaymentIntent({
      stripeMoney,
      intentParams: { automatic_payment_methods: { enabled: true } },
      stripeAccount: "acct_seller",
      applicationFeeAmount: 100,
      idempotencyKey: "idem_test",
    });

    expect(create).toHaveBeenCalledWith(
      {
        automatic_payment_methods: { enabled: true },
        amount: 100000,
        currency: "usd",
        application_fee_amount: 100,
      },
      {
        idempotencyKey: "idem_test",
        stripeAccount: "acct_seller",
      },
    );
  });

  it("retrieves a direct charge using the connected account", async () => {
    const retrieve = vi.fn().mockResolvedValue({ id: "pi_test" });
    const client = { nativeClient: { paymentIntents: { retrieve } } };
    const api = StripePaymentIntentsApi.createFromClient(client as never);

    await api.getPaymentIntent({ id: "pi_test" as never, stripeAccount: "acct_seller" });

    expect(retrieve).toHaveBeenCalledWith(
      "pi_test",
      { expand: ["payment_method"] },
      { stripeAccount: "acct_seller" },
    );
  });
});
