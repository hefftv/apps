import { ok } from "neverthrow";
import type * as NextServer from "next/server";
import { beforeEach, vi } from "vitest";

import { mockedAppConfigRepo } from "@/__tests__/mocks/app-config-repo";
import { mockedStripeConfig } from "@/__tests__/mocks/mock-stripe-config";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  after: (fn: () => void) => fn(),
}));

process.env.TZ = "UTC";

vi.stubEnv("SECRET_KEY", "test_secret_key");
vi.stubEnv("AWS_REGION", "localhost");
vi.stubEnv("AWS_ACCESS_KEY_ID", "");
vi.stubEnv("AWS_SECRET_ACCESS_KEY", "");
vi.stubEnv("AWS_ENDPOINT_URL", "http://localhost:8000");
vi.stubEnv("DYNAMODB_MAIN_TABLE_NAME", "stripe-main-table");
// Tests use varied mock Saleor URLs; allowlist behavior is covered in dedicated unit tests.
vi.stubEnv("ALLOWED_DOMAIN_PATTERN", "^https://.+/graphql/$");

beforeEach(() => {
  mockedAppConfigRepo.getStripeConfig.mockImplementation(async () => ok(mockedStripeConfig));
});

vi.mock("@/modules/connect/repositories/dynamodb/connect-account-repo", () => ({
  connectAccountRepo: {
    getByChannelId: vi.fn(async () =>
      ok({
        channelId: "test-channel",
        stripeAccountId: "acct_test",
        email: "seller@example.com",
        brand: "Test Seller",
        country: "US",
        website: "https://example.com",
        platformFeeBasisPoints: 1000,
        cardPaymentsStatus: "active",
      }),
    ),
    getByStripeAccountId: vi.fn(async () => ok(null)),
    getAll: vi.fn(async () => ok([])),
    save: vi.fn(async () => ok(null)),
    updateCapabilityStatus: vi.fn(async () => ok(null)),
  },
}));

vi.mock("@/modules/connect/stripe-connect-accounts-api", () => ({
  StripeConnectAccountsApi: class {
    createAccount = vi.fn();
    createAccountSession = vi.fn();
    async getAccountStatus() {
      return ok({ status: "active", outstandingRequirements: [] });
    }
  },
}));

export {};
