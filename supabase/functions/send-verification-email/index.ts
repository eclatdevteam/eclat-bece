import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.76.1";
import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";
import { corsHeaders, preflight } from "../_shared/cors.ts";
import { clientIp } from "../_shared/passwordReset.ts";

// Phase 1 security hardening (audit findings 1.3, 2.5, 2.10):
// - The caller MUST present a valid Supabase JWT; identity comes from the
//   token's `sub` ONLY. Body user_id is ignored (kept optional in the schema
//   for older clients).
// - Codes are generated with crypto.getRandomValues (not Math.random).
// - Only the SHA-256 hash of the code is stored (code_hash column); the
//   plaintext exists solely inside the email.

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

const requestSchema = z.object({
  user_id: z.string().uuid().optional(), // DEPRECATED: ignored, kept for older clients
});

// Rate limit: minimum time between requests (in milliseconds)
const MIN_REQUEST_INTERVAL_MS = 60 * 1000; // 1 minute
const MAX_IP_REQUESTS_PER_HOUR = 10;

/** 6-digit code from a cryptographically secure random source. */
function generateCode(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (100000 + (buf[0] % 900000)).toString();
}

/** SHA-256 hex digest (matches verify-email-code). */
async function hashCode(code: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(code)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return preflight(req);
  }

  const cors = corsHeaders(req);

  try {
    // --- Authentication: the caller's JWT is the only source of identity ---
    const authHeader =
      req.headers.get("authorization") ?? req.headers.get("Authorization") ?? "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json", ...cors },
      });
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    const anonClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!
    );
    const { data: userData, error: userErr } =
      await anonClient.auth.getUser(token);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json", ...cors },
      });
    }
    const user_id = userData.user.id; // token-derived; body user_id is ignored

    const json = await req.json().catch(() => ({}));
    const parsed = requestSchema.safeParse(json);
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ error: "Invalid request", details: parsed.error.flatten() }),
        { status: 400, headers: { "Content-Type": "application/json", ...cors } }
      );
    }

    // Use service role to securely access database
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Per-IP throttling (audit finding 3.4): cap at 10 verification emails/hour per client IP.
    // Only headers the gateway sets itself are read (audit S4, N9). x-forwarded-for is not
    // one of them: it arrives as the caller sent it, so a caller could show a different
    // address on every request and never reach the cap.
    const requestIp = clientIp((name) => req.headers.get(name));

    if (requestIp) {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { count: ipCount, error: ipCountErr } = await supabase
        .from("verification_request_log")
        .select("id", { count: "exact", head: true })
        .eq("request_ip", requestIp)
        .gte("created_at", oneHourAgo);

      if (ipCountErr) {
        console.error("Failed to check IP verification rate limit", ipCountErr);
      } else if ((ipCount ?? 0) >= MAX_IP_REQUESTS_PER_HOUR) {
        console.warn("Per-IP verification rate limit hit for", requestIp);
        return new Response(
          JSON.stringify({
            error: "Too many verification code requests from this network. Please try again later.",
          }),
          { status: 429, headers: { "Content-Type": "application/json", ...cors } }
        );
      }
    }

    // Rate limiting: only count codes that are still valid for this user
    const { data: existingCode } = await supabase
      .from("email_verification_codes")
      .select("created_at")
      .eq("user_id", user_id)
      .eq("verified", false)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingCode) {
      const createdAt = new Date(existingCode.created_at).getTime();
      const now = Date.now();
      if (now - createdAt < MIN_REQUEST_INTERVAL_MS) {
        const waitSeconds = Math.ceil((MIN_REQUEST_INTERVAL_MS - (now - createdAt)) / 1000);
        console.warn("Rate limit hit for user", user_id, "wait", waitSeconds, "seconds");
        return new Response(
          JSON.stringify({
            error: `Please wait ${waitSeconds} seconds before requesting a new code.`,
            retry_after: waitSeconds,
          }),
          { status: 429, headers: { "Content-Type": "application/json", ...cors } }
        );
      }
    }

    // Fetch the user's email from Auth Admin (service role)
    const { data: userRes } = await supabase.auth.admin.getUserById(user_id);
    let toEmail: string | null = userRes?.user?.email ?? null;

    if (!toEmail) {
      // Fallback to profiles table if available
      const { data: profile } = await supabase
        .from("profiles")
        .select("email")
        .eq("id", user_id)
        .maybeSingle();
      toEmail = profile?.email ?? null;
    }

    if (!toEmail) {
      console.error("Email not found for user", user_id);
      return new Response(JSON.stringify({ error: "User email not found" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      });
    }

    // Generate + persist the code (hash only) — crypto-secure randomness
    const code = generateCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    const { error: insertError } = await supabase
      .from("email_verification_codes")
      .insert({
        user_id,
        code_hash: await hashCode(code),
        expires_at: expiresAt.toISOString(),
        failed_attempts: 0,
      });

    if (insertError) {
      console.error("Failed to insert verification code", insertError);
      return new Response(JSON.stringify({ error: "Failed to create verification code" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...cors },
      });
    }

    // Send the email via Resend
    let emailResponse: any;
    try {
      emailResponse = await resend.emails.send({
        from: "Éclat <noreply@eclatapp.xyz>",
        to: [toEmail],
        subject: "Your Éclat verification code",
        text: `Your Éclat verification code is ${code}. It expires in 10 minutes.`,
        html: `
          <!DOCTYPE html>
          <html>
            <head>
              <meta charset="utf-8" />
              <meta http-equiv="x-ua-compatible" content="ie=edge" />
              <meta name="viewport" content="width=device-width, initial-scale=1" />
              <title>Verify your email</title>
              <style>
                body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif; }
                .container { max-width: 600px; margin: 0 auto; padding: 32px 16px; }
                .code-box { background: #f7f7f7; border: 1px solid #e5e5e5; border-radius: 8px; padding: 24px; text-align: center; margin: 24px 0; }
                .code { font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #111827; font-family: 'SFMono-Regular', Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace; }
                .muted { color: #6b7280; font-size: 14px; }
              </style>
            </head>
            <body>
              <div class="container">
                <h1>Verify your email</h1>
                <p>Welcome to Éclat! Use the code below to verify your email address.</p>
                <div class="code-box"><div class="code">${code}</div></div>
                <p class="muted">This code expires in 10 minutes. If you didn't request this, you can safely ignore this email.</p>
              </div>
            </body>
          </html>
        `,
      });
      if (emailResponse.error) throw emailResponse.error;
    } catch (e: any) {
      console.warn("Retrying with fallback sender domain...", e.message);
      emailResponse = await resend.emails.send({
        from: "Éclat <noreply@bece.eclatapp.xyz>",
        to: [toEmail],
        subject: "Your Éclat verification code",
        text: `Your Éclat verification code is ${code}. It expires in 10 minutes.`,
        html: `
          <!DOCTYPE html>
          <html>
            <head>
              <meta charset="utf-8" />
              <meta http-equiv="x-ua-compatible" content="ie=edge" />
              <meta name="viewport" content="width=device-width, initial-scale=1" />
              <title>Verify your email</title>
              <style>
                body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif; }
                .container { max-width: 600px; margin: 0 auto; padding: 32px 16px; }
                .code-box { background: #f7f7f7; border: 1px solid #e5e5e5; border-radius: 8px; padding: 24px; text-align: center; margin: 24px 0; }
                .code { font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #111827; font-family: 'SFMono-Regular', Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace; }
                .muted { color: #6b7280; font-size: 14px; }
              </style>
            </head>
            <body>
              <div class="container">
                <h1>Verify your email</h1>
                <p>Welcome to Éclat! Use the code below to verify your email address.</p>
                <div class="code-box"><div class="code">${code}</div></div>
                <p class="muted">This code expires in 10 minutes. If you didn't request this, you can safely ignore this email.</p>
              </div>
            </body>
          </html>
        `,
      });
    }

    // Record request for per-IP throttling and opportunistically prune rows > 1 day old
    const { error: logErr } = await supabase
      .from("verification_request_log")
      .insert({ user_id, request_ip: requestIp });
    if (logErr) {
      console.warn("Failed to record verification_request_log entry:", logErr.message);
    }

    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    await supabase
      .from("verification_request_log")
      .delete()
      .lt("created_at", oneDayAgo);

    console.log("Verification email sent for user", user_id);

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...cors },
    });
  } catch (err) {
    console.error("send-verification-email error", err);
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }
});
