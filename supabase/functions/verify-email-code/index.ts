import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.76.1";
import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";
import { corsHeaders, preflight } from "../_shared/cors.ts";

// Phase 1 security hardening (audit findings 1.1, 2.5, 2.10):
// - The caller MUST present a valid Supabase JWT; identity comes from the
//   token's `sub` ONLY. Any user_id in the body is ignored (the field stays
//   in the schema for older clients but is no longer trusted).
// - Codes are stored as SHA-256 hashes; this function hashes the submitted
//   code and compares against code_hash.
// - Client-side RLS policies on email_verification_codes were dropped
//   (20261129100000_verification_hardening.sql); only the service role in
//   this function and send-verification-email can read/write codes.

const requestSchema = z.object({
  user_id: z.string().uuid().optional(), // DEPRECATED: ignored, kept for older clients
  code: z.string().regex(/^\d{6}$/),
});

const MAX_FAILED_ATTEMPTS = 5;

/** SHA-256 hex digest of the 6-digit code (matches send-verification-email). */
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
    const { code } = parsed.data;

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // --- Lockout state: latest unexpired code for this user ---
    const { data: latestCode } = await supabase
      .from("email_verification_codes")
      .select("id, failed_attempts")
      .eq("user_id", user_id)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestCode && (latestCode.failed_attempts || 0) >= MAX_FAILED_ATTEMPTS) {
      console.warn("Too many failed attempts for user", user_id);
      return new Response(
        JSON.stringify({ error: "Too many failed attempts. Please request a new code." }),
        { status: 429, headers: { "Content-Type": "application/json", ...cors } }
      );
    }

    // --- Find a matching, unexpired, unverified code (hash comparison) ---
    const codeHash = await hashCode(code);
    const { data: verification } = await supabase
      .from("email_verification_codes")
      .select("id")
      .eq("user_id", user_id)
      .eq("code_hash", codeHash)
      .eq("verified", false)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .maybeSingle();

    if (!verification) {
      if (latestCode) {
        await supabase
          .from("email_verification_codes")
          .update({ failed_attempts: (latestCode.failed_attempts || 0) + 1 })
          .eq("id", latestCode.id);
        console.warn("Invalid code attempt, incremented failed_attempts for user", user_id);
      }
      return new Response(
        JSON.stringify({ error: "Invalid or expired code" }),
        { status: 400, headers: { "Content-Type": "application/json", ...cors } }
      );
    }

    // --- Mark the code verified (single use) ---
    const { error: updateCodeError } = await supabase
      .from("email_verification_codes")
      .update({ verified: true })
      .eq("id", verification.id);

    if (updateCodeError) {
      console.error("Failed to update code as verified", updateCodeError);
      return new Response(
        JSON.stringify({ error: "Failed to verify code" }),
        { status: 500, headers: { "Content-Type": "application/json", ...cors } }
      );
    }

    // --- Mark the profile verified (service role; column not client-writable) ---
    const { error: profileError } = await supabase
      .from("profiles")
      .update({ email_verified: true })
      .eq("id", user_id);

    if (profileError) {
      console.error("Failed to update profile email_verified", profileError);
      return new Response(
        JSON.stringify({ error: "Failed to update profile" }),
        { status: 500, headers: { "Content-Type": "application/json", ...cors } }
      );
    }

    // --- Confirm email in Supabase Auth ---
    const { error: confirmError } = await supabase.auth.admin.updateUserById(
      user_id,
      { email_confirm: true }
    );

    if (confirmError) {
      console.error("Failed to confirm email in auth system", confirmError);
      return new Response(
        JSON.stringify({ error: "Failed to confirm email" }),
        { status: 500, headers: { "Content-Type": "application/json", ...cors } }
      );
    }

    // --- Auto-provision user role and specific role record (parent or school) ---
    let resolvedRole: string | undefined;
    try {
      const { data: authUser, error: getUserErr } =
        await supabase.auth.admin.getUserById(user_id);
      if (!getUserErr && authUser?.user) {
        resolvedRole = authUser.user.user_metadata?.role as string | undefined;

        if (resolvedRole === "parent") {
          const { error: roleErr } = await supabase
            .from("user_roles")
            .upsert({ user_id, role: "parent" }, { onConflict: "user_id,role" });
          if (roleErr) console.error("Error provisioning parent role:", roleErr);

          const { data: parentExists } = await supabase
            .from("parents")
            .select("id")
            .eq("user_id", user_id)
            .maybeSingle();

          if (!parentExists) {
            const { error: parentInsertErr } = await supabase
              .from("parents")
              .insert({ user_id });
            if (parentInsertErr) console.error("Error inserting parent record:", parentInsertErr);
          }
        } else if (resolvedRole === "school") {
          const { error: roleErr } = await supabase
            .from("user_roles")
            .upsert({ user_id, role: "school" }, { onConflict: "user_id,role" });
          if (roleErr) console.error("Error provisioning school role:", roleErr);

          const { data: schoolExists } = await supabase
            .from("schools")
            .select("id")
            .eq("user_id", user_id)
            .maybeSingle();

          if (!schoolExists) {
            const schoolName =
              authUser.user.user_metadata?.school_name ||
              authUser.user.user_metadata?.schoolName ||
              null;
            const { error: schoolInsertErr } = await supabase
              .from("schools")
              .insert({ user_id, school_name: schoolName });
            if (schoolInsertErr) console.error("Error inserting school record:", schoolInsertErr);
          }
        }
      }
    } catch (provisionErr) {
      console.error("Auto-provisioning error during email verification:", provisionErr);
      // Do not block verification success; client fallback will catch this
    }

    console.log("Email verified successfully for user", user_id, "role:", resolvedRole);
    return new Response(JSON.stringify({ ok: true, role: resolvedRole }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...cors },
    });
  } catch (err) {
    console.error("verify-email-code error", err);
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }
});
