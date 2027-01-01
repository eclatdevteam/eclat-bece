import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.76.1";
import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";

import { corsHeaders, preflight } from "../_shared/cors.ts";
import { escapeHtml, escapeUrlValue } from "../_shared/email.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

// The request holds the message only. Who sends is read from the signed-in caller:
// an id in the body names nobody.
const requestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(5, "Message must be at least 5 characters")
    .max(2000, "Message must be at most 2000 characters"),
});

// How many messages one account may send to the support desk in an hour.
const HOURLY_LIMIT = 3;
const HOUR_MS = 60 * 60 * 1000;

// What the support desk is told about the caller.
const ROLE_LABELS: Record<string, string> = {
  parent: "Parent Account",
  student: "Student Account",
  school: "School Account",
  teacher: "Teacher Account",
  admin: "Admin Account",
};
const ROLE_WORDS: Record<string, string> = {
  parent: "Parent",
  student: "Student",
  school: "School",
  teacher: "Teacher",
  admin: "Admin",
};


// Per-request CORS headers (set at the top of the handler below).
let cors: Record<string, string> = {};

serve(async (req) => {
  cors = corsHeaders(req);

  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return preflight(req);
  }

  try {
    const json = await req.json().catch(() => ({}));
    const parsed = requestSchema.safeParse(json);
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ error: "Invalid request data", details: parsed.error.flatten() }),
        { status: 400, headers: { "Content-Type": "application/json", ...cors } }
      );
    }

    const { message } = parsed.data;

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Who is sending: the signed-in caller, as Auth reads the token.
    const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json", ...cors },
      });
    }
    const token = authHeader.replace(/^[Bb]earer\s+/, "").trim();
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json", ...cors },
      });
    }
    const senderId = userData.user.id;

    // Supabase service client
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // The limit: how many messages this account has sent in the last hour. A count
    // that cannot be read stops the mail; the limit is never skipped.
    const since = new Date(Date.now() - HOUR_MS).toISOString();
    const { count, error: countError } = await supabase
      .from("support_message_log")
      .select("id", { count: "exact", head: true })
      .eq("user_id", senderId)
      .gte("created_at", since);
    if (countError) {
      console.error("Error counting support messages:", countError.message);
      return new Response(JSON.stringify({ error: "Internal error occurred" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...cors },
      });
    }
    if ((count ?? 0) >= HOURLY_LIMIT) {
      return new Response(
        JSON.stringify({
          error: `You have sent ${HOURLY_LIMIT} support messages in the last hour. Please try again later.`,
        }),
        { status: 429, headers: { "Content-Type": "application/json", ...cors } },
      );
    }

    // Fetch the caller's profile
    const { data: profile, error: profileErr } = await supabase
      .from("profiles")
      .select("full_name, display_name, email")
      .eq("id", senderId)
      .single();

    if (profileErr || !profile) {
      console.error("Error fetching user profile", profileErr);
      return new Response(JSON.stringify({ error: "User profile not found" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      });
    }

    // The caller's role, so that the support desk sees who is writing
    const { data: roleRows } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", senderId)
      .limit(1);
    const role: string = typeof roleRows?.[0]?.role === "string" ? roleRows[0].role : "";
    const roleLabel = ROLE_LABELS[role] ?? "Account";
    const roleWord = ROLE_WORDS[role] ?? "User";

    const senderName = profile.full_name || profile.display_name || "A user";
    const senderEmail = profile.email;
    const safeName = escapeHtml(senderName);
    const safeEmail = escapeUrlValue(senderEmail);
    const safeMessage = escapeHtml(message);

    // Send the email via Resend to support@eclatapp.xyz
    let emailResponse: any;
    try {
      emailResponse = await resend.emails.send({
        from: "Éclat Support Desk <support@eclatapp.xyz>",
        to: ["support@eclatapp.xyz"],
        subject: `[Support Query] from ${senderName}`,
        text: `Support Message from ${senderName} (${senderEmail}):\n\n${message}`,
        html: `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8" />
            <title>New Support Query</title>
            <style>
              body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif; line-height: 1.5; color: #333; }
              .container { max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 8px; }
              .header { background-color: #f8f9fa; padding: 15px; border-radius: 6px; margin-bottom: 20px; border-left: 4px solid #0891b2; }
              .message-box { background-color: #f1f3f5; padding: 15px; border-radius: 6px; border-left: 4px solid #0891b2; font-style: italic; white-space: pre-wrap; margin-top: 10px; }
              p { margin: 8px 0; }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="header">
                <h2 style="margin-top: 0; color: #0891b2;">New Support Ticket</h2>
                <p><strong>From:</strong> ${safeName} (<a href="mailto:${safeEmail}">${safeEmail}</a>)</p>
                <p><strong>Role:</strong> ${roleLabel}</p>
                <p><strong>Date:</strong> ${new Date().toLocaleString()}</p>
              </div>
              <p><strong>Message from ${roleWord}:</strong></p>
              <div class="message-box">${safeMessage}</div>
            </div>
          </body>
        </html>
      `,
    });
      if (emailResponse.error) throw emailResponse.error;
    } catch (e: any) {
      console.warn("Retrying support email with fallback domain...", e.message);
      emailResponse = await resend.emails.send({
        from: "Éclat Support Desk <support@bece.eclatapp.xyz>",
        to: ["support@eclatapp.xyz"],
        subject: `[Support Query] from ${senderName}`,
        text: `Support Message from ${senderName} (${senderEmail}):\n\n${message}`,
        html: `
          <!DOCTYPE html>
          <html>
            <head>
              <meta charset="utf-8" />
              <title>New Support Query</title>
              <style>
                body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif; line-height: 1.5; color: #333; }
                .container { max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 8px; }
                .header { background-color: #f8f9fa; padding: 15px; border-radius: 6px; margin-bottom: 20px; border-left: 4px solid #0891b2; }
                .message-box { background-color: #f1f3f5; padding: 15px; border-radius: 6px; border-left: 4px solid #0891b2; font-style: italic; white-space: pre-wrap; margin-top: 10px; }
                p { margin: 8px 0; }
              </style>
            </head>
            <body>
              <div class="container">
                <div class="header">
                  <h2 style="margin-top: 0; color: #0891b2;">New Support Ticket</h2>
                  <p><strong>From:</strong> ${safeName} (<a href="mailto:${safeEmail}">${safeEmail}</a>)</p>
                  <p><strong>Role:</strong> ${roleLabel}</p>
                  <p><strong>Date:</strong> ${new Date().toLocaleString()}</p>
                </div>
                <p><strong>Message from ${roleWord}:</strong></p>
                <div class="message-box">${safeMessage}</div>
              </div>
            </body>
          </html>
        `,
      });
    }

    // The mail is on its way: count it against the caller's limit.
    const { error: logError } = await supabase.from("support_message_log").insert({ user_id: senderId });
    if (logError) console.error("Could not record the support message for the hourly limit:", logError.message);

    console.log("Support email sent successfully for user:", senderId);

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...cors },
    });

  } catch (err: any) {
    console.error("send-support-email error:", err);
    return new Response(JSON.stringify({ error: "Internal error occurred" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }
});
