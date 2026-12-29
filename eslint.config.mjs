import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import prettier from "eslint-config-prettier";

export default defineConfig([
  ...nextVitals,
  // Turns off ESLint rules that conflict with Prettier formatting; keep last
  prettier,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vendored, git-ignored build of Fabric.js
    "utils/fabric/fabric.js",
    // pixelsound submodule (Go) and its committed WASM build
    "pixelsound/**",
    "public/pixelsound/**",
  ]),
]);
