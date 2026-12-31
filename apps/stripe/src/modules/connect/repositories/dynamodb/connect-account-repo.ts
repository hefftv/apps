import { GetItemCommand, Parser, PutItemCommand } from "dynamodb-toolbox";
import { QueryCommand } from "dynamodb-toolbox/table/actions/query";
import { err, ok, type Result } from "neverthrow";

import { BaseError } from "@/lib/errors";
import {
  type ConnectAccount,
  type ConnectCapabilityStatus,
  resolvePlatformFeeBasisPoints,
} from "@/modules/connect/domain/connect-account";
import { type SaleorApiUrl } from "@/modules/saleor/saleor-api-url";

import { DynamoDbConnectAccount } from "./connect-account-db-model";

type Access = { saleorApiUrl: SaleorApiUrl; appId: string };

export class ConnectAccountRepo {
  async save(
    access: Access,
    account: ConnectAccount,
  ): Promise<Result<null, InstanceType<typeof BaseError>>> {
    try {
      await DynamoDbConnectAccount.entity
        .build(PutItemCommand)
        .item({
          PK: DynamoDbConnectAccount.accessPattern.getPK(access),
          SK: DynamoDbConnectAccount.accessPattern.getSKforChannel(account),
          ...account,
        })
        .send();

      return ok(null);
    } catch (error) {
      return err(new BaseError("Failed to save connected account", { cause: error }));
    }
  }

  async getByChannelId(
    access: Access,
    channelId: string,
  ): Promise<Result<ConnectAccount | null, InstanceType<typeof BaseError>>> {
    try {
      const result = await DynamoDbConnectAccount.entity
        .build(GetItemCommand)
        .key({
          PK: DynamoDbConnectAccount.accessPattern.getPK(access),
          SK: DynamoDbConnectAccount.accessPattern.getSKforChannel({ channelId }),
        })
        .send();

      if (!result.Item) {
        return ok(null);
      }

      const parsed = DynamoDbConnectAccount.entitySchema.build(Parser).parse(result.Item);

      return ok({
        channelId: parsed.channelId,
        stripeAccountId: parsed.stripeAccountId,
        email: parsed.email,
        brand: parsed.brand,
        country: parsed.country,
        website: parsed.website,
        platformFeeBasisPoints: resolvePlatformFeeBasisPoints(parsed.platformFeeBasisPoints),
        cardPaymentsStatus: parsed.cardPaymentsStatus as ConnectCapabilityStatus,
        outstandingRequirements: parsed.outstandingRequirements,
        lastEventId: parsed.lastEventId,
        lastEventType: parsed.lastEventType,
      });
    } catch (error) {
      return err(new BaseError("Failed to fetch connected account", { cause: error }));
    }
  }

  async getAll(access: Access): Promise<Result<ConnectAccount[], InstanceType<typeof BaseError>>> {
    try {
      const result = await DynamoDbConnectAccount.entity.table
        .build(QueryCommand)
        .entities(DynamoDbConnectAccount.entity)
        .query({
          partition: DynamoDbConnectAccount.accessPattern.getPK(access),
          range: { beginsWith: DynamoDbConnectAccount.accessPattern.getSKforAllAccounts() },
        })
        .options({ maxPages: Infinity })
        .send();

      return ok(
        (result.Items ?? []).map((item) => ({
          channelId: item.channelId,
          stripeAccountId: item.stripeAccountId,
          email: item.email,
          brand: item.brand,
          country: item.country,
          website: item.website,
          platformFeeBasisPoints: resolvePlatformFeeBasisPoints(item.platformFeeBasisPoints),
          cardPaymentsStatus: item.cardPaymentsStatus as ConnectCapabilityStatus,
          outstandingRequirements: item.outstandingRequirements as string[] | undefined,
          lastEventId: item.lastEventId,
          lastEventType: item.lastEventType,
        })),
      );
    } catch (error) {
      return err(new BaseError("Failed to list connected accounts", { cause: error }));
    }
  }

  async getByStripeAccountId(
    access: Access,
    stripeAccountId: string,
  ): Promise<Result<ConnectAccount | null, InstanceType<typeof BaseError>>> {
    const accounts = await this.getAll(access);

    if (accounts.isErr()) {
      return err(accounts.error);
    }

    return ok(
      accounts.value.find((account) => account.stripeAccountId === stripeAccountId) ?? null,
    );
  }

  async updateCapabilityStatus(
    access: Access,
    channelId: string,
    status: ConnectCapabilityStatus,
  ): Promise<Result<null, InstanceType<typeof BaseError>>> {
    const account = await this.getByChannelId(access, channelId);

    if (account.isErr() || !account.value) {
      return account.isErr()
        ? err(account.error)
        : err(new BaseError("Connected account not found"));
    }

    return this.save(access, { ...account.value, cardPaymentsStatus: status });
  }
}

export const connectAccountRepo = new ConnectAccountRepo();
