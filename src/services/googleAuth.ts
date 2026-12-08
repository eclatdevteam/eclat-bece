import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type GoogleAuthRole = "parent" | "school";

export type GoogleAuthCompletionResult =
  | { status: "redirect"; path: string }
  | { status: "incompatible"; backPath: string; message: string }
  | { status: "setup_required"; message: string }
  | { status: "error"; message: string };

export interface GoogleNoncePair {
  rawNonce: string;
  hashedNonce: string;
}

/**
 * Generates a cryptographic raw nonce and its SHA-256 hex digest.
 * Google Identity Services receives the hashed nonce; Supabase receives
 * the raw nonce and hashes it server-side to prevent token replay.
 */
export async function generateGoogleNonce(): Promise<GoogleNoncePair> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const rawNonce = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

  const encoded = new TextEncoder().encode(rawNonce);
  const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
  const hashedNonce = Array.from(new Uint8Array(hashBuffer), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");

  return { rawNonce, hashedNonce };
}

/**
 * Parses OAuth errors from BOTH query string (PKCE flow) and URL hash
 * fragment (implicit flow) so cancelled sign-ins never hang waiting on a session.
 */
export function extractOAuthErrorFromLocation(
  search: string,
  hash: string
): { error: string; description: string | null } | null {
  const searchParams = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);

  const error = searchParams.get("error") || hashParams.get("error");
  if (!error) return null;

  const description =
    searchParams.get("error_description") || hashParams.get("error_description");
  return { error, description };
}

export function dashboardPathForRole(role: string): string {
  switch (role) {
    case "parent":
      return "/dashboard/parent";
    case "school":
      return "/dashboard/school";
    case "teacher":
      return "/dashboard/teacher";
    case "admin":
      return "/admin";
    default:
      return "/dashboard/student";
  }
}

/**
 * Shared post-authentication state machine for both Google Identity Services
 * (signInWithIdToken) and OAuth redirect callbacks (/auth/callback).
 */
export async function completeGoogleAuthSession(params: {
  session: Session;
  targetRole: string | null;
  schoolName?: string | null;
}): Promise<GoogleAuthCompletionResult> {
  const { session, targetRole, schoolName } = params;
  const user = session.user;
  const cleanSchoolName = schoolName?.trim() || undefined;

  // 1. Check whether this user already has a role in the database.
  const { data: roleData } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (roleData) {
    const userRole = roleData.role;

    // Enforce portal role isolation when a specific portal was targeted.
    if (targetRole && userRole !== targetRole) {
      await supabase.auth.signOut();
      const backPath =
        targetRole === "parent"
          ? "/parent-login"
          : targetRole === "school"
          ? "/school-login"
          : "/auth/login/role-selection";

      return {
        status: "incompatible",
        backPath,
        message: `This email is registered under a different account type and cannot be used for ${
          targetRole === "parent" ? "Parent" : "School"
        } access. Please sign in through your designated portal or use a different email.`,
      };
    }

    // If a pre-existing email/password user had email_verified = false and
    // just signed in with Google, ask provision-user to flip email_verified
    // server-side (column is not client-writable).
    const { data: profileData } = await supabase
      .from("profiles")
      .select("email_verified")
      .eq("id", user.id)
      .maybeSingle();

    if (profileData?.email_verified === false) {
      await supabase.functions.invoke("provision-user", {
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: { role: userRole },
      });
    }

    // Returning schools that have not completed their school name yet go to onboarding.
    if (userRole === "school") {
      const { data: schoolProfile } = await supabase
        .from("schools")
        .select("school_name")
        .eq("user_id", user.id)
        .maybeSingle();

      if (schoolProfile && !schoolProfile.school_name) {
        return { status: "redirect", path: "/onboarding/school" };
      }
    }

    return { status: "redirect", path: dashboardPathForRole(userRole) };
  }

  // 2. New Google user — validate requested self-service role.
  if (!targetRole || !["parent", "school"].includes(targetRole)) {
    await supabase.auth.signOut();
    return {
      status: "setup_required",
      message: "Please choose Parent or School before using Google sign-in.",
    };
  }

  // 3. Persist role (and optional school name) in user_metadata.
  const { error: updateError } = await supabase.auth.updateUser({
    data: {
      role: targetRole,
      ...(cleanSchoolName ? { school_name: cleanSchoolName } : {}),
    },
  });
  if (updateError) {
    console.error("Error updating user metadata:", updateError);
  }

  // Use the freshest access token after metadata update.
  const {
    data: { session: latestSession },
  } = await supabase.auth.getSession();
  const accessToken = latestSession?.access_token || session.access_token;

  // 4. Provision base records + server-side email_verified = true.
  const { error: provisionError } = await supabase.functions.invoke("provision-user", {
    headers: { Authorization: `Bearer ${accessToken}` },
    body: {
      role: targetRole,
      school_name: cleanSchoolName,
    },
  });

  if (provisionError) {
    console.error("Provision error:", provisionError);
    await supabase.auth.signOut();
    return {
      status: "error",
      message: "Unable to complete account setup. Please try again.",
    };
  }

  return {
    status: "redirect",
    path: targetRole === "parent" ? "/onboarding/parent" : "/onboarding/school",
  };
}

let gisScriptPromise: Promise<void> | null = null;

/**
 * Loads Google Identity Services (https://accounts.google.com/gsi/client) once.
 */
export function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("GIS requires a browser environment"));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }
  if (gisScriptPromise) {
    return gisScriptPromise;
  }

  gisScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => {
        gisScriptPromise = null;
        reject(new Error("Failed to load Google Identity Services"));
      }, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error("Failed to load Google Identity Services"));
    };
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

declare global {
  interface GoogleCredentialResponse {
    credential: string;
    select_by?: string;
  }

  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (response: GoogleCredentialResponse) => void;
            nonce?: string;
            ux_mode?: "popup" | "redirect";
            context?: "signin" | "signup" | "use";
            auto_select?: boolean;
            itp_support?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              type?: "standard" | "icon";
              theme?: "outline" | "filled_blue" | "filled_black";
              size?: "large" | "medium" | "small";
              text?: "signin_with" | "signup_with" | "continue_with" | "signup";
              shape?: "rectangular" | "pill" | "circle" | "square";
              width?: number;
              logo_alignment?: "left" | "center";
            }
          ) => void;
        };
      };
    };
  }
}
