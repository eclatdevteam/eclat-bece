import { useState, useId, useMemo } from "react";
import { FileSpreadsheet } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SchoolClassItem } from "@/hooks/useSchoolData";
import { toast } from "sonner";
import {
  ParsedStudentRow,
  ImportResult,
  normalizeCohort,
  cleanUsername,
  autoGenerateUsername,
  parseRawRosterRows,
} from "./bulkRosterParser";
import {
  parseRosterFile,
  parseRosterCsvText,
  validateRosterRows,
  downloadExcelRosterTemplate,
  downloadCsvRosterTemplate,
  exportExcelStudentCredentials,
  exportCsvStudentCredentials,
} from "./bulk-import/parseRosterFile";
import { useBulkStudentImport } from "./bulk-import/useBulkStudentImport";
import {
  BulkImportUploadStep,
  BulkImportPreviewStep,
  BulkImportProgressStep,
  BulkImportCompleteStep,
} from "./bulk-import/BulkImportSteps";

export type { ParsedStudentRow, ImportResult };
export {
  normalizeCohort,
  cleanUsername,
  autoGenerateUsername,
  parseRawRosterRows,
  parseRosterFile,
  validateRosterRows,
};

export interface SchoolBulkStudentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classes: SchoolClassItem[];
  onSuccess?: () => void;
}

export function SchoolBulkStudentDialog({
  open,
  onOpenChange,
  classes,
  onSuccess,
}: SchoolBulkStudentDialogProps) {
  const [step, setStep] = useState<"upload" | "preview" | "progress" | "complete">("upload");
  const [pastedText, setPastedText] = useState("");
  const [inputMode, setInputMode] = useState<"file" | "paste">("file");
  const [defaultCohort, setDefaultCohort] = useState<"year_9" | "year_6">("year_9");
  const [defaultClassId, setDefaultClassId] = useState<string>("none");

  const [parsedRows, setParsedRows] = useState<ParsedStudentRow[]>([]);
  const [filterMode, setFilterMode] = useState<"all" | "ready" | "errors">("all");
  const fileInputId = useId();

  const {
    isProcessing,
    progressCount,
    totalToProcess,
    currentImportName,
    results,
    executeImport,
    resetImport,
  } = useBulkStudentImport(onSuccess);

  const resetAll = () => {
    setStep("upload");
    setPastedText("");
    setParsedRows([]);
    resetImport();
  };

  const handleClose = () => {
    if (isProcessing) {
      if (
        !window.confirm(
          "Import is still in progress. Closing may interrupt account creation. Proceed?"
        )
      ) {
        return;
      }
    }
    resetAll();
    onOpenChange(false);
  };

  const handleDownloadExcelTemplate = async () => {
    try {
      await downloadExcelRosterTemplate(classes);
      toast.success("Excel (.xlsx) template downloaded successfully");
    } catch (err: unknown) {
      console.error("Excel template download error:", err);
      toast.error(err instanceof Error ? err.message : "Failed to generate Excel template");
    }
  };

  const handleDownloadCsvTemplate = () => {
    downloadCsvRosterTemplate(classes);
    toast.success("CSV (.csv) template downloaded successfully");
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    try {
      const { rows, source } = await parseRosterFile(
        selected,
        classes,
        defaultCohort,
        defaultClassId
      );
      setParsedRows(rows);
      setStep("preview");
      toast.info(
        `Parsed ${rows.length} rows from ${source === "excel" ? "Excel" : "CSV"}. Please review before proceeding.`
      );
    } catch (err: unknown) {
      console.error("Roster file parse error:", err);
      toast.error(err instanceof Error ? err.message : "Failed to parse roster file");
    }
  };

  const handlePasteSubmit = async () => {
    if (!pastedText.trim()) {
      toast.error("Please paste CSV formatted rows.");
      return;
    }
    try {
      const rows = await parseRosterCsvText(pastedText, classes, defaultCohort, defaultClassId);
      setParsedRows(rows);
      setStep("preview");
      toast.info(`Parsed ${rows.length} rows from CSV. Please review before proceeding.`);
    } catch (err: unknown) {
      console.error("CSV paste parse error:", err);
      toast.error(err instanceof Error ? err.message : "Failed to parse CSV data");
    }
  };

  const toggleRowSelect = (rowId: string) => {
    setParsedRows((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, selected: !r.selected } : r))
    );
  };

  const selectAll = () => {
    setParsedRows((prev) => prev.map((r) => ({ ...r, selected: r.status === "ready" })));
  };

  const deselectAll = () => {
    setParsedRows((prev) => prev.map((r) => ({ ...r, selected: false })));
  };

  const filteredPreviewRows = useMemo(() => {
    if (filterMode === "ready") return parsedRows.filter((r) => r.status === "ready");
    if (filterMode === "errors") return parsedRows.filter((r) => r.status === "error");
    return parsedRows;
  }, [parsedRows, filterMode]);

  const readyCount = parsedRows.filter((r) => r.status === "ready").length;
  const errorCount = parsedRows.filter((r) => r.status === "error").length;
  const selectedCount = parsedRows.filter((r) => r.selected).length;

  const handleExecuteImport = () => {
    const targets = parsedRows.filter((r) => r.selected && r.status === "ready");
    void executeImport(targets, setStep);
  };

  const handleExportExcelCredentials = async () => {
    if (results.length === 0) return;
    try {
      await exportExcelStudentCredentials(results);
      toast.success("Excel (.xlsx) credentials exported!");
    } catch (err: unknown) {
      console.error("Excel credentials export error:", err);
      toast.error(err instanceof Error ? err.message : "Failed to export Excel credentials");
    }
  };

  const handleExportCsvCredentials = () => {
    if (results.length === 0) return;
    exportCsvStudentCredentials(results);
    toast.success("CSV (.csv) credentials exported!");
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="border-border bg-card text-foreground w-[95vw] sm:max-w-3xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="border-b border-[#1f2b42] px-6 py-4 bg-[#0a1220]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/10 text-[#3bc2f3] border border-sky-500/20">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-lg font-bold text-white">
                  Bulk Student Roster Ingestion (Excel &amp; CSV)
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Import hundreds of student accounts from Excel (.xlsx, .xls) or CSV files into your school roster.
                </DialogDescription>
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === "upload" && (
            <BulkImportUploadStep
              classes={classes}
              defaultCohort={defaultCohort}
              onDefaultCohortChange={setDefaultCohort}
              defaultClassId={defaultClassId}
              onDefaultClassIdChange={setDefaultClassId}
              inputMode={inputMode}
              onInputModeChange={setInputMode}
              pastedText={pastedText}
              onPastedTextChange={setPastedText}
              fileInputId={fileInputId}
              onFileChange={(e) => void handleFileChange(e)}
              onPasteSubmit={() => void handlePasteSubmit()}
              onDownloadExcelTemplate={() => void handleDownloadExcelTemplate()}
              onDownloadCsvTemplate={handleDownloadCsvTemplate}
            />
          )}

          {step === "preview" && (
            <BulkImportPreviewStep
              parsedRows={parsedRows}
              filteredRows={filteredPreviewRows}
              filterMode={filterMode}
              onFilterModeChange={setFilterMode}
              readyCount={readyCount}
              errorCount={errorCount}
              selectedCount={selectedCount}
              onSelectAll={selectAll}
              onDeselectAll={deselectAll}
              onToggleRow={toggleRowSelect}
            />
          )}

          {step === "progress" && (
            <BulkImportProgressStep
              currentImportName={currentImportName}
              progressCount={progressCount}
              totalToProcess={totalToProcess}
            />
          )}

          {step === "complete" && (
            <BulkImportCompleteStep
              results={results}
              onExportExcel={() => void handleExportExcelCredentials()}
              onExportCsv={handleExportCsvCredentials}
            />
          )}
        </div>

        <DialogFooter className="border-t border-[#1f2b42] px-6 py-3.5 bg-[#0a1220] flex items-center justify-between">
          {step === "upload" && (
            <>
              <Button
                variant="outline"
                onClick={handleClose}
                className="border-[#34415b] text-muted-foreground hover:text-white"
              >
                Cancel
              </Button>
              <div />
            </>
          )}

          {step === "preview" && (
            <>
              <Button
                variant="outline"
                onClick={() => setStep("upload")}
                className="border-[#34415b] text-muted-foreground hover:text-white"
              >
                Back to Upload
              </Button>
              <Button
                onClick={handleExecuteImport}
                disabled={selectedCount === 0 || isProcessing}
                className="bg-[#3bc2f3] text-[#041c2d] hover:bg-[#6cd8ff] font-bold"
              >
                Import {selectedCount} Selected {selectedCount === 1 ? "Student" : "Students"}
              </Button>
            </>
          )}

          {step === "progress" && (
            <div className="w-full text-center text-xs text-muted-foreground italic">
              Please do not close this window while accounts are being created...
            </div>
          )}

          {step === "complete" && (
            <div className="w-full flex justify-end">
              <Button
                onClick={handleClose}
                className="bg-[#2184a7] text-white hover:bg-[#2c9bc2] font-semibold"
              >
                Done
              </Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default SchoolBulkStudentDialog;
