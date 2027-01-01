import { defineConfig } from "vitest/config";
import path from "path";

// https://vitest.dev/config/
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  test: {
    // Default: fast node environment for the pure-logic service/util tests.
    // Component tests opt into the DOM per file with:
    //   // @vitest-environment jsdom
    environment: "node",
    globals: false,
    setupFiles: ["src/test/setup.ts"],
    include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
    css: false,
  },
});
