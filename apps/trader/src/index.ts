import { Command } from "commander";
import { loadConfig } from "./config.js";
import { runTrader } from "./runtime.js";

const program = new Command();

program
  .option("--mode <mode>", "dryrun or live")
  .option("--markets <list>", "comma-separated market IDs")
  .option("--tokens <list>", "comma-separated token IDs")
  .option("--mock-feed", "enable local mock feed")
  .option("--list-markets", "list cached markets and token IDs and exit");

program.parse(process.argv);

const opts = program.opts<{
  mode?: "dryrun" | "live";
  markets?: string;
  tokens?: string;
  mockFeed?: boolean;
  listMarkets?: boolean;
}>();

const config = loadConfig(opts);
await runTrader(config);
