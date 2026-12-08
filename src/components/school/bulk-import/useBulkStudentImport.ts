import { useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getEdgeFunctionError } from "@/lib/errorUtils";
import { toast } from "sonner";
import type { ParsedStudentRow, ImportResult } from "../bulkRosterParser";

export function useBulkStudentImport(onSuccess?: () => void) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressCount, setProgressCount] = useState(0);
  const [totalToProcess, setTotalToProcess] = useState(0);
  const [currentImportName, setCurrentImportName] = useState("");
  const [results, setResults] = useState<ImportResult[]>([]);

  const resetImport = useCallback(() => {
    setIsProcessing(false);
    setProgressCount(0);
    setTotalToProcess(0);
    setCurrentImportName("");
    setResults([]);
  }, []);

  const executeImport = useCallback(
    async (
      targets: ParsedStudentRow[],
      onStepChange: (step: "progress" | "complete") => void
    ) => {
      if (targets.length === 0) {
        toast.error("No valid students selected for import.");
        return;
      }

      onStepChange("progress");
      setIsProcessing(true);
      setProgressCount(0);
      setTotalToProcess(targets.length);

      const importResults: ImportResult[] = [];

      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token) {
          throw new Error("Your session has expired. Please log in again.");
        }

        for (let i = 0; i < targets.length; i++) {
          const student = targets[i];
          setCurrentImportName(student.fullName);

          try {
            const { data, error } = await supabase.functions.invoke("create-student-account", {
              body: {
                fullName: student.fullName,
                classYear: student.cohort,
                username: student.username,
                password: student.password,
                classId: student.classId || undefined,
              },
              headers: { Authorization: `Bearer ${session.access_token}` },
            });

            if (error) {
              const errMsg = await getEdgeFunctionError(error, "Failed to create account");
              importResults.push({
                rowId: student.rowId,
                fullName: student.fullName,
                username: student.username,
                password: student.password,
                cohort: student.cohort,
                classArm: student.classArmName,
                success: false,
                error: errMsg,
              });
            } else if (data?.error) {
              importResults.push({
                rowId: student.rowId,
                fullName: student.fullName,
                username: student.username,
                password: student.password,
                cohort: student.cohort,
                classArm: student.classArmName,
                success: false,
                error: data.error,
              });
            } else {
              if (data?.student?.id && student.classId) {
                await supabase
                  .from("students")
                  .update({ class_id: student.classId })
                  .eq("id", data.student.id);
              }

              importResults.push({
                rowId: student.rowId,
                fullName: student.fullName,
                username: student.username,
                password: student.password,
                cohort: student.cohort,
                classArm: student.classArmName,
                success: true,
              });
            }
          } catch (err: unknown) {
            importResults.push({
              rowId: student.rowId,
              fullName: student.fullName,
              username: student.username,
              password: student.password,
              cohort: student.cohort,
              classArm: student.classArmName,
              success: false,
              error: err instanceof Error ? err.message : "Network error",
            });
          }

          setProgressCount(i + 1);
        }

        setResults(importResults);
        onStepChange("complete");
        const successTotal = importResults.filter((r) => r.success).length;
        toast.success(`Successfully imported ${successTotal} of ${targets.length} students!`);
        onSuccess?.();
      } catch (err: unknown) {
        console.error("Batch import error:", err);
        toast.error(err instanceof Error ? err.message : "Bulk import failed");
        onStepChange("complete");
      } finally {
        setIsProcessing(false);
      }
    },
    [onSuccess]
  );

  return {
    isProcessing,
    progressCount,
    totalToProcess,
    currentImportName,
    results,
    executeImport,
    resetImport,
  };
}
