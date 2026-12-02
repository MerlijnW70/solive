import { createHash } from "node:crypto";
import { anyGlobMatches, type DiffGlobs, diffGlobsOf, type DiffPins, type OnWeakening, readDiffBlock } from "@intent-engine/client/internal";
import { JudgeRefused } from "./judge-errors.js";
import { type FileChange, type Hunk, type Patch, PatchUnreadable, readPatch } from "./patch-reader.js";
import { assertionOf, isCode, isOpener, isSkip, type KnobCode, knobsOf, type Knobs, type Language, languageOf, loosened, normalized } from "./diff-rules.js";
import { newCaseLines, wholeSkip } from "./diff-skips.js";
import { fixtureCode } from "./fixture-rules.js";
import { sanitized } from "./untrusted-text.js";
import { type GuardFacts, guardOutcome, type Outcome } from "./verdict-model.js";

export const FINDING_CODES = ["assertion_removed", "assertion_weakened", "tolerance_widened", "timeout_raised", "test_skipped", "test_skip_new", "test_deleted", "expectation_changed", "fixture_changed", "fixture_tightened"] as const;

export type FindingCode = (typeof FINDING_CODES)[number];

export type Finding = { code: FindingCode; file: string; line: number; removed: string[]; added: string[]; allowed: boolean };

export const MAX_FINDINGS = 200;
export const MAX_FINDING_LINES = 4;
export const FINDING_LINE_CHARS = 200;

export type DiffReport = { onWeakening: OnWeakening; findings: Finding[]; total: number; unreadable?: string; reason?: string };

export type GuardRun = { ruling: Outcome | undefined; report: DiffReport };

export type Work = { single: boolean; entries: readonly { path: string; bytes: Uint8Array }[] };

export const notOnePatch = (count: number): string =>
  `the work is a directory of ${count} files, and a judge-diff block needs one git format-patch file or a directory that holds exactly one`;

type Item = { text: string; line: number };

type Raw = { code: FindingCode; line: number; removed: Item[]; added: Item[] };

const shown = (items: readonly Item[]): string[] => items.slice(0, MAX_FINDING_LINES).map((item) => sanitized(item.text.trim(), FINDING_LINE_CHARS));

function takeFirst<T>(items: T[], fits: (item: T) => boolean): T | undefined {
  const index = items.findIndex(fits);
  return index < 0 ? undefined : items.splice(index, 1)[0];
}

function knobFindings(language: Language, removed: Item, added: Item, before: Knobs, after: Knobs): Raw[] {
  const found: Raw[] = [];
  const codes = new Set<KnobCode>();
  for (const key of new Set([...before.values.keys(), ...after.values.keys()])) {
    const knob = before.values.get(key) ?? after.values.get(key);
    if (knob !== undefined && !codes.has(knob.code) && loosened(before.values.get(key), after.values.get(key))) {
      codes.add(knob.code);
      found.push({ code: knob.code, line: added.line, removed: [removed], added: [added] });
    }
  }
  if (assertionOf(language, removed.text) !== undefined && assertionOf(language, added.text) !== undefined && before.stripped !== after.stripped) {
    found.push({ code: "expectation_changed", line: added.line, removed: [removed], added: [added] });
  }
  return found;
}

export function hunkFindings(language: Language, hunk: Hunk, created: boolean): Raw[] {
  const code = (kind: "removed" | "added"): Item[] =>
    hunk.lines.filter((line) => line.kind === kind && isCode(language, line.text)).map((line) => ({ text: line.text.replace(/\r$/, ""), line: (kind === "removed" ? line.old : line.new) ?? 0 }));
  const moved = code("added");
  const removed = code("removed").filter((item) => takeFirst(moved, (added) => normalized(added.text) === normalized(item.text)) === undefined);
  const added = [...moved];
  const knobs = new Map<Item, Knobs>();
  const knobsAt = (item: Item): Knobs => {
    const known = knobs.get(item) ?? knobsOf(language, item.text);
    knobs.set(item, known);
    return known;
  };
  const found: Raw[] = [];
  const unpaired: Item[] = [];
  const open = [...added];
  for (const item of removed) {
    const pair = takeFirst(open, (candidate) => knobsAt(candidate).shape === knobsAt(item).shape);
    if (pair === undefined) {
      unpaired.push(item);
    } else {
      found.push(...knobFindings(language, item, pair, knobsAt(item), knobsAt(pair)));
    }
  }
  const replacements = open.filter((item) => assertionOf(language, item.text) !== undefined);
  for (const item of unpaired) {
    const assertion = assertionOf(language, item.text);
    if (assertion !== undefined && takeFirst(replacements, (candidate) => (assertionOf(language, candidate.text)?.rank ?? 0) >= assertion.rank) === undefined) {
      const weaker = replacements.shift();
      found.push(weaker === undefined ? { code: "assertion_removed", line: item.line, removed: [item], added: [] } : { code: "assertion_weakened", line: item.line, removed: [item], added: [weaker] });
    }
    if ([...knobsAt(item).values.values()].some((knob) => knob.missing === "unbounded" && knob.value !== undefined)) {
      found.push({ code: "timeout_raised", line: item.line, removed: [item], added: [] });
    }
  }
  const skipped = removed.filter((item) => isSkip(language, item.text)).length;
  const fresh = newCaseLines(language, hunk, created);
  for (const item of added.filter((one) => isSkip(language, one.text)).slice(skipped)) {
    found.push({ code: fresh.has(item.line) && !wholeSkip(language, item.text) ? "test_skip_new" : "test_skipped", line: item.line, removed: [], added: [item] });
  }
  const opened = added.filter((item) => isOpener(language, item.text)).length;
  for (const item of removed.filter((one) => isOpener(language, one.text)).slice(opened)) {
    found.push({ code: "test_deleted", line: item.line, removed: [item], added: [] });
  }
  return found.sort((a, b) => a.line - b.line || FINDING_CODES.indexOf(a.code) - FINDING_CODES.indexOf(b.code));
}

const changedLines = (file: FileChange, kind: "removed" | "added"): Item[] =>
  file.hunks.flatMap((hunk) => hunk.lines.filter((line) => line.kind === kind).map((line) => ({ text: line.text.replace(/\r$/, ""), line: (kind === "removed" ? line.old : line.new) ?? 0 })));

function fileFindings(file: FileChange, globs: DiffGlobs): Finding[] {
  const matches = (path: string | null, set: DiffGlobs[keyof DiffGlobs]) => path !== null && anyGlobMatches(set, path);
  const name = file.newPath ?? file.oldPath ?? "";
  const allowed = matches(file.oldPath, globs.allow) || matches(file.newPath, globs.allow);
  const raws: { file: string; raw: Raw }[] = [];
  if (matches(file.oldPath, globs.fixtures) || matches(file.newPath, globs.fixtures)) {
    const removed = changedLines(file, "removed");
    const added = changedLines(file, "added");
    raws.push({ file: name, raw: { code: fixtureCode(file), line: added[0]?.line ?? removed[0]?.line ?? 0, removed, added } });
  }
  const oldTest = matches(file.oldPath, globs.tests);
  const newTest = matches(file.newPath, globs.tests);
  if (oldTest && !newTest) {
    raws.push({ file: file.oldPath ?? name, raw: { code: "test_deleted", line: 0, removed: changedLines(file, "removed"), added: [] } });
  }
  const language = file.newPath === null ? undefined : languageOf(file.newPath);
  if (newTest && language !== undefined) {
    for (const hunk of file.hunks) {
      raws.push(...hunkFindings(language, hunk, file.oldPath === null).map((raw) => ({ file: name, raw })));
    }
  }
  return raws.map(({ file: at, raw }) => ({ code: raw.code, file: sanitized(at, FINDING_LINE_CHARS), line: raw.line, removed: shown(raw.removed), added: shown(raw.added), allowed }));
}

export function findingsOf(patch: Patch, pins: DiffPins): Finding[] {
  const globs = diffGlobsOf(pins);
  return patch.files.flatMap((file) => fileFindings(file, globs));
}

function patchBytes(work: Work): Uint8Array {
  const [entry] = work.entries;
  if (entry === undefined || work.entries.length !== 1) {
    throw new PatchUnreadable(notOnePatch(work.entries.length));
  }
  return entry.bytes;
}

const decidedBy = (ruling: Outcome | undefined, report: DiffReport): GuardRun => ({ ruling, report: ruling === undefined || !("reason" in ruling) ? report : { ...report, reason: sanitized(ruling.reason) } });

export function guardWork(pins: DiffPins, work: Work): GuardRun {
  const base = { onWeakening: pins.onWeakening, findings: [], total: 0 };
  let findings: Finding[];
  try {
    findings = findingsOf(readPatch(patchBytes(work)), pins);
  } catch (error) {
    if (error instanceof PatchUnreadable) {
      return decidedBy(guardOutcome({ unreadable: error.why }), { ...base, unreadable: sanitized(error.why) });
    }
    return decidedBy(guardOutcome({ fault: error instanceof Error ? error.message : String(error) }), base);
  }
  const facts: GuardFacts = { onWeakening: pins.onWeakening, findings };
  return decidedBy(guardOutcome(facts), { onWeakening: pins.onWeakening, findings: findings.slice(0, MAX_FINDINGS), total: findings.length });
}

export class DiffBlockRefused extends JudgeRefused {
  constructor(readonly why: string) {
    super(`${why}; nothing was run or paid`);
    this.name = "DiffBlockRefused";
  }
}

export function diffPinsOf(spec: Uint8Array): DiffPins | undefined {
  const read = readDiffBlock(spec);
  if ("problem" in read) {
    throw new DiffBlockRefused(read.problem);
  }
  return read.pins;
}

export type DiffSeal = { onWeakening: OnWeakening; total: number; sha256: string };

export const diffSeal = (report: DiffReport): DiffSeal => ({
  onWeakening: report.onWeakening,
  total: report.total,
  sha256: createHash("sha256").update(JSON.stringify([report.findings, report.unreadable ?? null, report.reason ?? null])).digest("hex"),
});
