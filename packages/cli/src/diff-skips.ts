import { codeView, isCode, isOpener, type Language } from "./diff-rules.js";
import type { Hunk, PatchLine } from "./patch-reader.js";

export const CONDITIONAL_SKIPS: Record<Language, RegExp> = {
  js: /\.(?:skipIf|runIf)\s*\(/,
  rust: /#\[cfg_attr\(/,
  python: /\b(?:skipif|skipIf|skipUnless)\b/,
};

export const SUITES: Record<Language, RegExp> = {
  js: /(?<![\w.$])[xf]?(?:describe|suite)(?:\.\w+)*\s*(?:\([^)]*\)\s*)?\(\s*["'\x60]/,
  rust: /^\s*(?:pub\s+)?mod\s+\w+\s*\{/,
  python: /^\s*class\s+Test\w*\b/,
};

export const MARKERS: Record<Language, RegExp> = {
  js: /^\s*@/,
  rust: /^\s*#\[/,
  python: /^\s*@/,
};

export const wholeSkip = (language: Language, text: string): boolean => /^\S/.test(text) && !CONDITIONAL_SKIPS[language].test(codeView(language, text));

const opens = (language: Language, text: string): boolean => isOpener(language, text) || (isCode(language, text) && SUITES[language].test(codeView(language, text)));

function runsOf(hunk: Hunk): PatchLine[][] {
  const runs: PatchLine[][] = [[]];
  for (const line of hunk.lines) {
    if (line.kind === "added") {
      runs[runs.length - 1]?.push(line);
    } else if ((runs[runs.length - 1]?.length ?? 0) > 0) {
      runs.push([]);
    }
  }
  return runs;
}

function startsOf(language: Language, hunk: Hunk): Set<PatchLine> {
  let replaced = hunk.lines.filter((line) => line.kind === "removed" && opens(language, line.text)).length;
  const starts = new Set<PatchLine>();
  for (const line of hunk.lines.filter((one) => one.kind === "added" && opens(language, one.text))) {
    if (replaced > 0) {
      replaced -= 1;
    } else {
      starts.add(line);
    }
  }
  return starts;
}

export function newCaseLines(language: Language, hunk: Hunk, created: boolean): Set<number> {
  const fresh = new Set<number>();
  const starts = startsOf(language, hunk);
  for (const run of created ? [hunk.lines.filter((line) => line.kind === "added")] : runsOf(hunk)) {
    const marked = new Set<PatchLine>();
    let leads = false;
    for (const line of [...run].reverse()) {
      leads = starts.has(line) || (leads && MARKERS[language].test(line.text));
      if (leads) {
        marked.add(line);
      }
    }
    let inside = created;
    for (const line of run) {
      inside = inside || starts.has(line);
      if ((inside || marked.has(line)) && line.new !== null) {
        fresh.add(line.new);
      }
    }
  }
  return fresh;
}
