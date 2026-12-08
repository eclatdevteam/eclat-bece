import {
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  Loader2,
  KeyRound,
  FileText,
  Check,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import type { SchoolClassItem } from "@/hooks/useSchoolData";
import type { ParsedStudentRow, ImportResult } from "../bulkRosterParser";

interface UploadStepProps {
  classes: SchoolClassItem[];
  defaultCohort: "year_9" | "year_6";
  onDefaultCohortChange: (cohort: "year_9" | "year_6") => void;
  defaultClassId: string;
  onDefaultClassIdChange: (classId: string) => void;
  inputMode: "file" | "paste";
  onInputModeChange: (mode: "file" | "paste") => void;
  pastedText: string;
  onPastedTextChange: (text: string) => void;
  fileInputId: string;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onPasteSubmit: () => void;
  onDownloadExcelTemplate: () => void;
  onDownloadCsvTemplate: () => void;
}

export function BulkImportUploadStep({
  classes,
  defaultCohort,
  onDefaultCohortChange,
  defaultClassId,
  onDefaultClassIdChange,
  inputMode,
  onInputModeChange,
  pastedText,
  onPastedTextChange,
  fileInputId,
  onFileChange,
  onPasteSubmit,
  onDownloadExcelTemplate,
  onDownloadCsvTemplate,
}: UploadStepProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-xl border border-sky-500/20 bg-sky-500/5 p-4 text-xs">
        <div className="flex items-start gap-2.5">
          <Download className="h-4 w-4 text-[#3bc2f3] mt-0.5 flex-shrink-0" />
          <div>
            <p className="font-semibold text-white">Need a spreadsheet template?</p>
            <p className="text-muted-foreground text-[11px] mt-0.5">
              Download our pre-configured template with required columns and sample learners.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="sm"
            variant="outline"
            onClick={onDownloadExcelTemplate}
            className="border-sky-500/40 text-[#71c9ed] hover:bg-sky-500/10 text-xs flex-shrink-0"
          >
            <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
            Excel (.xlsx)
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={onDownloadCsvTemplate}
            className="border-sky-500/40 text-[#71c9ed] hover:bg-sky-500/10 text-xs flex-shrink-0"
          >
            <FileText className="mr-1.5 h-3.5 w-3.5" />
            CSV (.csv)
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="default-cohort" className="text-xs text-muted-foreground">
            Default Exam Cohort (if unspecified in spreadsheet)
          </Label>
          <select
            id="default-cohort"
            value={defaultCohort}
            onChange={(e) => onDefaultCohortChange(e.target.value as "year_9" | "year_6")}
            className="h-9 w-full rounded-lg border border-[#34415b] bg-background px-3 text-xs text-white"
          >
            <option value="year_9">Year 9 (JSS 3 / BECE Candidates)</option>
            <option value="year_6">Year 6 (Primary 6 / Common Entrance)</option>
          </select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="default-class" className="text-xs text-muted-foreground">
            Default Class Arm (optional fallback)
          </Label>
          <select
            id="default-class"
            value={defaultClassId}
            onChange={(e) => onDefaultClassIdChange(e.target.value)}
            className="h-9 w-full rounded-lg border border-[#34415b] bg-background px-3 text-xs text-white"
          >
            <option value="none">Auto-match from spreadsheet &quot;Class Arm&quot; column</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name} ({cls.level})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex items-center gap-2 border-b border-[#233148] pb-2 text-xs">
        <button
          type="button"
          onClick={() => onInputModeChange("file")}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
            inputMode === "file"
              ? "bg-[#2184a7] text-white"
              : "text-muted-foreground hover:text-white"
          }`}
        >
          Upload File (Excel / CSV)
        </button>
        <button
          type="button"
          onClick={() => onInputModeChange("paste")}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
            inputMode === "paste"
              ? "bg-[#2184a7] text-white"
              : "text-muted-foreground hover:text-white"
          }`}
        >
          Paste CSV Data
        </button>
      </div>

      {inputMode === "file" ? (
        <div
          onClick={() => document.getElementById(fileInputId)?.click()}
          className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#2f4060] bg-[#081222] p-8 sm:p-10 text-center cursor-pointer hover:border-[#3bc2f3] hover:bg-[#0c1a32] transition-all"
        >
          <input
            id={fileInputId}
            type="file"
            accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={onFileChange}
            className="hidden"
          />
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#162744] text-[#3bc2f3] mb-3">
            <Upload className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-white">
            Click or drag &amp; drop an Excel (.xlsx, .xls) or CSV file here
          </p>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm">
            Supports Microsoft Excel workbooks, Google Sheets downloads, and CSV exports from School Information Systems.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <textarea
            rows={8}
            value={pastedText}
            onChange={(e) => onPastedTextChange(e.target.value)}
            placeholder={`Full Name,Cohort,Class Arm,Username,Temporary Password\nAda Okafor,year_9,JSS 3A,ada.okafor,Pass123\nKwame Mensah,year_9,JSS 3B,kwame.m,Pass123`}
            className="w-full rounded-xl border border-[#34415b] bg-background p-3 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#3bc2f3]"
          />
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={onPasteSubmit}
              className="bg-[#2184a7] text-white hover:bg-[#2c9bc2] text-xs"
            >
              Parse Pasted Data
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

interface PreviewStepProps {
  parsedRows: ParsedStudentRow[];
  filteredRows: ParsedStudentRow[];
  filterMode: "all" | "ready" | "errors";
  onFilterModeChange: (mode: "all" | "ready" | "errors") => void;
  readyCount: number;
  errorCount: number;
  selectedCount: number;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onToggleRow: (rowId: string) => void;
}

export function BulkImportPreviewStep({
  parsedRows,
  filteredRows,
  filterMode,
  onFilterModeChange,
  readyCount,
  errorCount,
  selectedCount,
  onSelectAll,
  onDeselectAll,
  onToggleRow,
}: PreviewStepProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#233148] bg-[#0a1220] p-3.5 text-xs">
        <div className="flex items-center gap-4">
          <div>
            <span className="text-muted-foreground">Total:</span>{" "}
            <span className="font-bold text-white">{parsedRows.length}</span>
          </div>
          <div>
            <span className="text-emerald-400 font-semibold">Ready:</span>{" "}
            <span className="font-bold text-emerald-300">{readyCount}</span>
          </div>
          {errorCount > 0 && (
            <div>
              <span className="text-red-400 font-semibold">Errors:</span>{" "}
              <span className="font-bold text-red-300">{errorCount}</span>
            </div>
          )}
          <div>
            <span className="text-[#3bc2f3] font-semibold">Selected:</span>{" "}
            <span className="font-bold text-white">{selectedCount}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={onSelectAll}
            className="h-7 px-2 text-[11px] text-muted-foreground hover:text-white"
          >
            Select All Ready
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={onDeselectAll}
            className="h-7 px-2 text-[11px] text-muted-foreground hover:text-white"
          >
            Deselect All
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2 text-xs border-b border-[#1f2b42] pb-2">
        {(
          [
            { key: "all", label: `All (${parsedRows.length})` },
            { key: "ready", label: `Ready (${readyCount})` },
            { key: "errors", label: `Issues (${errorCount})` },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => onFilterModeChange(t.key)}
            className={`px-3 py-1 rounded-md font-semibold text-xs transition-colors ${
              filterMode === t.key
                ? "bg-[#2184a7] text-white"
                : "text-muted-foreground hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-[#233148] bg-background overflow-hidden max-h-[360px] overflow-y-auto">
        <div className="grid grid-cols-[40px_1.5fr_1fr_1.2fr_1fr_100px] border-b border-[#1f2b42] bg-card px-3 py-2 text-[11px] font-semibold text-muted-foreground sticky top-0 z-10">
          <span>#</span>
          <span>Student Name</span>
          <span>Cohort</span>
          <span>Username</span>
          <span>Class Arm</span>
          <span className="text-right">Status</span>
        </div>

        {filteredRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            No rows match this filter.
          </div>
        ) : (
          filteredRows.map((r) => (
            <div
              key={r.rowId}
              className={`grid grid-cols-[40px_1.5fr_1fr_1.2fr_1fr_100px] items-center border-b border-[#172236] px-3 py-2.5 text-xs transition-colors ${
                r.status === "error"
                  ? "bg-red-500/5 hover:bg-red-500/10 text-red-200"
                  : "hover:bg-[#111e33] text-slate-200"
              }`}
            >
              <div>
                <input
                  type="checkbox"
                  checked={r.selected}
                  disabled={r.status === "error"}
                  onChange={() => onToggleRow(r.rowId)}
                  className="h-4 w-4 rounded accent-sky-400 cursor-pointer disabled:opacity-40"
                />
              </div>

              <div className="min-w-0 pr-2">
                <p className="font-semibold text-white truncate">{r.fullName || "—"}</p>
                {r.errors.length > 0 && (
                  <p className="text-[10px] text-red-400 mt-0.5 truncate">
                    {r.errors.join(", ")}
                  </p>
                )}
              </div>

              <span className="text-[11px] text-muted-foreground truncate">
                {r.cohort === "year_6" ? "Year 6" : "Year 9"}
              </span>

              <div className="min-w-0 pr-2 font-mono text-[11px] truncate">
                <span className="text-[#7dd3fc]">@{r.username}</span>
                {r.isAutoUsername && (
                  <span className="ml-1 text-[9px] text-muted-foreground font-sans">(auto)</span>
                )}
              </div>

              <span className="text-[11px] text-muted-foreground truncate">
                {r.classArmName || <span className="text-slate-500">Unassigned</span>}
              </span>

              <div className="flex justify-end">
                {r.status === "ready" ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 border border-emerald-500/20">
                    <Check className="h-3 w-3" /> Ready
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] font-semibold text-red-300 border border-red-500/20">
                    <AlertCircle className="h-3 w-3" /> Error
                  </span>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

interface ProgressStepProps {
  currentImportName: string;
  progressCount: number;
  totalToProcess: number;
}

export function BulkImportProgressStep({
  currentImportName,
  progressCount,
  totalToProcess,
}: ProgressStepProps) {
  return (
    <div className="space-y-6 py-8 text-center max-w-md mx-auto">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-sky-500/10 text-[#3bc2f3] mx-auto border border-sky-500/20 animate-pulse">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>

      <div>
        <h3 className="text-lg font-bold text-white">Creating Student Accounts...</h3>
        <p className="text-xs text-muted-foreground mt-1">
          Provisioning logins, setting up gamification vaults, and allocating class arms.
        </p>
      </div>

      <div className="space-y-2">
        <Progress
          value={totalToProcess > 0 ? (progressCount / totalToProcess) * 100 : 0}
          className="h-2.5 bg-[#17243c]"
        />
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Processing: <span className="text-white font-medium">{currentImportName}</span>
          </span>
          <span>
            {progressCount} / {totalToProcess}
          </span>
        </div>
      </div>
    </div>
  );
}

interface CompleteStepProps {
  results: ImportResult[];
  onExportExcel: () => void;
  onExportCsv: () => void;
}

export function BulkImportCompleteStep({
  results,
  onExportExcel,
  onExportCsv,
}: CompleteStepProps) {
  const succeeded = results.filter((r) => r.success).length;
  const failed = results.filter((r) => !r.success);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-400 mx-auto mb-3 border border-emerald-500/20">
          <CheckCircle2 className="h-8 w-8" />
        </div>
        <h3 className="text-lg font-bold text-white">Import Complete!</h3>
        <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
          Student accounts have been created and linked to your institutional roster.
        </p>

        <div className="flex items-center justify-center gap-6 mt-4 pt-4 border-t border-emerald-500/20 text-xs">
          <div>
            <span className="text-muted-foreground">Successfully Created:</span>{" "}
            <span className="font-bold text-emerald-300 text-sm">{succeeded}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Failed / Errors:</span>{" "}
            <span className="font-bold text-red-300 text-sm">{failed.length}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-xs">
        <div className="flex items-start gap-2.5">
          <KeyRound className="h-4 w-4 text-[#3bc2f3] mt-0.5 flex-shrink-0" />
          <div>
            <p className="font-semibold text-white">Distribute Student Logins</p>
            <p className="text-muted-foreground text-[11px] mt-0.5">
              Download a spreadsheet of all usernames and temporary passwords to print or share with parents and students.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            onClick={onExportExcel}
            className="bg-[#2184a7] text-white hover:bg-[#2c9bc2] text-xs font-semibold flex-shrink-0"
          >
            <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
            Download Excel (.xlsx)
          </Button>
          <Button
            variant="outline"
            onClick={onExportCsv}
            className="border-sky-500/40 text-[#71c9ed] hover:bg-sky-500/10 text-xs font-semibold flex-shrink-0"
          >
            <FileText className="mr-1.5 h-3.5 w-3.5" />
            Download CSV (.csv)
          </Button>
        </div>
      </div>

      {failed.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-red-400">Failed Accounts:</p>
          <div className="max-h-40 overflow-y-auto rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-xs space-y-1">
            {failed.map((r, i) => (
              <div key={i} className="flex items-center justify-between text-muted-foreground">
                <span className="font-medium text-white">
                  {r.fullName} (@{r.username})
                </span>
                <span className="text-red-400 text-[11px]">{r.error}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
