// PreToolUse guard for Bash and PowerShell: keeps Claude's commands off the owner's real data
// folder (~/.ygo). CLAUDE.md: "Never point a run at the real ~/.ygo: use YGO_HOME."
//
// - Launching the application or ygo-cli (tauri dev, cargo run -p ygo / ygo-cli, the built
//   ygo.exe) is denied unless the command sets YGO_HOME or the session already has it.
// - Naming the real folder (~/.ygo, $HOME/.ygo, %USERPROFILE%\.ygo…) asks the owner first:
//   copying the database to inspect a copy is legitimate, but only with their consent.
import { readFileSync } from "node:fs";

let command = "";
try {
  command = JSON.parse(readFileSync(0, "utf8"))?.tool_input?.command ?? "";
} catch {
  process.exit(0); // not a payload we understand: let the normal permission flow decide
}

const setsHome = /YGO_HOME/.test(command) || Boolean(process.env.YGO_HOME?.trim());

// A built binary run as a command (`./target/release/ygo.exe`, `& "…\target\release\ygo.exe"`,
// `Start-Process …ygo.exe`), not merely named (`Test-Path target/release/ygo.exe`).
const binary = String.raw`["']?(\S*[/\\])?target[/\\](release|debug)[/\\]ygo(-cli)?(\.exe)?["']?(?=\s|$)`;
const launches = [
  /\btauri\s+dev\b/,
  /\bcargo\s+run\b[^|;&]*-p\s+ygo(-cli)?(?![\w-])/,
  new RegExp(String.raw`(^|[;|(]|&&|\n)\s*(&\s*)?` + binary),
  new RegExp(String.raw`\bStart-Process\s+(-FilePath\s+)?` + binary, "i"),
];

const realFolder = /(^|[\s"'=(~/\\:}%])(~|\$HOME|\$env:USERPROFILE|%USERPROFILE%|\$\{HOME\}|C:[/\\]Users[/\\][^/\\\s"']+)[/\\]\.ygo(?=$|[/\\\s"';)])/i;

const answer = (decision, reason) => {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: decision,
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
};

if (!setsHome && launches.some((re) => re.test(command))) {
  answer(
    "deny",
    "This launches ygo without YGO_HOME, so it would open the owner's real ~/.ygo. " +
      "Set YGO_HOME to a throwaway folder in the same command (see the ygo-run skill).",
  );
}

if (realFolder.test(command)) {
  answer(
    "ask",
    "This command names the owner's real data folder ~/.ygo. Only read it, or copy it with their consent.",
  );
}
