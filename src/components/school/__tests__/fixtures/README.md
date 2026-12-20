# Workbooks for `bulkStudentIngestion.test.ts`

Made-up students only. The reader of uploaded rosters is tried on files that were
written by something other than the library that writes the template today.

| File | Made by | What it holds |
| --- | --- | --- |
| `roster-made-by-exceljs.xlsx` | `exceljs` 4.4.0, the library the dialog used until 2026-12-19 | The template as the dialog downloaded it (sheet name, columns, four sample rows), then rows with every kind of cell: rich text, a hyperlink, a formula with its result, a formula without one, a formula in error, a date, a number, true, spaces only, an empty row, a row with one value |
| `roster-saved-by-libreoffice.xlsx` | LibreOffice Calc, from seven CSV rows that `make-fixtures.mjs` writes | The header and seven rows as a spreadsheet program saves them |

A school may still have the old template on disk, which is why the first file is kept. The two workbooks are all the test reads; `make-fixtures.mjs` is here only to make them again.

To make them again, outside the repository:

```
mkdir fixtures && cd fixtures && npm init -y && npm i exceljs@4.4.0
cp <this folder>/make-fixtures.mjs . && node make-fixtures.mjs .
soffice --headless --convert-to xlsx --outdir . roster-for-libreoffice.csv
mv roster-for-libreoffice.xlsx roster-saved-by-libreoffice.xlsx
rm roster-for-libreoffice.csv
```
