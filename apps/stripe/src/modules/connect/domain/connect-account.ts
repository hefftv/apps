export type ConnectCapabilityStatus =
  | "active"
  | "pending"
  | "inactive"
  | "disabled"
  | "restricted"
  | "unknown";

export const DEFAULT_PLATFORM_FEE_BASIS_POINTS = 1000;
export const MAX_PLATFORM_FEE_BASIS_POINTS = 10000;

export const resolvePlatformFeeBasisPoints = (value: unknown): number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= MAX_PLATFORM_FEE_BASIS_POINTS
    ? value
    : DEFAULT_PLATFORM_FEE_BASIS_POINTS;

export type ConnectAccount = {
  channelId: string;
  stripeAccountId: string;
  email: string;
  brand: string;
  country: string;
  website: string;
  platformFeeBasisPoints: number;
  cardPaymentsStatus: ConnectCapabilityStatus;
  outstandingRequirements?: string[];
  lastEventId?: string;
  lastEventType?: string;
};
