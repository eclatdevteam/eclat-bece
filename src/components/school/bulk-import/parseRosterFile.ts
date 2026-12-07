import Papa from "papaparse";
import { SchoolClassItem } from "@/hooks/useSchoolData";
import { buildExcelWorkbookBuffer, readExcelRosterRows } from "../bulkRosterExcel";
import {
  ParsedStudentRow,
  ImportResult,
  parseRawRosterRows,
} from "../bulkRosterParser";

export interface RosterParseOutcome {
  rows: ParsedStudentRow[];
  source: "excel" | "csv";
}

export interface RosterValidationSummary {
  rows: ParsedStudentRow[];
  readyCount: number;
  errorCount: number;
  selectedCount: number;
}

export function validateRosterRows(
  rawRows: Record<string, unknown>[],
  classes: SchoolClassItem[],
  defaultCohort: "year_9" | "year_6",
  defaultClassId = "none"
): RosterValidationSummary {
  const rows = parseRawRosterRows(rawRows, classes, defaultCohort, defaultClassId);
  const readyCount = rows.filter((r) => r.status === "ready").length;
  const errorCount = rows.filter((r) => r.status === "error").length;
  const selectedCount = rows.filter((r) => r.selected).length;
  return { rows, readyCount, errorCount, selectedCount };
}

export async function parseRosterExcelBuffer(
  buffer: ArrayBuffer,
  classes: SchoolClassItem[],
  defaultCohort: "year_9" | "year_6",
  defaultClassId = "none"
): Promise<ParsedStudentRow[]> {
  const { hasWorksheet, rows: rawRows } = await readExcelRosterRows(buffer);
  if (!hasWorksheet) {
    throw new Error("The Excel workbook contains no worksheets.");
  }
  if (!rawRows || rawRows.length === 0) {
    throw new Error("The Excel worksheet is empty or formatted incorrectly.");
  }
  const rows = parseRawRosterRows(rawRows, classes, defaultCohort, defaultClassId);
  if (rows.length === 0) {
    throw new Error("No valid student rows found in the Excel file.");
  }
  return rows;
}

export function parseRosterCsvText(
  csvString: string,
  classes: SchoolClassItem[],
  defaultCohort: "year_9" | "year_6",
  defaultClassId = "none"
): Promise<ParsedStudentRow[]> {
  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, string>>(csvString, {
      header: true,
      skipEmptyLines: "greedy",
      complete: (parseResult) => {
        if (!parseResult.data || parseResult.data.length === 0) {
          reject(new Error("The CSV data is empty or formatted incorrectly."));
          return;
        }
        const rows = parseRawRosterRows(parseResult.data, classes, defaultCohort, defaultClassId);
        if (rows.length === 0) {
          reject(new Error("No valid student rows found in the CSV data."));
          return;
        }
        resolve(rows);
      },
      error: (err) => {
        reject(new Error(`CSV parsing error: ${err.message}`));
      },
    });
  });
}

export async function parseRosterFile(
  file: File,
  classes: SchoolClassItem[],
  defaultCohort: "year_9" | "year_6",
  defaultClassId = "none"
): Promise<RosterParseOutcome> {
  const name = file.name.toLowerCase();
  const isLegacyXls = name.endsWith(".xls") && !name.endsWith(".xlsx");
  const isExcel = name.endsWith(".xlsx");

  if (isLegacyXls) {
    throw new Error(
      "Legacy .xls files are not supported. Please save the workbook as .xlsx or .csv and try again."
    );
  }

  if (isExcel) {
    const buffer = await file.arrayBuffer();
    const rows = await parseRosterExcelBuffer(buffer, classes, defaultCohort, defaultClassId);
    return { rows, source: "excel" };
  }

  const text = await file.text();
  const rows = await parseRosterCsvText(text, classes, defaultCohort, defaultClassId);
  return { rows, source: "csv" };
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function downloadExcelRosterTemplate(classes: SchoolClassItem[]) {
  const sampleClassA = classes[0]?.name || "JSS 3A";
  const sampleClassB = classes[1]?.name || "JSS 3B";
  const sampleRows = [
    {
      "Full Name": "Ada Okafor",
      Cohort: "year_9",
      "Class Arm": sampleClassA,
      Username: "ada.okafor",
      "Temporary Password": "Password123!",
    },
    {
      "Full Name": "Kwame Mensah",
      Cohort: "year_9",
      "Class Arm": sampleClassB,
      Username: "kwame.mensah",
      "Temporary Password": "Password123!",
    },
    {
      "Full Name": "Fatima Bello",
      Cohort: "year_6",
      "Class Arm": "",
      Username: "fatima.bello",
      "Temporary Password": "Password123!",
    },
    {
      "Full Name": "Chidi Eze",
      Cohort: "year_9",
      "Class Arm": sampleClassA,
      Username: "",
      "Temporary Password": "",
    },
  ];

  const buffer = await buildExcelWorkbookBuffer(
    "Student Roster Template",
    [
      { header: "Full Name", key: "Full Name", width: 22 },
      { header: "Cohort", key: "Cohort", width: 12 },
      { header: "Class Arm", key: "Class Arm", width: 16 },
      { header: "Username", key: "Username", width: 18 },
      { header: "Temporary Password", key: "Temporary Password", width: 22 },
    ],
    sampleRows
  );

  triggerBlobDownload(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    "eclat_student_roster_template.xlsx"
  );
}

export function downloadCsvRosterTemplate(classes: SchoolClassItem[]) {
  const sampleClassA = classes[0]?.name || "JSS 3A";
  const sampleClassB = classes[1]?.name || "JSS 3B";
  const csvContent = [
    "Full Name,Cohort,Class Arm,Username,Temporary Password",
    `Ada Okafor,year_9,${sampleClassA},ada.okafor,Password123!`,
    `Kwame Mensah,year_9,${sampleClassB},kwame.mensah,Password123!`,
    `Fatima Bello,year_6,,fatima.bello,Password123!`,
    `Chidi Eze,year_9,${sampleClassA},,`,
  ].join("\n");

  triggerBlobDownload(
    new Blob([csvContent], { type: "text/csv;charset=utf-8;" }),
    "eclat_student_roster_template.csv"
  );
}

export async function exportExcelStudentCredentials(results: ImportResult[]) {
  const exportRows = results.map((r) => ({
    "Full Name": r.fullName,
    Cohort: r.cohort === "year_6" ? "Year 6 (Primary 6)" : "Year 9 (JSS 3)",
    "Class Arm": r.classArm || "Unassigned",
    Username: r.username,
    "Temporary Password": r.password,
    "Import Status": r.success ? "Success" : "Failed",
    "Error Note": r.error || "",
  }));

  const buffer = await buildExcelWorkbookBuffer(
    "Student Credentials",
    [
      { header: "Full Name", key: "Full Name", width: 22 },
      { header: "Cohort", key: "Cohort", width: 20 },
      { header: "Class Arm", key: "Class Arm", width: 16 },
      { header: "Username", key: "Username", width: 18 },
      { header: "Temporary Password", key: "Temporary Password", width: 20 },
      { header: "Import Status", key: "Import Status", width: 14 },
      { header: "Error Note", key: "Error Note", width: 32 },
    ],
    exportRows
  );

  triggerBlobDownload(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `eclat_imported_students_credentials_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export function exportCsvStudentCredentials(results: ImportResult[]) {
  const exportRows = [
    ["Full Name", "Cohort", "Class Arm", "Username", "Temporary Password", "Import Status", "Error Note"],
    ...results.map((r) => [
      `"${r.fullName.replace(/"/g, '""')}"`,
      r.cohort === "year_6" ? "Year 6 (Primary 6)" : "Year 9 (JSS 3)",
      `"${(r.classArm || "Unassigned").replace(/"/g, '""')}"`,
      r.username,
      r.password,
      r.success ? "Success" : "Failed",
      `"${(r.error || "").replace(/"/g, '""')}"`,
    ]),
  ];

  const csvString = exportRows.map((e) => e.join(",")).join("\n");
  triggerBlobDownload(
    new Blob([csvString], { type: "text/csv;charset=utf-8;" }),
    `eclat_imported_students_credentials_${new Date().toISOString().slice(0, 10)}.csv`
  );
}
