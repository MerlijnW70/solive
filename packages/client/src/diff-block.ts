import { type Glob, GLOB_RULE, readGlob } from "./diff-glob.js";
import { ambiguous, blockFields, fenceMentions, readBlocks, specText, strayFence } from "./spec-blocks.js";

export const DIFF_FENCE = "judge-diff";
export const DIFF_FIELDS = ["tests", "fixtures", "allow", "on_weakening"] as const;
export const ON_WEAKENING = ["report", "fail"] as const;
export const MAX_DIFF_GLOBS = 64;

export type OnWeakening = (typeof ON_WEAKENING)[number];

export type DiffPins = { tests: string[]; fixtures: string[]; allow: string[]; onWeakening: OnWeakening };

export type DiffGlobs = { tests: Glob[]; fixtures: Glob[]; allow: Glob[] };

export type DiffBlockRead = { pins: DiffPins | undefined } | { problem: string };

export const ON_WEAKENING_RULE = '"report" or "fail"';

export const globsRule = (required: boolean): string => `a list of ${required ? 1 : 0} to ${MAX_DIFF_GLOBS} distinct globs, each ${GLOB_RULE}`;

export const DIFF_WITH_CASES = `has both a ${DIFF_FENCE} and a judge-cases block; a judge-cases check judges one module, and a ${DIFF_FENCE} block makes the work a patch`;

export const DIFF_NOT_UTF8 = `has a ${DIFF_FENCE} block but is not valid UTF-8, so readers could see its fields differently`;

export const DIFF_ODD_LINE_ENDS = `has a ${DIFF_FENCE} block and a line that ends in a lone carriage return, U+2028 or U+2029, which Markdown and the judge would split differently`;

export const manyDiffBlocks = (count: number): string => `has ${count} ${DIFF_FENCE} blocks; it may have one`;

const ODD_ENDS = /\r(?!\n)|[\u2028\u2029]/;
const SHOWN = 80;

class DiffBlockProblem {
  constructor(readonly why: string) {}
}

const blockRefused = (why: string): never => {
  throw new DiffBlockProblem(`the spec's ${DIFF_FENCE} block ${why}`);
};

const specRefused = (why: string): never => {
  throw new DiffBlockProblem(`the spec ${why}`);
};

const shown = (value: unknown): string => (JSON.stringify(value) ?? String(value)).slice(0, SHOWN);

function utf8(spec: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(spec);
    return true;
  } catch {
    return false;
  }
}

function globsOf(fields: Record<string, unknown>, name: string, required: boolean): string[] {
  const value = fields[name];
  if (value === undefined && !required) {
    return [];
  }
  const rule = globsRule(required);
  if (!Array.isArray(value) || value.length < (required ? 1 : 0) || value.length > MAX_DIFF_GLOBS || !value.every((one) => typeof one === "string") || new Set(value).size !== value.length) {
    return blockRefused(value === undefined ? `has no ${name}, which must be ${rule}` : `has ${name} ${shown(value)}, which is not ${rule}`);
  }
  for (const glob of value as string[]) {
    const read = readGlob(glob);
    if ("problem" in read) {
      return blockRefused(`has the ${name} glob ${shown(glob)}, which ${read.problem}; each must be ${GLOB_RULE}`);
    }
  }
  return value as string[];
}

function pinsOf(spec: Uint8Array): DiffPins | undefined {
  const text = specText(spec);
  const read = readBlocks(text, DIFF_FENCE);
  if (read.mentions === 0) {
    return undefined;
  }
  if (!utf8(spec)) {
    return specRefused(DIFF_NOT_UTF8);
  }
  if (ODD_ENDS.test(text)) {
    return specRefused(DIFF_ODD_LINE_ENDS);
  }
  if (ambiguous(read)) {
    return specRefused(strayFence(DIFF_FENCE, read.mentions, read.plain));
  }
  if (read.bodies.length > 1) {
    return specRefused(manyDiffBlocks(read.bodies.length));
  }
  if (fenceMentions(text, "judge-cases") > 0) {
    return specRefused(DIFF_WITH_CASES);
  }
  const fields = blockFields(read.bodies[0] ?? "", DIFF_FIELDS, blockRefused, true);
  const tests = globsOf(fields, "tests", true);
  const fixtures = globsOf(fields, "fixtures", false);
  const allow = globsOf(fields, "allow", false);
  const given = fields["on_weakening"];
  if (given !== undefined && !(ON_WEAKENING as readonly unknown[]).includes(given)) {
    return blockRefused(`has on_weakening ${shown(given)}, which is not ${ON_WEAKENING_RULE}`);
  }
  return { tests, fixtures, allow, onWeakening: (given as OnWeakening | undefined) ?? "report" };
}

export function readDiffBlock(spec: Uint8Array): DiffBlockRead {
  try {
    return { pins: pinsOf(spec) };
  } catch (error) {
    if (error instanceof DiffBlockProblem) {
      return { problem: error.why };
    }
    throw error;
  }
}

export function diffBlockProblem(spec: Uint8Array): string | undefined {
  const read = readDiffBlock(spec);
  return "problem" in read ? read.problem : undefined;
}

export const diffBlockPreflight = (spec: Uint8Array): string | undefined => (fenceMentions(specText(spec), DIFF_FENCE) === 0 ? undefined : diffBlockProblem(spec));

const compiledAll = (globs: readonly string[]): Glob[] =>
  globs.flatMap((glob) => {
    const read = readGlob(glob);
    return "glob" in read ? [read.glob] : [];
  });

export const diffGlobsOf = (pins: DiffPins): DiffGlobs => ({ tests: compiledAll(pins.tests), fixtures: compiledAll(pins.fixtures), allow: compiledAll(pins.allow) });
