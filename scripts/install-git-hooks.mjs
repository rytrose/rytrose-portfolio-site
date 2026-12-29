// Points git at the hooks committed in .githooks/. Runs on `npm install`.
import { execFileSync } from "node:child_process";

if (process.env.VERCEL || process.env.CI) process.exit(0);
try {
  execFileSync("git", ["config", "core.hooksPath", ".githooks"], {
    stdio: "ignore",
  });
} catch {
  // Not a git checkout (e.g. an npm pack); nothing to install.
}
