// Shared email helpers for Éclat Edge Functions (audit phase 4, finding 2.4).
//
// Every user-controlled value interpolated into an HTML email template MUST
// go through escapeHtml() first. Values are user-controlled even when they
// come from the database (full_name, school_name) — those fields are
// user-editable.

/** Escape a value for safe interpolation into HTML email bodies. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Escape a value used inside an href/mailto attribute. Beyond HTML escaping,
 * strip characters that could break out of the URL context. Use for email
 * addresses and other values placed into link attributes.
 */
export function escapeUrlValue(value: unknown): string {
  return escapeHtml(String(value ?? "").replace(/[<>"'`\\]/g, ""));
}
