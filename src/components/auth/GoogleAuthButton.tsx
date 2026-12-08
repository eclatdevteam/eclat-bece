import { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useTheme } from "next-themes";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { getSafeErrorMessage } from "@/lib/errorUtils";
import {
  completeGoogleAuthSession,
  generateGoogleNonce,
  loadGoogleIdentityScript,
  type GoogleAuthRole,
} from "@/services/googleAuth";

export interface GoogleAuthButtonProps {
  role: GoogleAuthRole;
  mode: "login" | "signup";
  disabled?: boolean;
  /** Optional getter evaluated when Google auth completes (e.g. school name input). */
  getSchoolName?: () => string | undefined;
  /** When true, requires `termsAccepted` to be checked before triggering Google sign-up. */
  requireTermsAccepted?: boolean;
  termsAccepted?: boolean;
  termsErrorMessage?: string;
  className?: string;
}

export function GoogleAuthButton({
  role,
  mode,
  disabled = false,
  getSchoolName,
  requireTermsAccepted = false,
  termsAccepted = true,
  termsErrorMessage = "Please accept the terms and policies before continuing with Google.",
  className = "mt-3",
}: GoogleAuthButtonProps) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { resolvedTheme } = useTheme();

  const googleClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
  const [gisReady, setGisReady] = useState(false);
  const [gisFailed, setGisFailed] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const rawNonceRef = useRef<string | null>(null);
  const getSchoolNameRef = useRef(getSchoolName);
  getSchoolNameRef.current = getSchoolName;

  const handleFallbackOAuth = useCallback(async () => {
    if (requireTermsAccepted && !termsAccepted) {
      toast({
        title: "Agreement Required",
        description: termsErrorMessage,
        variant: "destructive",
      });
      return;
    }

    try {
      setIsAuthenticating(true);
      localStorage.setItem("pendingRole", role);

      if (role === "school") {
        const schoolName = getSchoolNameRef.current?.()?.trim() || "";
        if (schoolName) {
          localStorage.setItem("pendingSchoolName", schoolName);
        } else {
          localStorage.removeItem("pendingSchoolName");
        }
      } else {
        localStorage.removeItem("pendingSchoolName");
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?role=${role}`,
          queryParams: {
            access_type: "offline",
            prompt: "select_account",
          },
        },
      });

      if (error) {
        toast({
          title: mode === "signup" ? "Google Sign-Up Failed" : "Google Sign-In Failed",
          description: getSafeErrorMessage(error),
          variant: "destructive",
        });
      }
    } catch (error: unknown) {
      toast({
        title: "Error",
        description: getSafeErrorMessage(error),
        variant: "destructive",
      });
    } finally {
      setIsAuthenticating(false);
    }
  }, [requireTermsAccepted, termsAccepted, termsErrorMessage, role, mode, toast]);

  const handleCredentialCallback = useCallback(
    async (response: GoogleCredentialResponse) => {
      const idToken = response?.credential;
      if (!idToken) {
        toast({
          title: mode === "signup" ? "Google Sign-Up Failed" : "Google Sign-In Failed",
          description: "No credential returned from Google. Please try again.",
          variant: "destructive",
        });
        return;
      }

      setIsAuthenticating(true);
      try {
        const { data, error } = await supabase.auth.signInWithIdToken({
          provider: "google",
          token: idToken,
          nonce: rawNonceRef.current || undefined,
        });

        if (error || !data.session) {
          toast({
            title: mode === "signup" ? "Google Sign-Up Failed" : "Google Sign-In Failed",
            description: error ? getSafeErrorMessage(error) : "Unable to establish session.",
            variant: "destructive",
          });
          return;
        }

        const schoolName = role === "school" ? getSchoolNameRef.current?.() : undefined;
        const result = await completeGoogleAuthSession({
          session: data.session,
          targetRole: role,
          schoolName,
        });

        if (result.status === "redirect") {
          navigate(result.path);
        } else if (result.status === "incompatible") {
          toast({
            title: "Account Incompatible",
            description: result.message,
            variant: "destructive",
          });
          navigate(result.backPath);
        } else if (result.status === "setup_required") {
          toast({
            title: "Setup Required",
            description: result.message,
            variant: "destructive",
          });
          navigate("/auth/login/role-selection");
        } else {
          toast({
            title: "Setup Failed",
            description: result.message,
            variant: "destructive",
          });
          navigate("/auth/login/role-selection");
        }
      } catch (err: unknown) {
        console.error("GIS Google sign-in error:", err);
        toast({
          title: "Error",
          description: getSafeErrorMessage(err),
          variant: "destructive",
        });
      } finally {
        setIsAuthenticating(false);
      }
    },
    [mode, role, navigate, toast]
  );

  // Initialize Google Identity Services button whenever VITE_GOOGLE_CLIENT_ID is configured.
  useEffect(() => {
    if (!googleClientId || gisFailed) return;

    let cancelled = false;

    const initGis = async () => {
      try {
        await loadGoogleIdentityScript();
        if (cancelled || !window.google?.accounts?.id || !buttonContainerRef.current) return;

        const { rawNonce, hashedNonce } = await generateGoogleNonce();
        if (cancelled || !buttonContainerRef.current) return;
        rawNonceRef.current = rawNonce;

        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: (resp) => void handleCredentialCallback(resp),
          nonce: hashedNonce,
          ux_mode: "popup",
          context: mode === "signup" ? "signup" : "signin",
          itp_support: true,
        });

        const container = buttonContainerRef.current;
        container.innerHTML = "";
        const measuredWidth = Math.round(container.getBoundingClientRect().width || 300);
        const buttonWidth = Math.min(Math.max(measuredWidth, 240), 400);

        window.google.accounts.id.renderButton(container, {
          type: "standard",
          theme: resolvedTheme === "dark" ? "filled_black" : "outline",
          size: "large",
          text: mode === "signup" ? "signup_with" : "continue_with",
          shape: "rectangular",
          width: buttonWidth,
          logo_alignment: "center",
        });

        setGisReady(true);
      } catch (err) {
        console.warn("Google Identity Services unavailable, falling back to OAuth redirect:", err);
        if (!cancelled) {
          setGisFailed(true);
        }
      }
    };

    void initGis();
    return () => {
      cancelled = true;
    };
  }, [googleClientId, gisFailed, mode, resolvedTheme, handleCredentialCallback]);

  const useGis = Boolean(googleClientId) && !gisFailed;
  const blockedByTerms = requireTermsAccepted && !termsAccepted;
  const label = mode === "signup" ? "Sign Up with Google" : "Continue with Google";

  if (useGis) {
    return (
      <div className={`${className} relative w-full`}>
        {isAuthenticating && (
          <div className="flex h-10 w-full items-center justify-center gap-2 border border-slate-300 bg-slate-50 text-[12px] font-bold tracking-[1px] text-slate-700 dark:border-[#2a3a53] dark:bg-[#111b30] dark:text-[#dce7ff]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Completing Google sign-in...
          </div>
        )}

        <div
          ref={buttonContainerRef}
          className={`flex w-full justify-center min-h-[40px] ${
            isAuthenticating ? "hidden" : ""
          } ${disabled ? "pointer-events-none opacity-60" : ""}`}
        />

        {!gisReady && !isAuthenticating && (
          <div className="flex h-10 w-full items-center justify-center gap-2 border border-slate-300 bg-slate-50 text-[12px] font-bold tracking-[1px] text-slate-500 dark:border-[#2a3a53] dark:bg-[#111b30] dark:text-[#8d9bb1]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading Google Sign-In...
          </div>
        )}

        {/* Intercept clicks when terms checkbox is unchecked so GIS popup does not open prematurely */}
        {blockedByTerms && !isAuthenticating && (
          <button
            type="button"
            aria-label={label}
            onClick={() =>
              toast({
                title: "Agreement Required",
                description: termsErrorMessage,
                variant: "destructive",
              })
            }
            className="absolute inset-0 z-10 cursor-pointer bg-transparent"
          />
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void handleFallbackOAuth()}
      disabled={disabled || isAuthenticating}
      className={`${className} flex h-9 w-full items-center justify-center gap-2 border border-slate-300 bg-slate-50 text-[12px] font-bold tracking-[1px] text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#2a3a53] dark:bg-[#111b30] dark:text-[#dce7ff] dark:hover:bg-[#1a2a42]`}
    >
      {isAuthenticating ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" />
          Redirecting...
        </>
      ) : (
        <>
          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M21.35 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.24a4.48 4.48 0 0 1-1.94 2.94v2.43h3.14c1.84-1.69 2.91-4.18 2.91-7.2Z"
            />
            <path
              fill="#34A853"
              d="M12 21.5c2.63 0 4.84-.87 6.45-2.35l-3.14-2.43c-.87.58-1.98.93-3.31.93-2.55 0-4.71-1.72-5.49-4.04H3.27v2.51A9.74 9.74 0 0 0 12 21.5Z"
            />
            <path
              fill="#FBBC05"
              d="M6.51 13.61a5.86 5.86 0 0 1 0-3.72V7.38H3.27a9.73 9.73 0 0 0 0 8.74l3.24-2.51Z"
            />
            <path
              fill="#EA4335"
              d="M12 5.85c1.43 0 2.71.49 3.72 1.46l2.79-2.79C16.84 2.93 14.63 2 12 2a9.74 9.74 0 0 0-8.73 5.38l3.24 2.51C7.29 7.57 9.45 5.85 12 5.85Z"
            />
          </svg>
          {label}
        </>
      )}
    </button>
  );
}
