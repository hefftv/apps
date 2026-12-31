import { Entity, item, list, number, string } from "dynamodb-toolbox";

import { DynamoMainTable, dynamoMainTable } from "@/modules/dynamodb/dynamo-main-table";
import { type SaleorApiUrl } from "@/modules/saleor/saleor-api-url";

class DynamoDbConnectAccountAccessPattern {
  static getPK({ saleorApiUrl, appId }: { saleorApiUrl: SaleorApiUrl; appId: string }) {
    return DynamoMainTable.getPrimaryKeyScopedToInstallation({ saleorApiUrl, appId });
  }

  static getSKforChannel({ channelId }: { channelId: string }) {
    return `CONNECT_CHANNEL#${channelId}` as const;
  }

  static getSKforAllAccounts() {
    return "CONNECT_CHANNEL#" as const;
  }
}

const DynamoDbConnectAccountSchema = item({
  PK: string().key(),
  SK: string().key(),
  channelId: string(),
  stripeAccountId: string(),
  email: string(),
  brand: string(),
  country: string(),
  website: string(),
  cardPaymentsStatus: string(),
  platformFeeBasisPoints: number().optional(),
  outstandingRequirements: list(string()).optional(),
  lastEventId: string().optional(),
  lastEventType: string().optional(),
});

const createConnectAccountEntity = (table: DynamoMainTable) =>
  new Entity({
    table,
    name: "ConnectAccount",
    schema: DynamoDbConnectAccountSchema,
    timestamps: {
      created: { name: "createdAt", savedAs: "createdAt" },
      modified: { name: "modifiedAt", savedAs: "modifiedAt" },
    },
  });

const dynamoDbConnectAccountEntity = createConnectAccountEntity(dynamoMainTable);

export type DynamoDbConnectAccountEntity = typeof dynamoDbConnectAccountEntity;

export const DynamoDbConnectAccount = {
  accessPattern: {
    getPK: DynamoDbConnectAccountAccessPattern.getPK,
    getSKforChannel: DynamoDbConnectAccountAccessPattern.getSKforChannel,
    getSKforAllAccounts: DynamoDbConnectAccountAccessPattern.getSKforAllAccounts,
  },
  entitySchema: DynamoDbConnectAccountSchema,
  createEntity: createConnectAccountEntity,
  entity: dynamoDbConnectAccountEntity,
};
