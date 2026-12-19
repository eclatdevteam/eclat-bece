import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.76.1'
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.76.1'

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

import { allowedOrigins, corsHeaders, preflight } from "../_shared/cors.ts"
import { escapeHtml } from "../_shared/email.ts"
import { DEFAULT_APP_URL, KNOWN_APP_ORIGINS, resolveAppUrl } from "../_shared/appUrl.ts"
import {
  PASSWORD_RESET_LIMITS,
  clientIp,
  isPasswordResetThrottled,
  parseResetRole,
  sha256Hex,
  windowStart
} from "../_shared/passwordReset.ts"

// Per-request CORS headers (set at the top of the handler below).
let cors: Record<string, string> = {}

// The request does not carry the link host. The handler chooses it (finding H1).
interface PasswordResetRequest {
  email: string
  role?: unknown
}

// One answer for every request with a well-formed address: the link was sent, it
// was skipped because of the limit, or there is no such account. The response
// must not say which.
const ACCEPTED_MESSAGE = 'If an account exists with this email, a reset link has been dispatched.'

type AdminClient = SupabaseClient

/** Requests logged for `value` in `column` since `since`; null when the log could not be read. */
async function countRecentRequests(
  supabaseAdmin: AdminClient,
  column: 'email_hash' | 'request_ip',
  value: string,
  since: string
): Promise<number | null> {
  const { count, error } = await supabaseAdmin
    .from('password_reset_request_log')
    .select('id', { count: 'exact', head: true })
    .eq(column, value)
    .gte('created_at', since)
  if (error) {
    console.error(`Failed to read password_reset_request_log by ${column}:`, error.message)
    return null
  }
  return count ?? 0
}

function accepted(): Response {
  return new Response(
    JSON.stringify({ success: true, message: ACCEPTED_MESSAGE }),
    { status: 200, headers: { 'Content-Type': 'application/json', ...cors } }
  )
}

serve(async (req) => {
  // Handle CORS preflight requests
  cors = corsHeaders(req)
  if (req.method === 'OPTIONS') {
    return preflight(req)
  }

  try {
    const supabaseAdmin = createClient(
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    )

    const { email, role: requestedRole } = await req.json() as PasswordResetRequest

    if (!email || !email.includes('@')) {
      return new Response(
        JSON.stringify({ success: false, error: 'A valid email address is required' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...cors } }
      )
    }

    const cleanEmail = email.trim().toLowerCase()

    // The host of the link is chosen here and nowhere else: not from the body, and
    // from the Origin header only when it is one of our own. Staging and production
    // share this backend, so the Origin is what tells them apart.
    const siteUrl = resolveAppUrl(
      req.headers.get('origin'),
      [...KNOWN_APP_ORIGINS, ...allowedOrigins()],
      Deno.env.get('PUBLIC_SITE_URL') || DEFAULT_APP_URL
    )

    // The role is written into the link inside the e-mail, so it has to be one of ours
    const role = parseResetRole(requestedRole)
    const isAdmin = role === 'admin'
    const targetRedirectBase = isAdmin
      ? `${siteUrl}/admin/reset-password`
      : `${siteUrl}/password-reset`

    const roleParam = role && role !== 'general' ? `&role=${role}` : ''

    // Over the limit: no link is generated and nothing is sent. The answer is the
    // same as for a sent link.
    const requestIp = clientIp((name) => req.headers.get(name))
    const emailHash = await sha256Hex(cleanEmail)
    const [emailRequests, ipRequests] = await Promise.all([
      countRecentRequests(supabaseAdmin, 'email_hash', emailHash, windowStart(PASSWORD_RESET_LIMITS.perEmailWindowMs)),
      requestIp
        ? countRecentRequests(supabaseAdmin, 'request_ip', requestIp, windowStart(PASSWORD_RESET_LIMITS.perIpWindowMs))
        : Promise.resolve(null)
    ])
    if (isPasswordResetThrottled(emailRequests, ipRequests)) {
      console.warn('Password reset request skipped: over the limit')
      return accepted()
    }

    // Generate recovery link using Supabase Admin API
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'recovery',
      email: cleanEmail,
      options: {
        redirectTo: `${targetRedirectBase}?type=recovery${roleParam}`,
      },
    })

    if (linkError) {
      console.warn('generateLink warning:', linkError.message)
      // No such account, or Auth would not issue a link. Same answer as a sent one
      return accepted()
    }

    const hashedToken = linkData?.properties?.hashed_token
    const emailOtp = linkData?.properties?.email_otp

    // Construct DIRECT application link (bypassing raw Supabase internal project URL)
    const directActionLink = hashedToken
      ? `${targetRedirectBase}?token_hash=${hashedToken}&type=recovery${roleParam}`
      : (linkData?.properties?.action_link || `${targetRedirectBase}?type=recovery${roleParam}`)

    // Check if user is an admin in database
    let adminName = 'Administrator'
    let adminId: string | null = null
    if (isAdmin) {
      const { data: adminRecord } = await supabaseAdmin
        .from('admins')
        .select('id, full_name')
        .eq('user_id', linkData.user.id)
        .maybeSingle()

      if (adminRecord) {
        adminName = adminRecord.full_name || 'Administrator'
        adminId = adminRecord.id
      }
    }

    // Email Template definition
    const subject = isAdmin
      ? '🔒 Reset Your Éclat Administrator Password'
      : 'Reset Your Éclat Password'

    const emailHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f8fafc;">
  <div style="background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
    
    <!-- Header -->
    <div style="background: ${isAdmin ? 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)' : 'linear-gradient(135deg, #0ea5e9 0%, #2563eb 100%)'}; padding: 32px 24px; text-align: center;">
      <div style="font-size: 36px; margin-bottom: 8px;">${isAdmin ? '🛡️' : '🔑'}</div>
      <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">
        ${isAdmin ? 'Éclat Admin Security' : 'Éclat Password Reset'}
      </h1>
      <p style="color: rgba(255, 255, 255, 0.85); margin: 6px 0 0 0; font-size: 13px;">
        ${isAdmin ? 'Authorized Administrator Password Recovery' : 'Account Security Verification'}
      </p>
    </div>

    <!-- Body -->
    <div style="padding: 32px 24px;">
      <p style="font-size: 15px; color: #334155; margin-top: 0;">
        Hello <strong>${isAdmin ? escapeHtml(adminName) : 'there'}</strong>,
      </p>
      
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        We received a request to reset the password associated with your account (<strong>${escapeHtml(cleanEmail)}</strong>).
      </p>

      <!-- CTA Button -->
      <div style="text-align: center; margin: 32px 0;">
        <a href="${directActionLink}" 
           style="background: ${isAdmin ? '#0f172a' : '#0284c7'}; color: #ffffff; padding: 14px 32px; border-radius: 12px; text-decoration: none; font-weight: 700; font-size: 15px; display: inline-block; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);">
          ${isAdmin ? 'Configure New Admin Password →' : 'Reset My Password →'}
        </a>
      </div>

      <div style="background-color: #f1f5f9; border-radius: 10px; padding: 16px; margin-bottom: 24px; border: 1px solid #e2e8f0;">
        <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
          ⏱️ <strong>Security Notice:</strong> This password reset link will expire in <strong>1 hour</strong>. If you did not request this password reset, you can safely ignore this email — your account remains secure.
        </p>
      </div>

      <p style="font-size: 12px; color: #94a3b8; line-height: 1.5; margin-bottom: 0;">
        If the button above does not work, copy and paste this link into your browser:<br>
        <a href="${directActionLink}" style="color: #0284c7; word-break: break-all; font-size: 11px;">${directActionLink}</a>
      </p>
    </div>

    <!-- Footer -->
    <div style="background-color: #f8fafc; padding: 20px 24px; text-align: center; border-top: 1px solid #e2e8f0;">
      <p style="margin: 0; font-size: 12px; color: #94a3b8;">
        © ${new Date().getFullYear()} Éclat Education Platform. All rights reserved.
      </p>
    </div>
  </div>
</body>
</html>
    `

    // Attempt sending email via Resend (try eclatapp.xyz first, fallback to bece.eclatapp.xyz if domain unverified)
    let resendResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: 'Éclat Security <noreply@eclatapp.xyz>',
        to: [cleanEmail],
        subject: subject,
        html: emailHtml,
      }),
    })

    let resendResult = await resendResponse.json()

    // Fallback if domain is configured under bece.eclatapp.xyz in Resend
    if (!resendResponse.ok && (resendResult.message?.includes('domain') || resendResult.message?.includes('verify'))) {
      console.warn('Retrying with fallback sender domain...', resendResult.message)
      resendResponse = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${RESEND_API_KEY}`,
        },
        body: JSON.stringify({
          from: 'Éclat Security <noreply@bece.eclatapp.xyz>',
          to: [cleanEmail],
          subject: subject,
          html: emailHtml,
        }),
      })
      resendResult = await resendResponse.json()
    }

    if (!resendResponse.ok) {
      console.error('Resend dispatch error:', resendResult)
      throw new Error(resendResult.message || 'Failed to dispatch email through Resend')
    }

    // Sent. Count it against the limits, and prune rows more than a day old
    const { error: logErr } = await supabaseAdmin
      .from('password_reset_request_log')
      .insert({ email_hash: emailHash, request_ip: requestIp })
    if (logErr) {
      console.warn('Failed to record password_reset_request_log entry:', logErr.message)
    }
    await supabaseAdmin
      .from('password_reset_request_log')
      .delete()
      .lt('created_at', windowStart(PASSWORD_RESET_LIMITS.retentionMs))

    // Audit log for admin password reset requests
    if (isAdmin && adminId) {
      try {
        await supabaseAdmin.rpc('log_admin_action', {
          _admin_id: adminId,
          _action: 'request_password_reset',
          _resource_type: 'admin',
          _resource_id: adminId,
          _details: {
            email: cleanEmail,
            origin: siteUrl,
            direct_link_used: !!hashedToken,
          },
        })
      } catch (logErr) {
        console.warn('Audit log error on reset request:', logErr)
      }
    }

    return accepted()
  } catch (error: any) {
    console.error('Error in send-password-reset function:', error)
    return new Response(
      JSON.stringify({ success: false, error: error.message || 'Internal server error' }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...cors } }
    )
  }
})
