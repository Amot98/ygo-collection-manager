// Enforces docs/DESIGN.md: design values live in src/theme only.
//
// Outside src/theme, refuses Tailwind arbitrary values carrying a design value (a colour, a
// length in px/rem/em, a raw number for a size), inline `style={{…}}`, and hex colours anywhere in
// TS/TSX. A deliberate exception is marked on its line with `style-check: allow <reason>`.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../src", import.meta.url));
const exempt = [/^theme\//, /^bindings\.ts$/, /\.test\.tsx?$/];

const rules = [
  { name: "arbitrary design value", pattern: /-\[(?:#|rgb|hsl|\d+(?:\.\d+)?(?:px|rem|em)\b)/ },
  { name: "hex colour", pattern: /#[0-9a-fA-F]{3,8}\b(?![\w-])/ },
  { name: "inline style", pattern: /style=\{\{/ },
];

const files = [];
(function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(tsx?|css)$/.test(entry)) files.push(path);
  }
})(root);

const problems = [];
for (const file of files) {
  const rel = relative(root, file).split("\\").join("/");
  if (exempt.some((pattern) => pattern.test(rel))) continue;
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, index) => {
      if (line.includes("style-check: allow")) return;
      for (const rule of rules) {
        if (rule.pattern.test(line)) problems.push(`src/${rel}:${index + 1}  ${rule.name}: ${line.trim()}`);
      }
    });
}

if (problems.length) {
  console.error(`Design values outside src/theme (${problems.length}):\n${problems.join("\n")}`);
  process.exit(1);
}
console.log(`styles: ${files.length} files clean`);
