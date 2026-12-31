import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
  DEFAULT_PLATFORM_FEE_BASIS_POINTS,
  MAX_PLATFORM_FEE_BASIS_POINTS,
} from "@/modules/connect/domain/connect-account";
import { connectAccountRepo } from "@/modules/connect/repositories/dynamodb/connect-account-repo";
import { StripeConnectAccountsApi } from "@/modules/connect/stripe-connect-accounts-api";
import { createSaleorApiUrl } from "@/modules/saleor/saleor-api-url";
import { type TrpcContextAppRouter } from "@/modules/trpc/context-app-router";
import { protectedClientProcedure } from "@/modules/trpc/protected-client-procedure";
import { router } from "@/modules/trpc/trpc-server";

const channelIdSchema = z.string().min(3);
const platformFeeBasisPointsSchema = z.number().int().min(0).max(MAX_PLATFORM_FEE_BASIS_POINTS);

const getRestrictedKeyForChannel = async (ctx: TrpcContextAppRouter, channelId: string) => {
  if (!ctx.saleorApiUrl) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Missing Saleor API URL" });
  }

  const saleorApiUrl = createSaleorApiUrl(ctx.saleorApiUrl);

  if (saleorApiUrl.isErr() || !ctx.appId) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Malformed Saleor API URL" });
  }

  const rootConfig = await ctx.configRepo.getRootConfig({
    saleorApiUrl: saleorApiUrl.value,
    appId: ctx.appId,
  });

  if (rootConfig.isErr()) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Failed to load Stripe configuration",
    });
  }

  const configId = rootConfig.value.chanelConfigMapping[channelId];
  const config = configId ? rootConfig.value.stripeConfigsById[configId] : undefined;

  if (!config) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Map this Saleor channel to a Stripe configuration first",
    });
  }

  return config.restrictedKey;
};

export const connectRouter = router({
  createAccount: protectedClientProcedure
    .input(
      z.object({
        channelId: channelIdSchema,
        email: z.string().email(),
        brand: z.string().min(1),
        country: z
          .string()
          .length(2)
          .transform((value) => value.toUpperCase()),
        website: z.string().url(),
        platformFeeBasisPoints: platformFeeBasisPointsSchema.default(
          DEFAULT_PLATFORM_FEE_BASIS_POINTS,
        ),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const access = {
        saleorApiUrl: createSaleorApiUrl(ctx.saleorApiUrl)._unsafeUnwrap(),
        appId: ctx.appId!,
      };
      const existing = await connectAccountRepo.getByChannelId(access, input.channelId);

      if (existing.isErr()) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: existing.error.message });
      }

      if (existing.value) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "This channel already has a connected account",
        });
      }

      const api = new StripeConnectAccountsApi(
        await getRestrictedKeyForChannel(ctx, input.channelId),
      );
      const result = await api.createAccount(
        input,
        crypto.randomUUID(),
        input.platformFeeBasisPoints,
      );

      if (result.isErr()) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: result.error.message,
          cause: result.error,
        });
      }

      const saved = await connectAccountRepo.save(access, result.value);

      if (saved.isErr()) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: saved.error.message });
      }

      return result.value;
    }),

  createAccountSession: protectedClientProcedure
    .input(z.object({ channelId: channelIdSchema }))
    .mutation(async ({ input, ctx }) => {
      const access = {
        saleorApiUrl: createSaleorApiUrl(ctx.saleorApiUrl)._unsafeUnwrap(),
        appId: ctx.appId!,
      };
      const account = await connectAccountRepo.getByChannelId(access, input.channelId);

      if (account.isErr() || !account.value) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Connected account not found" });
      }

      const api = new StripeConnectAccountsApi(
        await getRestrictedKeyForChannel(ctx, input.channelId),
      );
      const result = await api.createAccountSession({
        stripeAccountId: account.value.stripeAccountId,
        idempotencyKey: crypto.randomUUID(),
      });

      if (result.isErr()) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: result.error.message,
          cause: result.error,
        });
      }

      return result.value;
    }),

  updatePlatformFee: protectedClientProcedure
    .input(
      z.object({
        channelId: channelIdSchema,
        platformFeeBasisPoints: platformFeeBasisPointsSchema,
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const access = {
        saleorApiUrl: createSaleorApiUrl(ctx.saleorApiUrl)._unsafeUnwrap(),
        appId: ctx.appId!,
      };
      const account = await connectAccountRepo.getByChannelId(access, input.channelId);

      if (account.isErr() || !account.value) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Connected account not found" });
      }

      const updated = await connectAccountRepo.save(access, {
        ...account.value,
        platformFeeBasisPoints: input.platformFeeBasisPoints,
      });

      if (updated.isErr()) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: updated.error.message });
      }

      return {
        ...account.value,
        platformFeeBasisPoints: input.platformFeeBasisPoints,
      };
    }),

  listAccounts: protectedClientProcedure.query(async ({ ctx }) => {
    const access = {
      saleorApiUrl: createSaleorApiUrl(ctx.saleorApiUrl)._unsafeUnwrap(),
      appId: ctx.appId!,
    };
    const accounts = await connectAccountRepo.getAll(access);

    if (accounts.isErr()) {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: accounts.error.message });
    }

    return accounts.value;
  }),

  refreshAccount: protectedClientProcedure
    .input(z.object({ channelId: channelIdSchema }))
    .mutation(async ({ input, ctx }) => {
      const access = {
        saleorApiUrl: createSaleorApiUrl(ctx.saleorApiUrl)._unsafeUnwrap(),
        appId: ctx.appId!,
      };
      const account = await connectAccountRepo.getByChannelId(access, input.channelId);

      if (account.isErr() || !account.value) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Connected account not found" });
      }

      const api = new StripeConnectAccountsApi(
        await getRestrictedKeyForChannel(ctx, input.channelId),
      );
      const status = await api.getAccountStatus(account.value.stripeAccountId);

      if (status.isErr()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: status.error.message });
      }

      const updated = await connectAccountRepo.save(access, {
        ...account.value,
        cardPaymentsStatus: status.value.status,
        outstandingRequirements: status.value.outstandingRequirements,
      });

      if (updated.isErr()) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: updated.error.message });
      }

      return {
        ...account.value,
        cardPaymentsStatus: status.value.status,
        outstandingRequirements: status.value.outstandingRequirements,
      };
    }),
});
