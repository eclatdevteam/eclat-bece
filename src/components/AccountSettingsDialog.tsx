import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Building2, UserPlus } from "lucide-react";

const getToastDescription = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

interface AccountSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const AccountSettingsDialog = ({ open, onOpenChange }: AccountSettingsDialogProps) => {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [parentCode, setParentCode] = useState("");
  const [currentParentId, setCurrentParentId] = useState<string | null>(null);
  const [currentSchoolId, setCurrentSchoolId] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      loadConnectionData();
    }
  }, [open]);

  const loadConnectionData = async () => {
    setIsLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // Get student data
      const { data: studentData, error: studentError } = await supabase
        .from("students")
        .select("parent_id, school_id")
        .eq("user_id", user.id)
        .single();

      if (studentError) throw studentError;

      setCurrentParentId(studentData.parent_id);
      setCurrentSchoolId(studentData.school_id);

      // If school is connected, get school name via the SECURITY DEFINER RPC
      // (schools is no longer directly readable by non-admin roles).
      if (studentData.school_id) {
        const { data: schoolRows, error: schoolErr } = await supabase.rpc(
          "get_school_names",
          { p_school_id: studentData.school_id }
        );
        if (!schoolErr) {
          const schoolName = (schoolRows as Array<{ school_name: string | null }> | null)?.[0]?.school_name;
          if (schoolName) setSchoolName(schoolName);
        }
      }
    } catch (error: unknown) {
      console.error("Error loading connection data:", error);
      toast({
        title: "Error",
        description: getToastDescription(error, "Failed to load connection information"),
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleConnectParent = async () => {
    if (!parentCode.trim()) {
      toast({
        title: "Error",
        description: "Please enter a parent code",
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // Resolve the parent through a scoped SECURITY DEFINER RPC —
      // profiles are no longer readable across accounts.
      const { data: parentMatch, error: parentError } = await supabase
        .rpc("lookup_parent_by_code", { p_code: parentCode.trim() })
        .maybeSingle();

      if (parentError) throw parentError;

      if (!parentMatch) {
        toast({
          title: "Error",
          description: "Invalid parent code. Please check and try again.",
          variant: "destructive",
        });
        return;
      }

      const parentData = parentMatch;

      // Update student with parent_id. The self-update guard only permits this
      // while no parent is linked yet (NULL -> parent).
      const { error: updateError } = await supabase
        .from("students")
        .update({ parent_id: parentData.parent_id })
        .eq("user_id", user.id);

      if (updateError) throw updateError;

      setCurrentParentId(parentData.parent_id);
      setParentCode("");
      
      toast({
        title: "Success",
        description: "Successfully connected to parent account!",
      });
    } catch (error: unknown) {
      console.error("Error connecting to parent:", error);
      toast({
        title: "Error",
        description: getToastDescription(error, "Failed to connect to parent account"),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[500px]">
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Account Connections</DialogTitle>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Parent Connection */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-muted-foreground" />
              <h3 className="font-semibold">Parent Account</h3>
            </div>
            
            {currentParentId ? (
              <div className="p-3 rounded-lg bg-muted">
                <p className="text-sm text-muted-foreground">
                  ✓ Connected to parent account
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="parentCode">Parent Code</Label>
                <div className="flex gap-2">
                  <Input
                    id="parentCode"
                    placeholder="Enter parent code"
                    value={parentCode}
                    onChange={(e) => setParentCode(e.target.value.toUpperCase())}
                    maxLength={8}
                  />
                  <Button 
                    onClick={handleConnectParent}
                    disabled={isSubmitting || !parentCode.trim()}
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      "Connect"
                    )}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Ask your parent for their unique code
                </p>
              </div>
            )}
          </div>

          {/* School Connection — status only. Students cannot self-connect to
              a school (the self-update guard blocks school_id changes); the
              school links the student with the student's Link Code. */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-muted-foreground" />
              <h3 className="font-semibold">School Account</h3>
            </div>

            <div className="p-3 rounded-lg bg-muted">
              {currentSchoolId ? (
                <p className="text-sm text-muted-foreground">
                  ✓ Connected to {schoolName || "school"}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Not linked to a school yet. Share your Link Code with your school — they can add
                  you from their Students page.
                </p>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
