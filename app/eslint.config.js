import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "dist-web", "src/bindings.ts", "playwright-report", "test-results", "e2e-app/.wdio"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.strict],
    files: ["**/*.{ts,tsx}"],
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.browser, ...globals.node } },
    plugins: { "react-hooks": reactHooks, "react-refresh": reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      // Components reach the core only through CoreApi (src/api); a direct invoke bypasses the
      // simulated core and with it every test.
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "@tauri-apps/api/core", message: "Use useCore() / src/api instead of invoke." }],
          patterns: [
            { group: ["@/bindings"], importNames: ["commands"], message: "Use useCore() / src/api." },
          ],
        },
      ],
    },
  },
  {
    files: ["src/api/core.ts"],
    rules: { "no-restricted-imports": "off" },
  },
);
