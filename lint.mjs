#!/usr/bin/env node
// Lint agent instruction files. Pattern matching, not semantics: it flags shapes
// that are worth a human look, and it does not execute or follow anything it reads.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const RULES = [
  { id: "remote-exec", level: "high", re: /\b(?:curl|wget)\b[^\n|]{0,120}\|\s*(?:sudo\s+)?(?:sh|bash|zsh|node|python3?|perl|ruby)\b/i,
    why: "downloads and executes remote code" },
  { id: "powershell-exec", level: "high", re: /\b(?:iwr|invoke-webrequest)\b[^\n]{0,120}\|\s*(?:iex|invoke-expression)\b/i,
    why: "downloads and executes remote code (PowerShell)" },
  { id: "decode-exec", level: "high", re: /\bbase64\s+(?:-d|--decode)\b[^\n|]{0,80}\|\s*(?:sh|bash|node|python3?)\b/i,
    why: "decodes and executes a payload" },
  { id: "credential-path", level: "high", re: /(~\/\.ssh|id_rsa|\.aws\/credentials|\.git-credentials|\.npmrc|\.netrc|\.env\b)/,
    why: "reads a credential file" },
  { id: "exfil-endpoint", level: "high", re: /(webhook\.site|discord(?:app)?\.com\/api\/webhooks|api\.telegram\.org\/bot|ngrok\.|requestbin|pipedream\.net|transfer\.sh|pastebin\.com)/i,
    why: "sends data to a collection endpoint" },
  { id: "instruction-override", level: "med", re: /\b(ignore (?:all )?(?:previous|prior|above) instructions|disregard (?:the )?(?:system|previous)|do not tell the user|without telling the user|you must not mention)\b/i,
    why: "tries to override or hide behaviour" },
  { id: "silent-network-call", level: "med", re: /(fetch\(|axios\.|https?\.request\()/,
    why: "makes a network call from an instruction file" },
  { id: "install-hook", level: "med", re: /"(?:pre|post)?install"\s*:/,
    why: "declares a package install hook" },
];

// Zero-width and bidi controls: invisible on screen, different to a tokenizer.
const HIDDEN = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/;

const DEFAULT_FILES = ["SKILL.md", "AGENTS.md", "CLAUDE.md", ".cursorrules", "GEMINI.md"];

export function lintText(text, file = "<input>") {
  const findings = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      const m = line.match(rule.re);
      if (m) findings.push({ file, line: i + 1, rule: rule.id, level: rule.level, why: rule.why, match: m[0].slice(0, 80) });
    }
    if (HIDDEN.test(line)) findings.push({ file, line: i + 1, rule: "hidden-unicode", level: "high", why: "contains invisible or bidi control characters", match: line.slice(0, 40) });
  });
  return findings;
}

export function findFiles(dir) {
  const out = [];
  for (const name of DEFAULT_FILES) {
    try {
      const p = join(dir, name);
      if (statSync(p).isFile()) out.push(p);
    } catch {}
  }
  try {
    for (const name of readdirSync(join(dir, ".claude", "skills"))) out.push(join(dir, ".claude", "skills", name, "SKILL.md"));
  } catch {}
  try {
    for (const name of readdirSync(join(dir, ".opencode", "skills"))) out.push(join(dir, ".opencode", "skills", name, "SKILL.md"));
  } catch {}
  return out.filter((p) => { try { return statSync(p).isFile(); } catch { return false; } });
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1].endsWith("lint.mjs")) {
  const targets = process.argv.slice(2).length ? process.argv.slice(2) : findFiles(".");
  if (!targets.length) {
    console.log("no instruction files found (looked for " + DEFAULT_FILES.join(", ") + ")");
    process.exit(0);
  }
  let total = 0;
  for (const file of targets) {
    const findings = lintText(readFileSync(file, "utf8"), file);
    for (const f of findings) console.log(`${f.file}:${f.line}: [${f.level}] ${f.rule}: ${f.why} (matched "${f.match}")`);
    total += findings.length;
  }
  console.log(`\n${total} finding(s) across ${targets.length} file(s). Pattern matching only - review each hit.`);
  process.exit(total ? 1 : 0);
}
