import { createAppRegisterHandler } from "@saleor/app-sdk/handlers/next-app-router";
import { withSpanAttributesAppRouter } from "@saleor/apps-otel/src/with-span-attributes";
import { compose } from "@saleor/apps-shared/compose";

import { env } from "@/lib/env";
import { createLogger } from "@/lib/logger";
import { withLoggerContext } from "@/lib/logger-context";
import { saleorApp } from "@/lib/saleor-app";
import { isSaleorApiUrlAllowed } from "@/modules/saleor/saleor-api-url-allowlist";

const logger = createLogger("createAppRegisterHandler");

const handler = createAppRegisterHandler({
  apl: saleorApp.apl,
  appIdentifier: env.MANIFEST_APP_ID,
  /**
   * Prohibit installation from Saleor other than specified by the regex.
   * Regex source is ENV so if ENV is not set, all installations will be allowed.
   */
  allowedSaleorUrls: [
    (url) => {
      const checkResult = isSaleorApiUrlAllowed(url, env.ALLOWED_DOMAIN_PATTERN);

      if (!checkResult) {
        logger.warn("Blocked installation attempt from disallowed Saleor instance", {
          saleorApiUrl: url,
        });
      }

      return checkResult;
    },
  ],
  onAplSetFailed: async (_req, context) => {
    logger.error("Failed to set APL", {
      saleorApiUrl: context.authData.saleorApiUrl,
      error: context.error,
    });
  },
  onAuthAplSaved: async (_req, context) => {
    logger.info("App configuration set up successfully", {
      saleorApiUrl: context.authData.saleorApiUrl,
    });
  },
});

export const POST = compose(withLoggerContext, withSpanAttributesAppRouter)(handler);
