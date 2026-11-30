// Shared CORS helpers for Éclat Edge Functions (audit finding 1.5, phase 1).
//
// Replaces the per-function hardcoded `Access-Control-Allow-Origin: "*"`
// with an explicit origin allowlist. The allowed origins come from the
// ALLOWED_ORIGINS function secret (comma-separated), set with:
//
//   npx supabase secrets set ALLOWED_ORIGINS=https://eclatapp.com.ng,https://www.eclatapp.xyz,http://localhost:8080
//
// A request from a foreign origin receives no Access-Control-Allow-Origin
// header at all (browsers treat that as a blocked response), while same-site
// and allowed origins pass through. OPTIONS preflights from allowed origins
// succeed; from others they return 204 without the CORS grant.

export const CORS_ALLOW_HEADERS =
  "authorization, x-client-info, apikey, content-type";

export function allowedOrigins(): string[] {
  return (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/$/, ""))
    .filter((o) => o.length > 0);
}

function isAllowed(origin: string | null): boolean {
  if (!origin) return false;
  const normalized = origin.replace(/\/$/, "");
  return allowedOrigins().includes(normalized);
}

/** CORS headers reflecting the request origin when it is allowlisted. */
export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": CORS_ALLOW_HEADERS,
    Vary: "Origin", // caches must key on Origin
  };
  if (isAllowed(origin)) {
    headers["Access-Control-Allow-Origin"] = origin as string;
  }
  return headers;
}

/** Preflight (OPTIONS) response with CORS headers when allowlisted. */
export function preflight(req: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}
