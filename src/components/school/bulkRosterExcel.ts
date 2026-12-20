// Reads and writes the .xlsx files of the bulk roster dialog. What is read is
// validated in bulkRosterParser; the .csv files go through PapaParse.
import readXlsxFile, { InvalidInputError } from "read-excel-file/browser";
import type { CellValue } from "read-excel-file/browser";
import writeXlsxFile from "write-excel-file/browser";

export interface ExcelColumnSpec {
  header: string;
  key: string;
  width: number;
}

export interface ExcelReadResult {
  hasWorksheet: boolean;
  rows: Record<string, string>[];
}

/** One cell as the reader gives it: text, a number, true or false, a date, or nothing. */
export type ExcelCellValue = CellValue | null | undefined;

export const excelCellToString = (value: ExcelCellValue): string => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value);
};

export const buildExcelWorkbookBuffer = async (
  sheetName: string,
  columns: ExcelColumnSpec[],
  rows: Array<Record<string, string>>
): Promise<ArrayBuffer> => {
  // The first row holds the headers. Every row after it holds one record, in
  // the order of the columns.
  const data = [
    columns.map((column) => column.header),
    ...rows.map((row) => columns.map((column) => row[column.key])),
  ];

  return writeXlsxFile(data, {
    sheet: sheetName,
    columns: columns.map((column) => ({ width: column.width })),
  }).toArrayBuffer();
};

export const readExcelRosterRows = async (buffer: ArrayBuffer): Promise<ExcelReadResult> => {
  let sheets;
  try {
    sheets = await readXlsxFile(buffer);
  } catch (err) {
    // The dialog shows this sentence to the school. The reader's own errors
    // are not for them: one names a part of the file that is missing, another
    // is a fault of the reader itself on a workbook with no worksheet.
    throw new Error(
      err instanceof InvalidInputError
        ? "This file is not an Excel (.xlsx) workbook. Save it as .xlsx or .csv, then try again."
        : "The Excel workbook could not be read. Save it as .xlsx or .csv, then try again."
    );
  }

  const sheet = sheets[0]?.data;
  if (!sheet) {
    return { hasWorksheet: false, rows: [] };
  }

  // The first row with anything in it is the header row.
  let headerRowNumber: number | null = null;
  const headersByCol = new Map<number, string>();

  sheet.forEach((row, rowNumber) => {
    if (headerRowNumber !== null) return;
    const candidateHeaders = new Map<number, string>();
    row.forEach((cell, colNumber) => {
      const header = excelCellToString(cell).trim();
      if (header) {
        candidateHeaders.set(colNumber, header);
      }
    });
    if (candidateHeaders.size > 0) {
      headerRowNumber = rowNumber;
      candidateHeaders.forEach((header, col) => headersByCol.set(col, header));
    }
  });

  if (headerRowNumber === null || headersByCol.size === 0) {
    return { hasWorksheet: true, rows: [] };
  }

  const rows: Record<string, string>[] = [];
  sheet.forEach((row, rowNumber) => {
    if (rowNumber <= (headerRowNumber as number)) return;

    const record: Record<string, string> = {};
    let hasValue = false;

    headersByCol.forEach((header, colNumber) => {
      const text = excelCellToString(row[colNumber]);
      record[header] = text;
      if (text.trim() !== "") {
        hasValue = true;
      }
    });

    if (hasValue) {
      rows.push(record);
    }
  });

  return { hasWorksheet: true, rows };
};
