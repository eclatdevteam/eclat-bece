// Where a link in an e-mail may point (phase S1, finding H1).
//
// The host of a link that carries a token (password reset, invitation setup) must
// not come from the request body, and not from a bare Origin header either: a
// caller can send any Origin it likes. resolveAppUrl accepts the request's Origin
// only when it is one of this project's own origins, and otherwise returns the
// configured URL.

/** Used when the request says nothing trustworthy and nothing is configured. */
export const DEFAULT_APP_URL = "https://eclatapp.xyz";

/**
 * The origins this project is served from. Keep equal to the Auth "Redirect URLs"
 * in the dashboard. They are listed here as well as in the ALLOWED_ORIGINS secret
 * (see cors.ts) because that secret can lag behind, and because staging and
 * production share this backend: one configured URL cannot be right for both.
 */
export const KNOWN_APP_ORIGINS: readonly string[] = [
  "https://eclatapp.com.ng",
  "https://www.eclatapp.com.ng",
  "https://eclatapp.xyz",
  "https://www.eclatapp.xyz",
  "http://localhost:8080",
  "http://localhost:5173",
];

/** An origin in the form it is compared in: trimmed, no trailing slashes. */
export function normalizeOrigin(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

/**
 * The base URL for a link sent in e-mail.
 *
 * `origin` is the request's Origin header, `allowed` the origins that are ours,
 * and `fallback` the configured URL for a request from anywhere else.
 */
export function resolveAppUrl(
  origin: string | null,
  allowed: readonly string[],
  fallback: string,
): string {
  const candidate = origin === null ? "" : normalizeOrigin(origin);
  if (candidate && allowed.some((known) => normalizeOrigin(known) === candidate)) {
    return candidate;
  }
  const configured = normalizeOrigin(fallback);
  return /^https?:\/\/[^\s/]+/.test(configured) ? configured : DEFAULT_APP_URL;
}
