import ExcelJS from "exceljs";

export interface ExcelColumnSpec {
  header: string;
  key: string;
  width: number;
}

export interface ExcelReadResult {
  hasWorksheet: boolean;
  rows: Record<string, string>[];
}

export const excelCellToString = (value: ExcelJS.CellValue): string => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? "").join("");
    }
    if ("text" in value && typeof value.text === "string") {
      return value.text;
    }
    if ("result" in value) {
      return excelCellToString(value.result as ExcelJS.CellValue);
    }
    if ("error" in value) {
      return "";
    }
  }
  return String(value);
};

export const buildExcelWorkbookBuffer = async (
  sheetName: string,
  columns: ExcelColumnSpec[],
  rows: Array<Record<string, string>>
): Promise<ArrayBuffer> => {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet(sheetName);
  worksheet.columns = columns;
  rows.forEach((row) => {
    worksheet.addRow(row);
  });

  const buffer = await workbook.xlsx.writeBuffer();
  if (buffer instanceof ArrayBuffer) {
    return buffer;
  }
  // In Node (Vitest), exceljs returns a Buffer (Uint8Array view over a pooled ArrayBuffer).
  const bytes = new Uint8Array(buffer);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

export const readExcelRosterRows = async (buffer: ArrayBuffer): Promise<ExcelReadResult> => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    return { hasWorksheet: false, rows: [] };
  }

  let headerRowNumber: number | null = null;
  const headersByCol = new Map<number, string>();

  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (headerRowNumber !== null) return;
    const candidateHeaders = new Map<number, string>();
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const header = excelCellToString(cell.value).trim();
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
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber <= (headerRowNumber as number)) return;

    const record: Record<string, string> = {};
    let hasValue = false;

    headersByCol.forEach((header, colNumber) => {
      const text = excelCellToString(row.getCell(colNumber).value);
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
