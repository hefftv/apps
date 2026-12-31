import { describe, expect, it } from "vitest";

import { isSaleorApiUrlAllowed } from "./saleor-api-url-allowlist";

describe("isSaleorApiUrlAllowed", () => {
  const exact = "^https://shop\\.heff\\.industries/graphql/$";

  it("fails closed when no pattern is configured", () => {
    expect(isSaleorApiUrlAllowed("https://shop.heff.industries/graphql/", undefined)).toBe(false);
    expect(isSaleorApiUrlAllowed("https://shop.heff.industries/graphql/", "   ")).toBe(false);
  });

  it("allows a URL matching the configured pattern", () => {
    expect(isSaleorApiUrlAllowed("https://shop.heff.industries/graphql/", exact)).toBe(true);
  });

  it("full-matches unanchored patterns to block path/query suffix tricks", () => {
    const unanchored = "https://shop\\.heff\\.industries/graphql/";

    expect(isSaleorApiUrlAllowed("https://shop.heff.industries/graphql/", unanchored)).toBe(true);
    expect(isSaleorApiUrlAllowed("https://shop.heff.industries/graphql/evil", unanchored)).toBe(
      false,
    );
  });

  it("rejects non-canonical URL parts", () => {
    expect(
      isSaleorApiUrlAllowed("https://shop.heff.industries/graphql/?x=https://shop.heff.industries/graphql/", exact),
    ).toBe(false);
    expect(isSaleorApiUrlAllowed("https://shop.heff.industries/graphql/#frag", exact)).toBe(false);
    expect(isSaleorApiUrlAllowed("https://user@shop.heff.industries/graphql/", exact)).toBe(false);
    expect(isSaleorApiUrlAllowed("https://shop.heff.industries:8443/graphql/", exact)).toBe(false);
    expect(isSaleorApiUrlAllowed("https://shop.heff.industries/graphql/evil", exact)).toBe(false);
  });

  it("rejects URLs outside the configured pattern", () => {
    expect(isSaleorApiUrlAllowed("https://evil.example/graphql/", exact)).toBe(false);
  });

  it("fails closed on invalid URL or pattern", () => {
    expect(isSaleorApiUrlAllowed("not a url", exact)).toBe(false);
    expect(isSaleorApiUrlAllowed("https://shop.heff.industries/graphql/", "([")).toBe(false);
  });
});
