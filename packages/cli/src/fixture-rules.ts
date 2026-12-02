import { callArgs, type Looser, normalized, numberOf, STRINGS } from "./diff-rules.js";
import type { FileChange } from "./patch-reader.js";

export type FixtureCode = "fixture_changed" | "fixture_tightened";

export type Table = "json" | "js" | "toml";

export const TABLES: Record<Table, RegExp> = {
  json: /\.json$/,
  js: /\.(?:[cm]?[jt]s)$/,
  toml: /\.toml$/,
};

export const tableOf = (path: string): Table | undefined => (Object.keys(TABLES) as Table[]).find((table) => TABLES[table].test(path));

export const LIMIT_FIELDS: readonly { field: RegExp; looser: Looser }[] = [
  { field: /^seconds$/, looser: "higher" },
  { field: /^timeout$/, looser: "higher" },
  { field: /^tolerance$/, looser: "higher" },
  { field: /^max_\w+$/, looser: "higher" },
  { field: /^limit$/, looser: "higher" },
];

export const looserOf = (field: string): Looser | undefined => LIMIT_FIELDS.find((known) => known.field.test(field))?.looser;

const QUOTED = String.raw`"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'`;

export const ENTRIES: Record<Table, RegExp> = {
  json: /^\s*(?<key>"(?:[^"\\]|\\.)*")\s*:\s*(?<value>.*?)\s*,?\s*$/s,
  js: new RegExp(String.raw`^\s*(?<key>${QUOTED}|[A-Za-z_$][\w$]*)\s*:\s*(?<value>.*?)\s*,?\s*$`, "s"),
  toml: new RegExp(String.raw`^\s*(?<key>${QUOTED}|[\w.-]+)\s*=\s*(?<value>.*?)\s*,?\s*$`, "s"),
};

export type Change = "same" | "tightened" | "changed";

const keyOf = (raw: string): string => (/^["']/.test(raw) ? raw.slice(1, -1) : raw);

export function balanced(value: string): boolean {
  let depth = 0;
  for (const char of value.replace(STRINGS, "")) {
    depth += "{[(".includes(char) ? 1 : ")]}".includes(char) ? -1 : 0;
    if (depth < 0) {
      return false;
    }
  }
  return depth === 0;
}

export function entryOf(table: Table, text: string): { key: string; value: string } | undefined {
  const found = ENTRIES[table].exec(text);
  const value = found?.groups?.["value"] ?? "";
  return found === null || value === "" || !balanced(value) ? undefined : { key: keyOf(found.groups?.["key"] ?? ""), value };
}

export function fieldsOf(table: Table, value: string): Map<string, string> | undefined {
  if (!/^\{[\s\S]*\}$/.test(value)) {
    return undefined;
  }
  const fields = new Map<string, string>();
  for (const arg of callArgs(value, 0)) {
    const entry = entryOf(table, arg.text);
    if (entry === undefined || fields.has(entry.key)) {
      return undefined;
    }
    fields.set(entry.key, entry.value);
  }
  return fields;
}

export function changeOf(table: Table, key: string, before: string, after: string): Change {
  if (normalized(before) === normalized(after)) {
    return "same";
  }
  const old = numberOf(before);
  const fresh = numberOf(after);
  const looser = looserOf(key);
  if (old !== undefined && fresh !== undefined) {
    return old === fresh ? "same" : looser !== undefined && (looser === "higher" ? fresh < old : fresh > old) ? "tightened" : "changed";
  }
  const oldFields = fieldsOf(table, before);
  const freshFields = fieldsOf(table, after);
  if (oldFields === undefined || freshFields === undefined || oldFields.size !== freshFields.size) {
    return "changed";
  }
  const changes = [...oldFields].map(([field, value]) => {
    const next = freshFields.get(field);
    return next === undefined ? "changed" : changeOf(table, field, value, next);
  });
  return changes.includes("changed") ? "changed" : changes.includes("tightened") ? "tightened" : "same";
}

function entriesOf(table: Table, lines: readonly string[]): Map<string, string> | undefined {
  const entries = new Map<string, string>();
  for (const line of lines.filter((text) => text.trim() !== "")) {
    const entry = entryOf(table, line);
    if (entry === undefined || entries.has(entry.key)) {
      return undefined;
    }
    entries.set(entry.key, entry.value);
  }
  return entries;
}

const changedTexts = (file: FileChange, kind: "removed" | "added"): string[] => file.hunks.flatMap((hunk) => hunk.lines.filter((line) => line.kind === kind).map((line) => line.text.replace(/\r$/, "")));

export function fixtureCode(file: FileChange): FixtureCode {
  const table = file.status === "modified" && file.newPath !== null ? tableOf(file.newPath) : undefined;
  const removed = table === undefined ? undefined : entriesOf(table, changedTexts(file, "removed"));
  const added = table === undefined ? undefined : entriesOf(table, changedTexts(file, "added"));
  if (table === undefined || removed === undefined || added === undefined || [...added.keys()].some((key) => !removed.has(key))) {
    return "fixture_changed";
  }
  const changes = [...removed].map(([key, value]) => {
    const next = added.get(key);
    return next === undefined ? "tightened" : changeOf(table, key, value, next);
  });
  return changes.includes("tightened") && !changes.includes("changed") ? "fixture_tightened" : "fixture_changed";
}
