import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Layer boundaries for the clean-architecture refactor (docs/refactor-plan.md). A block is `warn`
// until a phase makes the code it covers comply, then `error`.
// Note: in flat config a later block's no-restricted-imports *replaces* an earlier one for files
// both match, so a narrower block must repeat the wider block's patterns (see components/ui).
// Severity is per rule id, which is why the pages' @/lib/db warning uses the typescript-eslint
// variant of the rule.
const ROUTES = "body|dashboard|exercises|history|insights|log|profile|routines|settings";
const FRAMEWORK_IMPORTS = [
  { group: ["@prisma/*"], message: "Domain code must not depend on Prisma; map rows in an adapter." },
  { group: ["next", "next/*", "next-auth", "next-auth/*", "next-intl", "next-intl/*"], message: "Domain code must not depend on the framework." },
  { group: ["react", "react-dom"], message: "Domain code must not depend on React." },
  { group: ["@/lib/db", "@/lib/session", "@/lib/actions/*"], message: "Domain code must not reach infrastructure or controllers." },
];

const UI_PATTERNS = [
  { group: ["@prisma/*"], message: "UI must not depend on Prisma." },
  { group: ["@/lib/*/prisma-adapter"], message: "UI gets dependencies from @/lib/composition, not adapters." },
  { regex: `^(\\.\\./)+(${ROUTES})/`, message: "Don't import from another route; move shared code to components/." },
  { regex: `^@/app/\\(app\\)/(${ROUTES})/`, message: "Don't import from another route; move shared code to components/." },
];

const layerBoundaries = [
  {
    // Domain: pure rules and types.
    files: [
      "lib/**/model.ts",
      "lib/pr.ts",
      "lib/insights/progression.ts",
      "lib/insights/analysis.ts",
      "lib/body/metrics.ts",
      "lib/body/balance.ts",
      "lib/body/manual.ts",
    ],
    rules: { "no-restricted-imports": ["warn", { patterns: FRAMEWORK_IMPORTS }] },
  },
  {
    // Application: use cases and the ports they depend on.
    files: ["lib/**/use-cases.ts", "lib/**/ports.ts"],
    rules: {
      "no-restricted-imports": [
        "warn",
        {
          patterns: [
            { group: ["@prisma/*"], message: "Use cases depend on ports, not Prisma." },
            { group: ["next", "next/*", "next-auth", "next-auth/*", "next-intl", "next-intl/*"], message: "Use cases must not depend on the framework." },
            { group: ["@/lib/db", "@/lib/session", "@/lib/actions/*"], message: "Use cases get infrastructure through deps." },
          ],
        },
      ],
    },
  },
  {
    // Migrated domains (phases 2-7: sessions, routines, exercises, body, the dashboard and
    // insights read side, profiles and backup). Same limits as above, as errors, plus no reaching into other domains'
    // services or adapters — those come in through ports. Their other pure modules (streak,
    // analysis, progression, metrics, balance, manual) are held to it too.
    files: [
      "lib/{sessions,routines,exercises,body,dashboard,insights,profiles,backup}/{model,ports,use-cases}.ts",
      "lib/dashboard/streak.ts",
      "lib/insights/{analysis,progression}.ts",
      "lib/body/{metrics,balance,manual}.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            ...FRAMEWORK_IMPORTS,
            {
              group: ["@/lib/*/service", "@/lib/*/prisma-adapter", "./prisma-adapter", "@/lib/composition"],
              message: "Use cases reach infrastructure and other domains through ports (deps).",
            },
          ],
        },
      ],
    },
  },
  {
    // Presenters: pure formatting (locale in, string out) — same limits as domain code.
    files: ["lib/format/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: FRAMEWORK_IMPORTS }] },
  },
  {
    // UI: routes and components never touch Prisma, and routes don't import each other (shared
    // pieces go to components/). Enforced since phase 1.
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
    // UI gets data through lib/composition, never `prisma`. Nothing violates it since phase 7;
    // it stays a warning until phase 8 turns every block into an error. A separate rule id so this stays a warning while the block above errors.
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "warn",
        { patterns: [{ group: ["@/lib/db"], message: "UI gets data through lib/composition (tracks what is left until phase 8)." }] },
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
