// Warns (never fails) when the committed WASM build in public/pixelsound/
// does not match the pixelsound submodule's checkout. Runs before `npm run dev`.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

if (process.env.VERCEL || process.env.CI) process.exit(0);

const versionFile = "public/pixelsound/VERSION";
if (!existsSync("pixelsound/scripts/build.sh")) {
  console.warn(
    "⚠ pixelsound submodule is not checked out (git submodule update --init). The committed build will still be served.",
  );
  process.exit(0);
}

let expected;
try {
  expected = execFileSync(
    "git",
    ["-C", "pixelsound", "describe", "--always", "--dirty"],
    { encoding: "utf8" },
  ).trim();
} catch {
  process.exit(0);
}
const built = existsSync(versionFile)
  ? readFileSync(versionFile, "utf8").trim()
  : "(none)";

if (built !== expected) {
  console.warn(
    `⚠ public/pixelsound is built from ${built}, but the submodule is at ${expected}. Run: npm run build:pixelsound`,
  );
}
