import { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { Session } from "@supabase/supabase-js";
import {
  completeGoogleAuthSession,
  extractOAuthErrorFromLocation,
} from "@/services/googleAuth";

export default function AuthCallback() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [, setIsProcessing] = useState(true);
  const hasExecutedRef = useRef(false);

  useEffect(() => {
    if (hasExecutedRef.current) return;
    hasExecutedRef.current = true;

    const handleCallback = async () => {
      try {
        // 1. Check for OAuth errors in BOTH query string (PKCE) and hash (implicit)
        const oauthErr = extractOAuthErrorFromLocation(
          window.location.search,
          window.location.hash
        );
        if (oauthErr) {
          console.warn("OAuth error from provider:", oauthErr.error, oauthErr.description);
          toast({
            title: "Sign-In Cancelled",
            description: oauthErr.description || "Google sign-in was not completed.",
            variant: "destructive",
          });
          navigate("/auth/login/role-selection");
          return;
        }

        // 2. Resolve Role from URL parameter first, fallback to localStorage
        const urlParams = new URLSearchParams(window.location.search);
        const urlRole = urlParams.get("role");
        const storedRole = localStorage.getItem("pendingRole");
        const storedSchoolName = localStorage.getItem("pendingSchoolName");

        // Immediately clean up storage so stale values never leak for future logins
        localStorage.removeItem("pendingRole");
        localStorage.removeItem("pendingSchoolName");

        const targetRole = urlRole || storedRole;

        // 3. Resolve Session (handling PKCE async code exchange gracefully)
        const getOrAwaitSession = async (): Promise<Session | null> => {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.user) return session;

          return new Promise((resolve) => {
            const timeout = setTimeout(() => {
              subscription.unsubscribe();
              resolve(null);
            }, 10000);

            const {
              data: { subscription },
            } = supabase.auth.onAuthStateChange((event, newSession) => {
              if (
                newSession?.user &&
                (event === "SIGNED_IN" ||
                  event === "TOKEN_REFRESHED" ||
                  event === "INITIAL_SESSION")
              ) {
                clearTimeout(timeout);
                subscription.unsubscribe();
                resolve(newSession);
              }
            });
          });
        };

        const session = await getOrAwaitSession();

        if (!session?.user) {
          console.error("Session could not be established after OAuth redirect");
          toast({
            title: "Authentication Failed",
            description: "Unable to complete Google sign-in. Please try again.",
            variant: "destructive",
          });
          navigate("/auth/login/role-selection");
          return;
        }

        // 4. Run shared post-auth state machine (role check, email_verified sync, provisioning, routing)
        const result = await completeGoogleAuthSession({
          session,
          targetRole,
          schoolName: storedSchoolName,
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
      } catch (error) {
        console.error("Callback error:", error);
        toast({
          title: "Error",
          description: "An unexpected error occurred during sign-in.",
          variant: "destructive",
        });
        navigate("/auth/login/role-selection");
      } finally {
        setIsProcessing(false);
      }
    };

    void handleCallback();
  }, [navigate, toast]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-light/20 via-background to-accent-light/20 flex items-center justify-center">
      <div className="text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-4" />
        <p className="text-muted-foreground font-medium">Completing sign-in...</p>
      </div>
    </div>
  );
}
