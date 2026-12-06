import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Layer boundaries (docs/architecture.md; history in docs/refactor-plan.md). Every block errors.
// Note: in flat config a later block's no-restricted-imports *replaces* an earlier one for files
// both match, so a narrower block repeats the wider block's patterns (each list below includes
// NO_PRISMA). The test-fixture guard uses the typescript-eslint variant of the rule, a separate
// rule id, so it applies on top of whichever layer block a file falls in.
const ROUTES = "body|dashboard|exercises|history|insights|log|profile|routines|settings";
const NO_PRISMA = {
  group: ["@prisma/*"],
  message: "Prisma lives only in prisma-adapter.ts, lib/db.ts and lib/composition.ts; map rows in an adapter.",
};
const FRAMEWORK_IMPORTS = [
  NO_PRISMA,
  { group: ["next", "next/*", "next-auth", "next-auth/*", "next-intl", "next-intl/*"], message: "Domain code must not depend on the framework." },
  { group: ["react", "react-dom"], message: "Domain code must not depend on React." },
  { group: ["@/lib/db", "@/lib/session", "@/lib/actions/*"], message: "Domain code must not reach infrastructure or controllers." },
];
const VIA_PORTS = {
  group: ["@/lib/*/prisma-adapter", "./prisma-adapter", "@/lib/composition"],
  message: "Use cases reach infrastructure and other domains through ports (deps).",
};

const UI_PATTERNS = [
  { group: ["@prisma/*"], message: "UI must not depend on Prisma." },
  { group: ["@/lib/db"], message: "UI gets data through use cases with deps from @/lib/composition, never prisma." },
  { group: ["@/lib/*/prisma-adapter"], message: "UI gets dependencies from @/lib/composition, not adapters." },
  { regex: `^(\\.\\./)+(${ROUTES})/`, message: "Don't import from another route; move shared code to components/." },
  { regex: `^@/app/\\(app\\)/(${ROUTES})/`, message: "Don't import from another route; move shared code to components/." },
];

// Pure modules: domain models and the rule/format helpers they share.
const PURE_FILES = [
  "lib/*/model.ts",
  "lib/{pr,progress,ordering,date,validation,rest-timer,routes}.ts",
  "lib/sessions/{summary,last-session,logging-view}.ts",
  "lib/routines/{preview,rep-range}.ts",
  "lib/exercises/picker.ts",
  "lib/dashboard/streak.ts",
  "lib/insights/{analysis,progression}.ts",
  "lib/body/{schema,metrics,balance,manual}.ts",
];
const TEST_FILES = ["**/*.test.ts", "lib/**/testing/**", "lib/**/repository.contract.ts", "lib/test-*.ts"];

const layerBoundaries = [
  {
    // Everything in lib/: Prisma stays in the adapters, the client module and the composition root.
    files: ["lib/**/*.ts"],
    ignores: ["lib/**/prisma-adapter.ts", "lib/db.ts", "lib/composition.ts", ...TEST_FILES],
    rules: { "no-restricted-imports": ["error", { patterns: [NO_PRISMA] }] },
  },
  {
    // Domain (pure rules + types) and application (use cases + their ports): no framework, no
    // infrastructure, and other domains only through ports.
    files: [...PURE_FILES, "lib/*/{ports,use-cases}.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: [...FRAMEWORK_IMPORTS, VIA_PORTS] }] },
  },
  {
    // Presenters: pure formatting (locale in, string out) — same limits as domain code.
    files: ["lib/format/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: FRAMEWORK_IMPORTS }] },
  },
  {
    // Controllers: server actions parse input and call use cases with deps from lib/composition.
    files: ["lib/actions/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            NO_PRISMA,
            { group: ["@/lib/db", "@/lib/*/prisma-adapter"], message: "Actions get deps from @/lib/composition." },
          ],
        },
      ],
    },
  },
  {
    // UI: routes and components never touch Prisma or prisma, and routes don't import each other
    // (shared pieces go to components/).
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": ["error", { patterns: UI_PATTERNS }] },
  },
  {
    // Design-system primitives take behavior as props; they never call server actions.
    files: ["components/ui/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            ...UI_PATTERNS,
            { group: ["@/lib/actions/*"], message: "components/ui takes callbacks as props (e.g. ExercisePicker onCreate)." },
          ],
        },
      ],
    },
  },
  {
    // Test fixtures (fakes, db-fixtures with the old *ForUser API) are for tests only.
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.ts"],
    ignores: TEST_FILES,
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        { patterns: [{ regex: "(^|/)testing/", message: "lib/*/testing/* is test-only; app code never imports it." }] },
      ],
    },
  },
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  ...layerBoundaries,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Supabase CLI's generated scratch files, not part of the app source.
    "supabase/.temp/**",
    // Other agents' checkouts of this repo (git worktrees), each linted in its own tree.
    ".claude/worktrees/**",
    ".worktrees/**",
  ]),
]);

export default eslintConfig;
