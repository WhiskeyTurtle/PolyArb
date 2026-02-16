import { spawn } from "node:child_process";

const args = process.argv.slice(2);
const child = spawn(
  "corepack",
  ["pnpm", "--filter", "@polyarb/trader", "run", "trader", ...args],
  {
    stdio: "inherit",
    shell: true,
    env: process.env,
  },
);

child.on("exit", (code) => {
  process.exit(code ?? 1);
});
