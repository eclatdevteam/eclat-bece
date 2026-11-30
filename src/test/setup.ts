// Vitest setup file.
// Loaded for every test file (both node and jsdom environments).
// Explicit vitest imports because the config runs with globals: false.
import { afterEach } from "vitest";

if (typeof document !== "undefined") {
  // jsdom test file: extend expect with DOM matchers and — critically —
  // register RTL cleanup. With globals: false, @testing-library/react cannot
  // auto-register its afterEach, so each render() would leak into the next
  // test's DOM.
  const { cleanup } = await import("@testing-library/react");
  await import("@testing-library/jest-dom/vitest");
  afterEach(cleanup);
}
