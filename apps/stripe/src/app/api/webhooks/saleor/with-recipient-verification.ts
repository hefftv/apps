import { type NextAppRouterSyncWebhookHandler } from "@saleor/app-sdk/handlers/next-app-router";
import { type WebhookContext } from "@saleor/app-sdk/handlers/shared";
import { type NextRequest } from "next/server";

import { type EventMetadataFragment } from "@/generated/graphql";
import { env } from "@/lib/env";
import { isSaleorApiUrlAllowed } from "@/modules/saleor/saleor-api-url-allowlist";

type PayloadPartial = Pick<EventMetadataFragment, "recipient">;

export function withRecipientVerification<Payload extends PayloadPartial>(
  handler: NextAppRouterSyncWebhookHandler<Payload>,
) {
  return async (_req: NextRequest, ctx: WebhookContext<Payload>) => {
    const authDataId = ctx.authData.appId;
    const recipientId = ctx.payload.recipient?.id;

    if (authDataId !== recipientId) {
      return Response.json(
        { message: "Recipient ID does not match auth data ID" },
        { status: 403 },
      );
    }

    if (!isSaleorApiUrlAllowed(ctx.authData.saleorApiUrl, env.ALLOWED_DOMAIN_PATTERN)) {
      return Response.json({ message: "Saleor API URL is not allowed" }, { status: 403 });
    }

    return handler(_req, ctx);
  };
}
