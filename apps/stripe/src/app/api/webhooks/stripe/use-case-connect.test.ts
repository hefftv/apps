import { type APL } from "@saleor/app-sdk/APL";
import { err, ok } from "neverthrow";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mockedAppConfigRepo } from "@/__tests__/mocks/app-config-repo";
import { mockAdyenWebhookUrl } from "@/__tests__/mocks/constants";
import { mockAuthData } from "@/__tests__/mocks/mock-auth-data";
import { mockedStripeConfig } from "@/__tests__/mocks/mock-stripe-config";
import { mockedStripePaymentIntentsApi } from "@/__tests__/mocks/mocked-stripe-payment-intents-api";
import { MockedTransactionRecorder } from "@/__tests__/mocks/mocked-transaction-recorder";
import { StripeProblemReporter } from "@/modules/app-problems";
import { connectAccountRepo } from "@/modules/connect/repositories/dynamodb/connect-account-repo";
import { StripeWebhookManager } from "@/modules/stripe/stripe-webhook-manager";
import {
  type IStripeEventVerify,
  type IStripePaymentIntentsApiFactory,
  StripeEventParsingError,
} from "@/modules/stripe/types";

import { StripeWebhookUseCase } from "./use-case";
import { WebhookParams } from "./webhook-params";

vi.mock("@saleor/app-problems", () => ({
  AppProblemsReporter: class {
    reportProblem() {
      return Promise.resolve({ isErr: () => false });
    }
    clearProblems() {
      return Promise.resolve({ isErr: () => false });
    }
  },
}));

vi.mock("@/lib/logger", () => ({
  createLogger: () => ({
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  }),
}));

const mockApl = {
  get: vi.fn(),
  set: vi.fn(),
  delete: vi.fn(),
  getAll: vi.fn(),
} satisfies APL;

const eventVerify = {
  verifyEvent: vi.fn(),
  verifyEventNotification: vi.fn(),
} satisfies IStripeEventVerify;

const webhookParams = WebhookParams.createFromWebhookUrl(mockAdyenWebhookUrl)._unsafeUnwrap();

const mockEventReporter = {
  reportTransactionEvent: vi.fn(),
};

const stripePaymentIntentsApiFactory = {
  create: () => mockedStripePaymentIntentsApi,
} satisfies IStripePaymentIntentsApiFactory;

const account = {
  channelId: "channel_test",
  stripeAccountId: "acct_test",
  email: "seller@example.com",
  brand: "Test Seller",
  country: "US",
  website: "https://example.com",
  platformFeeBasisPoints: 1000,
  cardPaymentsStatus: "restricted" as const,
};

describe("StripeWebhookUseCase - Connect events", () => {
  let instance: StripeWebhookUseCase;

  beforeEach(() => {
    vi.clearAllMocks();
    mockApl.get.mockResolvedValue(mockAuthData);
    mockedAppConfigRepo.getStripeConfig.mockResolvedValue(ok(mockedStripeConfig));
    vi.mocked(connectAccountRepo.getByStripeAccountId).mockResolvedValue(ok(account));

    instance = new StripeWebhookUseCase({
      apl: mockApl,
      appConfigRepo: mockedAppConfigRepo,
      webhookEventVerifyFactory: () => eventVerify,
      transactionEventReporterFactory() {
        return mockEventReporter;
      },
      problemReporterFactory: () => new StripeProblemReporter({} as never),
      transactionRecorder: new MockedTransactionRecorder(),
      webhookManager: new StripeWebhookManager(),
      stripePaymentIntentsApiFactory,
    });
  });

  it("verifies and processes thin account capability events", async () => {
    const notification = {
      id: "evt_thin_1",
      object: "v2.core.event",
      type: "v2.core.account[configuration.merchant].capability_status_updated",
      related_object: { id: "acct_test", type: "v2.core.account" },
    };

    eventVerify.verifyEventNotification.mockReturnValueOnce(ok(notification));

    const result = await instance.execute({
      rawBody: JSON.stringify({ object: "v2.core.event" }),
      signatureHeader: "SIGNATURE",
      webhookParams,
    });

    expect(result._unsafeUnwrap().statusCode).toBe(200);
    expect(eventVerify.verifyEvent).not.toHaveBeenCalled();
    expect(connectAccountRepo.save).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        stripeAccountId: "acct_test",
        cardPaymentsStatus: "active",
        lastEventId: "evt_thin_1",
      }),
    );
  });

  it("acknowledges duplicate thin account events", async () => {
    vi.mocked(connectAccountRepo.getByStripeAccountId).mockResolvedValueOnce(
      ok({ ...account, lastEventId: "evt_thin_duplicate" }),
    );
    eventVerify.verifyEventNotification.mockReturnValueOnce(
      ok({
        id: "evt_thin_duplicate",
        object: "v2.core.event",
        type: "v2.core.account.updated",
        related_object: { id: "acct_test", type: "v2.core.account" },
      }),
    );

    const result = await instance.execute({
      rawBody: JSON.stringify({ object: "v2.core.event" }),
      signatureHeader: "SIGNATURE",
      webhookParams,
    });

    expect(result._unsafeUnwrap().statusCode).toBe(200);
    expect(connectAccountRepo.save).not.toHaveBeenCalled();
  });

  it("fails closed when thin event signature verification fails", async () => {
    eventVerify.verifyEventNotification.mockReturnValueOnce(
      err(new StripeEventParsingError("bad signature")),
    );

    const result = await instance.execute({
      rawBody: JSON.stringify({ object: "v2.core.event" }),
      signatureHeader: "SIGNATURE",
      webhookParams,
    });

    expect(result._unsafeUnwrapErr().statusCode).toBe(400);
  });

  it("handles dispute, refunded, and payout failure events idempotently", async () => {
    for (const [type, object] of [
      [
        "charge.dispute.created",
        { id: "dp_1", object: "dispute", amount: 1000, currency: "usd", charge: "ch_1" },
      ],
      [
        "charge.refunded",
        { id: "ch_1", object: "charge", amount: 1000, currency: "usd", refunded: true },
      ],
      [
        "payout.failed",
        {
          id: "po_1",
          object: "payout",
          amount: 1000,
          currency: "usd",
          failure_message: "declined",
        },
      ],
    ] as const) {
      vi.clearAllMocks();
      mockedAppConfigRepo.getStripeConfig.mockResolvedValue(ok(mockedStripeConfig));
      vi.mocked(connectAccountRepo.getByStripeAccountId).mockResolvedValue(ok(account));
      eventVerify.verifyEvent.mockReturnValueOnce(
        ok({
          id: `evt_${type}`,
          type,
          account: "acct_test",
          data: { object },
        } as never),
      );

      const result = await instance.execute({
        rawBody: JSON.stringify({ id: `evt_${type}` }),
        signatureHeader: "SIGNATURE",
        webhookParams,
      });

      expect(result._unsafeUnwrap().statusCode).toBe(200);
      expect(connectAccountRepo.save).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          lastEventId: `evt_${type}`,
          lastEventType: type,
        }),
      );
    }
  });
});
