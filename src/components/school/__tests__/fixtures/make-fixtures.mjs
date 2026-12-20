// Makes the two test fixtures of the bulk roster reader (plan 7.1). Made-up data only.
//   roster-made-by-exceljs.xlsx      the template the dialog used to download, followed by
//                                    rows with every kind of cell, written by exceljs 4.4.0
//   roster-for-libreoffice.csv    seven rows for a spreadsheet program to turn into the
//                                  second workbook (how, in the README beside this file)
import fs from "node:fs";
import ExcelJS from "exceljs";

const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });

// ---- A. what downloadExcelRosterTemplate wrote before 7.1, plus rows of every kind of cell ----
{
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Student Roster Template");
  worksheet.columns = [
    { header: "Full Name", key: "Full Name", width: 22 },
    { header: "Cohort", key: "Cohort", width: 12 },
    { header: "Class Arm", key: "Class Arm", width: 16 },
    { header: "Username", key: "Username", width: 18 },
    { header: "Temporary Password", key: "Temporary Password", width: 22 },
  ];
  worksheet.addRow({ "Full Name": "Ada Okafor", Cohort: "year_9", "Class Arm": "JSS 3A", Username: "ada.okafor", "Temporary Password": "Password123!" });
  worksheet.addRow({ "Full Name": "Kwame Mensah", Cohort: "year_9", "Class Arm": "JSS 3B", Username: "kwame.mensah", "Temporary Password": "Password123!" });
  worksheet.addRow({ "Full Name": "Fatima Bello", Cohort: "year_6", "Class Arm": "", Username: "fatima.bello", "Temporary Password": "Password123!" });
  worksheet.addRow({ "Full Name": "Chidi Eze", Cohort: "year_9", "Class Arm": "JSS 3A", Username: "", "Temporary Password": "" });
  // rows 5 to 7: every kind of cell a school can put in a roster
  const r5 = worksheet.addRow([]);
  r5.getCell(1).value = { richText: [{ text: "Rich " }, { text: "Text" }] };
  r5.getCell(2).value = { text: "ada@example.com", hyperlink: "mailto:ada@example.com" };
  r5.getCell(3).value = { formula: "A1&B1", result: "Formula Result" };
  r5.getCell(4).value = { formula: "A1&B1" };                              // no result saved
  r5.getCell(5).value = { formula: "1/0", result: { error: "#DIV/0!" } };   // a formula in error
  const r6 = worksheet.addRow([]);
  r6.getCell(1).value = new Date(Date.UTC(2020, 0, 2));
  r6.getCell(2).value = 9;
  r6.getCell(3).value = true;
  r6.getCell(4).value = "   ";
  r6.getCell(5).value = "0123";
  worksheet.addRow([]);                                                     // an empty row in the middle
  worksheet.addRow({ "Full Name": "Last Row", Cohort: "", "Class Arm": "", Username: "", "Temporary Password": "" });
  const b = await workbook.xlsx.writeBuffer();
  const bytes = new Uint8Array(b);
  fs.writeFileSync(`${out}/roster-made-by-exceljs.xlsx`, bytes);
  console.log("roster-made-by-exceljs.xlsx", bytes.byteLength, "bytes");
}

// ---- B. the same table as a spreadsheet program would save it ----
fs.writeFileSync(`${out}/roster-for-libreoffice.csv`, [
  "Full Name,Cohort,Class Arm,Username,Temporary Password",
  "Ada Okafor,year_9,JSS 3A,ada.okafor,Password123!",
  "Kwame Mensah,year_9,JSS 3B,kwame.mensah,Password123!",
  "Fatima Bello,year_6,,fatima.bello,Password123!",
  "Chidi Eze,year_9,JSS 3A,,",
  "Ngozi Okeke,Primary 6,Primary 6 Gold,ngozi.okeke,Pass123!",
  ",,,,",
  "Emeka Okonkwo,Year 9,JSS 3A,emeka.okonkwo,Pass123!",
].join("\n") + "\n");
