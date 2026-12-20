// The size of the question bank is for admins only. No screen of a student, parent, school
// or teacher may print how many questions a subject or a topic holds, and nothing outside
// the admin pages may read the two count views. This reads the source files, as the roster
// test reads its workbooks, so the numbers cannot come back unnoticed.
//
// The admin pages are found in src/App.tsx: what the routes under /admin render, plus every
// file under a folder, or with a name, that says admin.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { describe, it, expect } from "vitest";

const SRC = fileURLToPath(new URL("../", import.meta.url));
const SCREENS = ["pages", "components"].map((dir) => path.join(SRC, dir));

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== "__tests__") walk(full, out);
    } else if (/\.tsx?$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

/** The pages the routes under /admin render, read from App.tsx. */
function adminPages(): Set<string> {
  const app = readFileSync(path.join(SRC, "App.tsx"), "utf8");
  const start = app.indexOf('<Route path="/admin" element={');
  const end = app.indexOf("ADD ALL CUSTOM ROUTES", start);
  const block = app.slice(start, end);
  const files = new Set<string>();
  for (const [, name] of block.matchAll(/<([A-Z][A-Za-z0-9]+)\s*\/?>/g)) {
    const importLine = app.match(new RegExp(`const ${name} = lazy\\(\\(\\) => import\\("([^"]+)"\\)\\)`));
    if (importLine) files.add(path.resolve(SRC, `${importLine[1]}.tsx`));
  }
  return files;
}

const isAdminFile = (file: string, pages: Set<string>) =>
  pages.has(file) || /(^|[/\\])admin[^/\\]*\.(tsx?|[/\\])/i.test(path.relative(SRC, file) + path.sep);

// What must not appear on a screen outside the admin pages. Each entry says why.
const FORBIDDEN: Array<{ pattern: RegExp; because: string }> = [
  { pattern: /questions_count/, because: "a column of the two count views" },
  { pattern: /topic_question_counts/, because: "one of the two count views" },
  { pattern: /\{maxAvailableQuestions\}|\$\{maxAvailableQuestions\}/, because: "the capped count, printed" },
  { pattern: /Max available/i, because: "a line that prints what is available" },
  { pattern: /\}\s*available\)/, because: "\"(x of y available)\", which prints what is available" },
  { pattern: /toLocaleString\(\)\}\s*Questions?/, because: "a number of questions printed from a count" },
  // A field that holds a number of questions, printed as text (an attribute's value is not text).
  { pattern: /(?<![=\w])\{[\w.]*\.questions\}/, because: "a number of questions printed from a field" },
  // A number of questions written into a file; a count that starts at zero is an accumulator.
  { pattern: /\bquestions:\s*[1-9]\d*/i, because: "a number of questions written into the file" },
  { pattern: /bank\.length/, because: "the practice bank downloaded only to be counted" },
];

describe("the number of questions in the bank stays with the admin", () => {
  const pages = adminPages();
  const files = SCREENS.flatMap((dir) => walk(dir)).map((file) => ({ file, text: readFileSync(file, "utf8") }));
  const screens = files.filter(({ file }) => !isAdminFile(file, pages));

  it("reads the screens, and knows the admin pages", () => {
    expect(pages.size).toBeGreaterThanOrEqual(10);
    expect(screens.length).toBeGreaterThan(100);
  });

  it("no screen prints the size of a subject or a topic, or reads a count view", () => {
    const found: string[] = [];
    for (const { file, text } of screens) {
      text.split("\n").forEach((line, i) => {
        for (const { pattern, because } of FORBIDDEN) {
          if (pattern.test(line)) found.push(`${path.relative(SRC, file)}:${i + 1} has ${because}: ${line.trim().slice(0, 90)}`);
        }
        // "Questions Max" is the plan's limit when it names the limit, and a count otherwise.
        if (/Questions Max/.test(line) && !/questionLimit/.test(line)) {
          found.push(`${path.relative(SRC, file)}:${i + 1} prints "Questions Max" without the plan's limit: ${line.trim().slice(0, 90)}`);
        }
      });
      // The count action answers at most the limit it is given, so a call must give one.
      for (const call of text.matchAll(/get-question-count/g)) {
        if (!/limit:/.test(text.slice(call.index, call.index + 300))) {
          found.push(`${path.relative(SRC, file)} asks for a count without naming a limit`);
        }
      }
    }
    expect(found).toEqual([]);
  });
});
