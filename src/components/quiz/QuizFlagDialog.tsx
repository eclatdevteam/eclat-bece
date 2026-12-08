import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Flag, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { QuizQuestion } from "./types";

export function useQuestionFlagging(user: User | null, topic: string | null) {
  const [flagDialogOpen, setFlagDialogOpen] = useState(false);
  const [questionToFlag, setQuestionToFlag] = useState<QuizQuestion | null>(null);
  const [flagReason, setFlagReason] = useState("");
  const [flagDetails, setFlagDetails] = useState("");
  const [flaggedQuestionIds, setFlaggedQuestionIds] = useState<string[]>([]);
  const [submittingFlag, setSubmittingFlag] = useState(false);

  const openFlagDialog = (targetQ: QuizQuestion | null) => {
    setQuestionToFlag(targetQ);
    setFlagReason("");
    setFlagDetails("");
    setFlagDialogOpen(true);
  };

  const submitFlag = async (fallbackQuestion?: QuizQuestion) => {
    const targetQ = questionToFlag || fallbackQuestion;
    if (!user || !targetQ) return;
    if (!flagReason) {
      toast.error("Please select a reason for flagging.");
      return;
    }

    setSubmittingFlag(true);
    try {
      const { data: studentData } = await supabase
        .from("students")
        .select("id, class_year")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!studentData?.id) {
        toast.error("Student profile not found.");
        return;
      }

      const { error } = await supabase.from("flagged_questions").insert({
        student_id: studentData.id,
        class_year: studentData.class_year,
        question_id: targetQ.id,
        subject: targetQ.subject,
        topic: topic || "Mixed Topics",
        question_text: targetQ.question,
        reason: flagReason,
        details: flagDetails.trim() || null,
      });

      if (error) throw error;

      toast.success("Thank you! Question has been flagged for admin review. 🎉");
      setFlaggedQuestionIds((prev) => [...prev, targetQ.id]);
      setFlagDialogOpen(false);
      setFlagReason("");
      setFlagDetails("");
      setQuestionToFlag(null);
    } catch (err: unknown) {
      console.error("Error flagging question:", err);
      toast.error(err instanceof Error ? err.message : "Failed to submit flag report.");
    } finally {
      setSubmittingFlag(false);
    }
  };

  return {
    flagDialogOpen,
    setFlagDialogOpen,
    flagReason,
    setFlagReason,
    flagDetails,
    setFlagDetails,
    flaggedQuestionIds,
    submittingFlag,
    openFlagDialog,
    submitFlag,
  };
}

interface QuizFlagDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  details: string;
  onDetailsChange: (details: string) => void;
  submitting: boolean;
  onSubmit: () => void;
}

export function QuizFlagDialog({
  open,
  onOpenChange,
  reason,
  onReasonChange,
  details,
  onDetailsChange,
  submitting,
  onSubmit,
}: QuizFlagDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Flag className="h-5 w-5 text-destructive" />
            Flag this Question
          </DialogTitle>
          <DialogDescription>
            Let us know what is wrong with this question. Our administrators will review it.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="flag-reason">Reason</Label>
            <Select value={reason} onValueChange={onReasonChange}>
              <SelectTrigger id="flag-reason">
                <SelectValue placeholder="Select a reason" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="incorrect_answer">Incorrect Correct Option</SelectItem>
                <SelectItem value="typo">Spelling or Formatting Issue</SelectItem>
                <SelectItem value="missing_image">Image Failed to Load / Wrong Image</SelectItem>
                <SelectItem value="incomplete">Question or Options Truncated</SelectItem>
                <SelectItem value="other">Other Issue</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="flag-details">Additional Details (Optional)</Label>
            <Textarea
              id="flag-details"
              placeholder="Explain the issue in detail..."
              value={details}
              onChange={(e) => onDetailsChange(e.target.value)}
              maxLength={500}
              className="min-h-[100px]"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={onSubmit} disabled={submitting || !reason}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Submit Report
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
