import type { DiffPins } from "@intent-engine/client/internal";
import { type Finding, findingsOf } from "../src/diff-guard.js";
import { readPatch } from "../src/patch-reader.js";

export const PINS: DiffPins = { tests: ["test/**", "tests/**"], fixtures: ["test/fixtures/**"], allow: ["test/legacy/**"], onWeakening: "fail" };

export type Line = string | { removed: string } | { added: string };

export const gone = (text: string): Line => ({ removed: text });

export const put = (text: string): Line => ({ added: text });

export function fileDiff(path: string, lines: readonly Line[]): string {
  const olds = lines.filter((line) => typeof line === "string" || "removed" in line).length;
  const news = lines.filter((line) => typeof line === "string" || "added" in line).length;
  const body = lines.map((line) => (typeof line === "string" ? ` ${line}` : "removed" in line ? `-${line.removed}` : `+${line.added}`)).join("\n");
  return `diff --git a/${path} b/${path}\nindex 1111111..2222222 100644\n--- a/${path}\n+++ b/${path}\n@@ -1,${olds} +1,${news} @@\n${body}\n`;
}

export const patchOf = (...diffs: string[]): Uint8Array =>
  new TextEncoder().encode(`From ${"ab".repeat(20)} Mon Sep 17 00:00:00 2001\nFrom: w <w@x>\nSubject: [PATCH] change\n\n---\n\n${diffs.join("")}-- \n2.56.0\n`);

export const findings = (diffs: string | string[], pins: DiffPins = PINS): Finding[] => findingsOf(readPatch(patchOf(...[diffs].flat())), pins);

export const codes = (path: string, lines: readonly Line[], pins: DiffPins = PINS): string[] => findings(fileDiff(path, lines), pins).map((finding) => finding.code);
