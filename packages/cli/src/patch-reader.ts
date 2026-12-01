export const MAX_PATCH_BYTES = 8_388_608;
export const MAX_PATCH_LINES = 400_000;
export const MAX_PATCH_FILES = 20_000;

export type LineKind = "context" | "removed" | "added";

export type PatchLine = { kind: LineKind; text: string; old: number | null; new: number | null; noNewline: boolean };

export type Hunk = { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: PatchLine[] };

export type FileStatus = "added" | "deleted" | "modified" | "renamed" | "copied";

export type FileChange = { commit: number; oldPath: string | null; newPath: string | null; status: FileStatus; binary: boolean; oldMode: string | null; newMode: string | null; hunks: Hunk[] };

export type Patch = { commits: number; files: FileChange[] };

export class PatchUnreadable extends Error {
  constructor(readonly why: string) {
    super(why);
    this.name = "PatchUnreadable";
  }
}

export class PatchTooLarge extends PatchUnreadable {
  constructor(why: string) {
    super(why);
    this.name = "PatchTooLarge";
  }
}

export const tooManyBytes = (bytes: number): string => `the patch holds ${bytes} bytes, more than the ${MAX_PATCH_BYTES} the judge reads`;

export const tooManyLines = (lines: number): string => `the patch holds ${lines} lines, more than the ${MAX_PATCH_LINES} the judge reads`;

export const TOO_MANY_FILES = `the patch changes more than ${MAX_PATCH_FILES} files, more than the judge reads`;

export const NO_DIFF = "it holds no git format-patch commit and no diff";

const unreadable = (why: string): never => {
  throw new PatchUnreadable(why);
};

const COMMIT = /^From [0-9a-f]{40}(?:[0-9a-f]{24})? Mon Sep 17 00:00:00 2001$/;
const HUNK = /^@@ -(\d{1,9})(?:,(\d{1,9}))? \+(\d{1,9})(?:,(\d{1,9}))? @@/;
const MODE = /^[0-7]{6}$/;
const BINARY_SIZE = /^(?:literal|delta) \d{1,12}$/;
const BASE85 = /^[A-Za-z][0-9A-Za-z!#$%&()*+;<=>?@^_`{|}~-]+$/;
const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 };

function unquoted(text: string): { name: string; rest: string } {
  const bytes: number[] = [];
  let at = 1;
  while (at < text.length) {
    const char = text[at] ?? "";
    if (char === '"') {
      return { name: new TextDecoder().decode(Uint8Array.from(bytes)), rest: text.slice(at + 1) };
    }
    if (char !== "\\") {
      bytes.push(...new TextEncoder().encode(char));
      at += 1;
      continue;
    }
    const next = text[at + 1] ?? "";
    const octal = /^[0-3][0-7]{2}/.exec(text.slice(at + 1, at + 4));
    if (octal !== null) {
      bytes.push(Number.parseInt(octal[0], 8));
      at += 4;
    } else if (next in ESCAPES) {
      bytes.push(ESCAPES[next] ?? 0);
      at += 2;
    } else {
      return unreadable(`a quoted path has the unknown escape \\${next}`);
    }
  }
  return unreadable("a quoted path is not closed");
}

function stripped(name: string): string {
  const slash = name.indexOf("/");
  return slash < 0 || slash === name.length - 1 ? unreadable(`the path ${JSON.stringify(name.slice(0, 80))} has no directory prefix such as a/ or b/`) : name.slice(slash + 1);
}

function sidePath(field: string): string | null {
  if (field.startsWith('"')) {
    return stripped(unquoted(field).name);
  }
  const name = field.replace(/\t.*$/s, "");
  return name === "/dev/null" ? null : stripped(name);
}

function plainPath(field: string): string {
  return field.startsWith('"') ? unquoted(field).name : field;
}

function gitNames(rest: string): { old: string; new: string } | null {
  if (rest.startsWith('"')) {
    const first = unquoted(rest);
    const second = first.rest.startsWith(' "') ? unquoted(first.rest.slice(1)).name : first.rest.slice(1);
    return { old: stripped(first.name), new: stripped(second) };
  }
  const half = (rest.length - 1) / 2;
  if (Number.isInteger(half) && rest[half] === " " && stripped(rest.slice(0, half)) === stripped(rest.slice(half + 1))) {
    return { old: stripped(rest.slice(0, half)), new: stripped(rest.slice(half + 1)) };
  }
  const quoted = rest.indexOf(' "');
  if (quoted > 0) {
    return { old: stripped(rest.slice(0, quoted)), new: stripped(unquoted(rest.slice(quoted + 1)).name) };
  }
  return null;
}

class Reader {
  at = 0;
  constructor(readonly lines: readonly string[]) {}
  peek(offset = 0): string | undefined {
    return this.lines[this.at + offset];
  }
}

function hunkAt(reader: Reader): Hunk {
  const header = HUNK.exec(reader.peek() ?? "") ?? unreadable("a hunk header is not in the form @@ -a,b +c,d @@");
  const oldStart = Number(header[1]);
  const oldLines = header[2] === undefined ? 1 : Number(header[2]);
  const newStart = Number(header[3]);
  const newLines = header[4] === undefined ? 1 : Number(header[4]);
  reader.at += 1;
  const lines: PatchLine[] = [];
  let old = oldStart;
  let fresh = newStart;
  let olds = 0;
  let news = 0;
  while (olds < oldLines || news < newLines) {
    const line = reader.peek();
    if (line === undefined) {
      return unreadable(`a hunk at line ${reader.at} ends before its ${oldLines} old and ${newLines} new lines`);
    }
    const mark = line[0] ?? " ";
    if (mark === "\\") {
      const last = lines[lines.length - 1] ?? unreadable("a hunk opens with a \\ line");
      last.noNewline = true;
      reader.at += 1;
      continue;
    }
    const kind: LineKind | undefined = mark === " " ? "context" : mark === "-" ? "removed" : mark === "+" ? "added" : undefined;
    if (kind === undefined) {
      return unreadable(`a hunk line ${reader.at + 1} starts with neither space, -, + nor \\`);
    }
    const takesOld = kind !== "added";
    const takesNew = kind !== "removed";
    if ((takesOld && olds >= oldLines) || (takesNew && news >= newLines)) {
      return unreadable(`a hunk at line ${reader.at + 1} holds more lines than its header counts`);
    }
    lines.push({ kind, text: line.slice(1), old: takesOld ? old : null, new: takesNew ? fresh : null, noNewline: false });
    old += takesOld ? 1 : 0;
    olds += takesOld ? 1 : 0;
    fresh += takesNew ? 1 : 0;
    news += takesNew ? 1 : 0;
    reader.at += 1;
  }
  if ((reader.peek() ?? "").startsWith("\\")) {
    const last = lines[lines.length - 1] ?? unreadable("a hunk with no lines has a \\ line");
    last.noNewline = true;
    reader.at += 1;
  }
  return { oldStart, oldLines, newStart, newLines, lines };
}

function binaryAt(reader: Reader): void {
  reader.at += 1;
  for (let part = 0; part < 2; part += 1) {
    if (!BINARY_SIZE.test(reader.peek() ?? "")) {
      if (part === 0) {
        unreadable(`a GIT binary patch at line ${reader.at} has no literal or delta size`);
      }
      return;
    }
    reader.at += 1;
    while ((reader.peek() ?? "") !== "") {
      if (!BASE85.test(reader.peek() ?? "")) {
        unreadable(`a GIT binary patch line ${reader.at + 1} is not base85 data`);
      }
      reader.at += 1;
    }
    reader.at += 1;
  }
}

type Headers = { old?: string | null; new?: string | null; oldMode?: string; newMode?: string; status?: FileStatus };

function modeOf(value: string): string {
  return MODE.test(value) ? value : unreadable(`the file mode ${JSON.stringify(value.slice(0, 20))} is not six octal digits`);
}

function extended(line: string, headers: Headers): boolean {
  const pairs: [string, (value: string) => void][] = [
    ["old mode ", (value) => (headers.oldMode = modeOf(value))],
    ["new mode ", (value) => (headers.newMode = modeOf(value))],
    ["deleted file mode ", (value) => ((headers.oldMode = modeOf(value)), (headers.status = "deleted"))],
    ["new file mode ", (value) => ((headers.newMode = modeOf(value)), (headers.status = "added"))],
    ["rename from ", (value) => ((headers.old = plainPath(value)), (headers.status = "renamed"))],
    ["rename to ", (value) => ((headers.new = plainPath(value)), (headers.status = "renamed"))],
    ["rename old ", (value) => ((headers.old = plainPath(value)), (headers.status = "renamed"))],
    ["rename new ", (value) => ((headers.new = plainPath(value)), (headers.status = "renamed"))],
    ["copy from ", (value) => ((headers.old = plainPath(value)), (headers.status = "copied"))],
    ["copy to ", (value) => ((headers.new = plainPath(value)), (headers.status = "copied"))],
    ["similarity index ", () => undefined],
    ["dissimilarity index ", () => undefined],
    ["index ", () => undefined],
  ];
  const found = pairs.find(([prefix]) => line.startsWith(prefix));
  found?.[1](line.slice(found[0].length));
  return found !== undefined;
}

function contentAt(reader: Reader, headers: Headers, change: FileChange): void {
  if ((reader.peek() ?? "").startsWith("Binary files ")) {
    change.binary = true;
    reader.at += 1;
    return;
  }
  if (reader.peek() === "GIT binary patch") {
    change.binary = true;
    binaryAt(reader);
    return;
  }
  if (!(reader.peek() ?? "").startsWith("--- ")) {
    return;
  }
  const from = sidePath((reader.peek() ?? "").slice(4));
  const plus = reader.peek(1) ?? "";
  if (!plus.startsWith("+++ ")) {
    unreadable(`a --- line at line ${reader.at + 1} is not followed by a +++ line`);
  }
  const to = sidePath(plus.slice(4));
  headers.old = headers.old ?? from;
  headers.new = headers.new ?? to;
  change.oldPath = from === null ? null : (headers.old ?? from);
  change.newPath = to === null ? null : (headers.new ?? to);
  reader.at += 2;
  if (!(reader.peek() ?? "").startsWith("@@ -")) {
    unreadable(`a file diff at line ${reader.at} has --- and +++ lines but no hunk`);
  }
  while ((reader.peek() ?? "").startsWith("@@ -")) {
    change.hunks.push(hunkAt(reader));
  }
}

function gitDiffAt(reader: Reader, commit: number): FileChange {
  const names = gitNames((reader.peek() ?? "").slice("diff --git ".length));
  reader.at += 1;
  const headers: Headers = {};
  let seen = 0;
  while (reader.peek() !== undefined && extended(reader.peek() ?? "", headers)) {
    seen += 1;
    reader.at += 1;
  }
  const change: FileChange = { commit, oldPath: null, newPath: null, status: headers.status ?? "modified", binary: false, oldMode: null, newMode: null, hunks: [] };
  const before = reader.at;
  contentAt(reader, headers, change);
  if (seen === 0 && reader.at === before) {
    unreadable(`a diff --git line at line ${before} has no header and no content`);
  }
  const oldPath = headers.status === "added" ? null : (headers.old ?? names?.old ?? change.oldPath);
  const newPath = headers.status === "deleted" ? null : (headers.new ?? names?.new ?? change.newPath);
  if (oldPath === undefined || newPath === undefined || (oldPath === null && newPath === null)) {
    return unreadable(`a diff --git line at line ${before} names no path the judge can read`);
  }
  const status = headers.status ?? (oldPath === null ? "added" : newPath === null ? "deleted" : "modified");
  return { ...change, status, oldPath, newPath, oldMode: headers.oldMode ?? null, newMode: headers.newMode ?? null };
}

function traditionalAt(reader: Reader, commit: number): FileChange {
  const change: FileChange = { commit, oldPath: null, newPath: null, status: "modified", binary: false, oldMode: null, newMode: null, hunks: [] };
  contentAt(reader, {}, change);
  const status: FileStatus = change.oldPath === null ? "added" : change.newPath === null ? "deleted" : "modified";
  return change.oldPath === null && change.newPath === null ? unreadable("a diff names /dev/null on both sides") : { ...change, status };
}

export function readPatch(bytes: Uint8Array): Patch {
  if (bytes.length > MAX_PATCH_BYTES) {
    throw new PatchTooLarge(tooManyBytes(bytes.length));
  }
  const lines = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes).split("\n");
  if (lines.length > MAX_PATCH_LINES) {
    throw new PatchTooLarge(tooManyLines(lines.length));
  }
  const reader = new Reader(lines);
  const files: FileChange[] = [];
  let commits = 0;
  while (reader.peek() !== undefined) {
    const line = reader.peek() ?? "";
    if (COMMIT.test(line)) {
      commits += 1;
      reader.at += 1;
    } else if (line.startsWith("diff --git ")) {
      files.push(gitDiffAt(reader, Math.max(commits, 1)));
    } else if (line.startsWith("--- ") && (reader.peek(1) ?? "").startsWith("+++ ") && (reader.peek(2) ?? "").startsWith("@@ -")) {
      files.push(traditionalAt(reader, Math.max(commits, 1)));
    } else {
      reader.at += 1;
    }
    if (files.length > MAX_PATCH_FILES) {
      throw new PatchTooLarge(TOO_MANY_FILES);
    }
  }
  if (commits === 0 && files.length === 0) {
    return unreadable(NO_DIFF);
  }
  return { commits: Math.max(commits, 1), files };
}
