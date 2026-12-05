import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Layer boundaries for the clean-architecture refactor (docs/class-diagram.md). Each block is
// `warn` for now; a phase flips its block to `error` once the code it covers complies.
// Note: in flat config a later block's no-restricted-imports *replaces* an earlier one for files
// both match, so the globs below must not overlap.
const ROUTES = "body|dashboard|exercises|history|insights|log|profile|routines|settings";
const FRAMEWORK_IMPORTS = [
  { group: ["@prisma/*"], message: "Domain code must not depend on Prisma; map rows in an adapter." },
  { group: ["next", "next/*", "next-auth", "next-auth/*", "next-intl", "next-intl/*"], message: "Domain code must not depend on the framework." },
  { group: ["react", "react-dom"], message: "Domain code must not depend on React." },
  { group: ["@/lib/db", "@/lib/session", "@/lib/actions/*"], message: "Domain code must not reach infrastructure or controllers." },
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
    // UI: routes and components never touch the database client, and routes don't import each
    // other (shared pieces go to components/).
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "warn",
        {
          patterns: [
            { group: ["@prisma/*"], message: "UI must not depend on Prisma." },
            { group: ["@/lib/db"], message: "UI gets data through lib/composition (until then, this warning tracks what is left)." },
            { regex: `^(\\.\\./)+(${ROUTES})/`, message: "Don't import from another route; move shared code to components/." },
            { regex: `^@/app/\\(app\\)/(${ROUTES})/`, message: "Don't import from another route; move shared code to components/." },
          ],
        },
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
