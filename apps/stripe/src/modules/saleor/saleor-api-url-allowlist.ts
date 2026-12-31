/**
 * Validates that a Saleor API URL is allowed by the configured domain pattern.
 *
 * Security requirements:
 * - Fail closed when no pattern is configured or the pattern is invalid.
 * - Parse the URL and reject credentials, ports, query strings, fragments, and
 *   non-GraphQL paths so a header such as
 *   `https://allowed.example/graphql/?x=https://allowed.example/graphql/`
 *   cannot slip past an unanchored pattern.
 * - Match the pattern against the canonical origin + pathname as a full match.
 */
export function isSaleorApiUrlAllowed(
  saleorApiUrl: string,
  allowedDomainPattern: string | undefined,
): boolean {
  const pattern = allowedDomainPattern?.trim();

  if (!pattern) {
    return false;
  }

  let parsed: URL;

  try {
    parsed = new URL(saleorApiUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return false;
  }

  if (parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash) {
    return false;
  }

  if (!parsed.hostname || !parsed.pathname.endsWith("/graphql/")) {
    return false;
  }

  const canonicalUrl = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;

  try {
    // Full-match even if an existing deployment configured an unanchored pattern.
    return new RegExp(`^(?:${pattern})$`).test(canonicalUrl);
  } catch {
    return false;
  }
}
