export const MAX_GLOB_BYTES = 256;
export const MAX_GLOB_EXPANSIONS = 32;

export const GLOB_RULE =
  "a relative path pattern of 1 to 256 bytes with segments split by /, where * matches within a segment, ** is a whole segment that matches any number of segments, ? matches one character, [abc], [a-z] and [!abc] match one character of a set and {a,b} matches either alternative; with no empty, . or .. segment, no backslash, no control character and no nested braces";

type Segment = "**" | RegExp;

export type Glob = { source: string; alternatives: Segment[][] };

class GlobProblem {
  constructor(readonly why: string) {}
}

const bad = (why: string): never => {
  throw new GlobProblem(why);
};

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const LONE_SURROGATE = /\p{Cs}/u;
const SPECIAL = /[.+^$()|\\]/;

function expanded(glob: string): string[] {
  const open = glob.indexOf("{");
  if (open < 0) {
    return glob.includes("}") ? bad("has a } with no {") : [glob];
  }
  const close = glob.indexOf("}", open);
  if (close < 0) {
    return bad("has a { with no }");
  }
  const inner = glob.slice(open + 1, close);
  if (inner.includes("{")) {
    return bad("nests braces");
  }
  if (inner.includes("/")) {
    return bad("has a / inside braces");
  }
  const head = glob.slice(0, open);
  if (head.includes("}")) {
    return bad("has a } with no {");
  }
  const options = inner.split(",");
  if (options.length < 2) {
    return bad("has braces with no comma");
  }
  const tails = expanded(glob.slice(close + 1));
  const all = options.flatMap((option) => tails.map((tail) => `${head}${option}${tail}`));
  return all.length > MAX_GLOB_EXPANSIONS ? bad(`expands to more than ${MAX_GLOB_EXPANSIONS} alternatives`) : all;
}

function classOf(segment: string, at: number): { source: string; end: number } {
  const close = segment.indexOf("]", at + 1);
  if (close < 0) {
    return bad("has a [ with no ]");
  }
  let body = segment.slice(at + 1, close);
  const negated = body.startsWith("!");
  body = negated ? body.slice(1) : body;
  if (body === "") {
    return bad("has an empty character set");
  }
  if (body.includes("[")) {
    return bad("has a [ inside a character set");
  }
  let source = "";
  const chars = Array.from(body);
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index] ?? "";
    const next = chars[index + 1];
    const end = chars[index + 2];
    if (next === "-" && end !== undefined) {
      if ((char.codePointAt(0) ?? 0) > (end.codePointAt(0) ?? 0)) {
        return bad(`has the range ${char}-${end}, which runs backwards`);
      }
      source += `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}-\\u{${(end.codePointAt(0) ?? 0).toString(16)}}`;
      index += 2;
      continue;
    }
    source += `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`;
  }
  return { source: negated ? `[^${source}]` : `[${source}]`, end: close + 1 };
}

function segmentOf(segment: string): Segment {
  if (segment === "**") {
    return "**";
  }
  if (segment.includes("**")) {
    return bad("has ** inside a segment; ** must be a whole segment");
  }
  if (segment === "." || segment === "..") {
    return bad(`has a ${segment} segment`);
  }
  let source = "";
  let at = 0;
  while (at < segment.length) {
    const char = segment[at] ?? "";
    if (char === "*") {
      source += ".*";
      at += 1;
    } else if (char === "?") {
      source += ".";
      at += 1;
    } else if (char === "[") {
      const found = classOf(segment, at);
      source += found.source;
      at = found.end;
    } else if (char === "]") {
      return bad("has a ] with no [");
    } else {
      source += SPECIAL.test(char) ? `\\${char}` : char;
      at += 1;
    }
  }
  return new RegExp(`^${source}$`, "su");
}

function compiled(glob: string): Glob {
  if (glob === "" || new TextEncoder().encode(glob).length > MAX_GLOB_BYTES) {
    return bad(`is empty or longer than ${MAX_GLOB_BYTES} bytes`);
  }
  if (CONTROL.test(glob) || LONE_SURROGATE.test(glob)) {
    return bad("holds a control character or a lone surrogate");
  }
  if (glob.includes("\\")) {
    return bad("holds a backslash");
  }
  if (glob.startsWith("/")) {
    return bad("starts with /, but paths in a patch are relative");
  }
  const alternatives = expanded(glob).map((one) => {
    const parts = one.split("/");
    if (parts.some((part) => part === "")) {
      return bad("has an empty segment");
    }
    return parts.map(segmentOf);
  });
  return { source: glob, alternatives };
}

export type GlobRead = { glob: Glob } | { problem: string };

export function readGlob(glob: string): GlobRead {
  try {
    return { glob: compiled(glob) };
  } catch (error) {
    if (error instanceof GlobProblem) {
      return { problem: error.why };
    }
    throw error;
  }
}

function segmentsMatch(pattern: readonly Segment[], path: readonly string[]): boolean {
  let reach = new Array<boolean>(path.length + 1).fill(false);
  reach[0] = true;
  for (const segment of pattern) {
    const next = new Array<boolean>(path.length + 1).fill(false);
    if (segment === "**") {
      let seen = false;
      for (let at = 0; at <= path.length; at += 1) {
        seen = seen || reach[at] === true;
        next[at] = seen;
      }
    } else {
      for (let at = 0; at < path.length; at += 1) {
        next[at + 1] = reach[at] === true && segment.test(path[at] ?? "");
      }
    }
    reach = next;
  }
  return reach[path.length] === true;
}

export const globMatches = (glob: Glob, path: string): boolean => {
  const parts = path.split("/");
  return glob.alternatives.some((alternative) => segmentsMatch(alternative, parts));
};

export const anyGlobMatches = (globs: readonly Glob[], path: string): boolean => globs.some((glob) => globMatches(glob, path));
