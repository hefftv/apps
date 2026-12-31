import { AppPageShell, Savebar, SettingsFieldStack, SettingsSection } from "@saleor/apps-ui-next";
import { Box } from "@saleor/macaw-ui";
import { loadConnectAndInitialize } from "@stripe/connect-js";
import {
  ConnectAccountOnboarding,
  ConnectComponentsProvider,
  ConnectNotificationBanner,
} from "@stripe/react-connect-js";
import { type FormEvent, useMemo, useState } from "react";

import { DEFAULT_PLATFORM_FEE_BASIS_POINTS } from "@/modules/connect/domain/connect-account";
import { trpcClient } from "@/modules/trpc/trpc-client";
import { MissingAppAccess } from "@/modules/ui/missing-app-access";
import { useHasAppAccess } from "@/modules/ui/use-has-app-access";

const PlatformFeeEditor = ({
  channelId,
  platformFeeBasisPoints,
}: {
  channelId: string;
  platformFeeBasisPoints: number;
}) => {
  const [percent, setPercent] = useState((platformFeeBasisPoints / 100).toString());
  const utils = trpcClient.useUtils();
  const mutation = trpcClient.connect.updatePlatformFee.useMutation({
    onSuccess: () => void utils.connect.listAccounts.invalidate(),
  });

  const save = () => {
    const value = Number(percent);

    if (!Number.isFinite(value) || value < 0 || value > 100) {
      return;
    }

    mutation.mutate({
      channelId,
      platformFeeBasisPoints: Math.round(value * 100),
    });
  };

  return (
    <div>
      <label>
        Platform fee (%)
        <input
          type="number"
          min="0"
          max="100"
          step="0.01"
          value={percent}
          onChange={(event) => setPercent(event.target.value)}
        />
      </label>
      <button type="button" onClick={save} disabled={mutation.isLoading}>
        Save fee
      </button>
      {mutation.error ? <span role="alert">{mutation.error.message}</span> : null}
    </div>
  );
};

const ConnectConfiguration = () => {
  const { haveAccessToApp, isReady } = useHasAppAccess();
  const configsMappingQuery = trpcClient.appConfig.channelsConfigsMapping.useQuery();
  const [clientSecret, setClientSecret] = useState<string>();
  const [selectedChannelId, setSelectedChannelId] = useState("");
  const [error, setError] = useState<string>();
  const [form, setForm] = useState({
    email: "",
    brand: "",
    country: "US",
    website: "",
    platformFeePercent: (DEFAULT_PLATFORM_FEE_BASIS_POINTS / 100).toString(),
  });
  const publishableKey = selectedChannelId
    ? configsMappingQuery.data?.[selectedChannelId]?.publishableKey
    : undefined;
  const connectInstance = useMemo(
    () =>
      publishableKey && clientSecret
        ? loadConnectAndInitialize({
            publishableKey,
            fetchClientSecret: async () => clientSecret,
          })
        : null,
    [publishableKey, clientSecret],
  );
  const utils = trpcClient.useUtils();
  const accountsQuery = trpcClient.connect.listAccounts.useQuery();
  const channelsQuery = trpcClient.appConfig.fetchChannels.useQuery();

  const sessionMutation = trpcClient.connect.createAccountSession.useMutation({
    onSuccess: (result) => setClientSecret(result.clientSecret),
    onError: (mutationError) => setError(mutationError.message),
  });
  const createMutation = trpcClient.connect.createAccount.useMutation({
    onSuccess: (account) => {
      setSelectedChannelId(account.channelId);
      setError(undefined);
      sessionMutation.mutate({ channelId: account.channelId });
      void utils.connect.listAccounts.invalidate();
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const refreshMutation = trpcClient.connect.refreshAccount.useMutation({
    onSuccess: () => void utils.connect.listAccounts.invalidate(),
  });

  if (isReady && !haveAccessToApp) {
    return <MissingAppAccess />;
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const platformFeePercent = Number(form.platformFeePercent);

    if (
      !Number.isFinite(platformFeePercent) ||
      platformFeePercent < 0 ||
      platformFeePercent > 100
    ) {
      setError("Platform fee must be between 0 and 100%");

      return;
    }

    createMutation.mutate({
      channelId: selectedChannelId,
      email: form.email,
      brand: form.brand,
      country: form.country,
      website: form.website,
      platformFeeBasisPoints: Math.round(platformFeePercent * 100),
    });
  };

  return (
    <AppPageShell
      title="Connect sellers"
      back={{ href: "/config", title: "Configuration" }}
      data-test-id="connect-config-page"
    >
      <SettingsSection
        title="New connected account"
        ownership="channel"
        description="Create a sandbox seller account with the full Stripe Dashboard and embedded onboarding."
      >
        <SettingsFieldStack>
          <Box as="form" display="flex" flexDirection="column" gap={3} onSubmit={submit}>
            <label>
              Saleor channel
              <select
                required
                value={selectedChannelId}
                onChange={(event) => setSelectedChannelId(event.target.value)}
              >
                <option value="">Select a channel</option>
                {(channelsQuery.data ?? []).map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    {channel.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Brand
              <input
                required
                value={form.brand}
                onChange={(event) => setForm({ ...form, brand: event.target.value })}
              />
            </label>
            <label>
              Email
              <input
                required
                type="email"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
              />
            </label>
            <label>
              Country
              <input
                required
                maxLength={2}
                value={form.country}
                onChange={(event) =>
                  setForm({ ...form, country: event.target.value.toUpperCase() })
                }
              />
            </label>
            <label>
              Website
              <input
                required
                type="url"
                placeholder="https://example.com"
                value={form.website}
                onChange={(event) => setForm({ ...form, website: event.target.value })}
              />
            </label>
            <label>
              Platform fee (%)
              <input
                required
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={form.platformFeePercent}
                onChange={(event) => setForm({ ...form, platformFeePercent: event.target.value })}
              />
            </label>
            <Savebar>
              <Savebar.Spacer />
              <Savebar.ConfirmButton
                disabled={createMutation.isLoading || sessionMutation.isLoading}
              >
                Create sandbox account
              </Savebar.ConfirmButton>
            </Savebar>
          </Box>
        </SettingsFieldStack>
      </SettingsSection>

      {error ? <Box role="alert">{error}</Box> : null}

      {clientSecret && publishableKey && connectInstance ? (
        <SettingsSection
          title="Embedded onboarding"
          ownership="channel"
          description="Complete seller verification and keep the account ready for direct charges."
        >
          <ConnectComponentsProvider connectInstance={connectInstance}>
            <ConnectNotificationBanner />
            <ConnectAccountOnboarding
              onExit={() => {
                setClientSecret(undefined);
                if (selectedChannelId) {
                  refreshMutation.mutate({ channelId: selectedChannelId });
                }
              }}
            />
          </ConnectComponentsProvider>
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Connected accounts"
        ownership="channel"
        description="Payment and payout details remain available in each seller's full Stripe Dashboard."
      >
        <SettingsFieldStack>
          {(accountsQuery.data ?? []).map((account) => (
            <Box
              key={account.channelId}
              display="flex"
              alignItems="center"
              justifyContent="space-between"
              gap={4}
            >
              <div>
                <strong>{account.brand}</strong>
                <div>
                  {account.cardPaymentsStatus === "active"
                    ? "Ready for direct charges"
                    : "Onboarding required"}
                </div>
                <div>Platform fee: {(account.platformFeeBasisPoints / 100).toFixed(2)}%</div>
                <PlatformFeeEditor
                  key={`${account.channelId}:${account.platformFeeBasisPoints}`}
                  channelId={account.channelId}
                  platformFeeBasisPoints={account.platformFeeBasisPoints}
                />
                {account.cardPaymentsStatus !== "active" &&
                account.outstandingRequirements?.length ? (
                  <ul>
                    {account.outstandingRequirements.map((requirement) => (
                      <li key={requirement}>{requirement}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedChannelId(account.channelId);
                    setError(undefined);
                    sessionMutation.mutate({ channelId: account.channelId });
                  }}
                >
                  {account.cardPaymentsStatus === "active" ? "Update details" : "Onboard"}
                </button>
                <button
                  type="button"
                  onClick={() => refreshMutation.mutate({ channelId: account.channelId })}
                >
                  Refresh
                </button>
                <a
                  href={`https://dashboard.stripe.com/${account.stripeAccountId}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Dashboard
                </a>
              </div>
            </Box>
          ))}
        </SettingsFieldStack>
      </SettingsSection>
    </AppPageShell>
  );
};

export default ConnectConfiguration;
