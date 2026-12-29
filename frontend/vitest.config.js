import { defineConfig } from "vitest/config";

// DOM/JSX tests only. Plain-JS tests keep running with node:test.
export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    include: ["tests/dom/**/*.spec.jsx"],
    coverage: {
      provider: "v8",
      reporter: ["lcov", "text-summary"],
      reportsDirectory: "coverage-dom",
      all: true,
      include: ["src/**/*.{js,jsx}"]
    }
  }
});
