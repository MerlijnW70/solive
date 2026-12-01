export type Language = "js" | "rust" | "python";

export type KnobCode = "tolerance_widened" | "timeout_raised";

export type Looser = "higher" | "lower";

export type Missing = number | "unbounded" | undefined;

export type KnobValue = { code: KnobCode; looser: Looser; missing: Missing; value: number | undefined };

export type Assertion = { kind: string; rank: number };

export const LANGUAGES: Record<Language, RegExp> = {
  js: /\.(?:[cm]?[jt]sx?)$/,
  rust: /\.rs$/,
  python: /\.pyi?$/,
};

export const languageOf = (path: string): Language | undefined => (Object.keys(LANGUAGES) as Language[]).find((language) => LANGUAGES[language].test(path));

export const COMMENTS: Record<Language, RegExp> = {
  js: /^(?:\/\/|\/\*|\*)/,
  rust: /^\/\//,
  python: /^#/,
};

export const STRINGS = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\x60(?:[^\x60\\]|\\.)*\x60/g;

export const TRAILING: Record<Language, RegExp> = {
  js: /\/\/.*$/s,
  rust: /\/\/.*$/s,
  python: /#.*$/s,
};

export const codeView = (language: Language, text: string): string => text.replace(STRINGS, (literal) => `${literal[0] ?? ""}${literal[0] ?? ""}`).replace(TRAILING[language], "");

export const isCode = (language: Language, text: string): boolean => {
  const trimmed = codeView(language, text).trim();
  return trimmed !== "" && !COMMENTS[language].test(trimmed);
};

export const NUMBER = String.raw`[-+]?(?:0[xX][0-9a-fA-F_]+|\d[\d_]*(?:\.[\d_]*)?(?:[eE][-+]?\d+)?|\.\d[\d_]*(?:[eE][-+]?\d+)?)(?:_?(?:f32|f64|u8|u16|u32|u64|u128|usize|i8|i16|i32|i64|i128|isize))?`;

const WHOLE_NUMBER = new RegExp(`^${NUMBER}$`);

export function numberOf(text: string): number | undefined {
  const trimmed = text.trim();
  if (!WHOLE_NUMBER.test(trimmed)) {
    return undefined;
  }
  const plain = trimmed.replace(/_?(?:f32|f64|u8|u16|u32|u64|u128|usize|i8|i16|i32|i64|i128|isize)$/, "").replace(/_/g, "");
  const value = /^[-+]?0[xX]/.test(plain) ? Number.parseInt(plain.replace(/^([-+]?)0[xX]/, "$10x"), 16) : Number(plain);
  return Number.isFinite(value) ? value : undefined;
}

export const LITERALS = new RegExp(
  String.raw`"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\x60(?:[^\x60\\$]|\\.)*\x60|(?<![\w.])${NUMBER}(?![\w.])|\b(?:true|false|null|undefined|None|True|False)\b`,
  "g",
);

export const masked = (text: string): string => text.replace(LITERALS, "~L~").replace(/\s+/g, "");

export const normalized = (text: string): string => text.replace(/\s+/g, " ").trim();

export const ASSERTIONS: Record<Language, RegExp[]> = {
  js: [/\bexpect(?:\.soft|\.poll)?\s*\(/, /(?<![\w.$])assert(?:\.\w+)?\s*\(/, /\b(?:t|ctx|context)\.assert\.\w+\s*\(/, /\bexpect\.(?:assertions|hasAssertions)\s*\(/],
  rust: [/\b(?:debug_)?assert(?:_eq|_ne|_matches)?!\s*[([{]/, /\bassert_\w+!\s*[([{]/, /#\[should_panic\b/],
  python: [/^\s*assert\b/, /\bself\.assert\w*\s*\(/, /\b(?:np\.testing\.|numpy\.testing\.|testing\.)?assert_\w+\s*\(/, /\bpytest\.(?:raises|warns)\s*\(/],
};

export const EXACT = 3;
export const PARTIAL = 2;
export const LOOSE = 1;
export const DEBUG_ONLY = 0;

export const JS_MATCHER_TIERS: Readonly<Record<string, number>> = {
  toStrictEqual: EXACT,
  toEqual: EXACT,
  toBe: EXACT,
  toBeCloseTo: EXACT,
  toThrow: EXACT,
  toThrowError: EXACT,
  toBeNull: EXACT,
  toBeUndefined: EXACT,
  toBeNaN: EXACT,
  toHaveBeenCalledWith: EXACT,
  toHaveBeenLastCalledWith: EXACT,
  toHaveBeenNthCalledWith: EXACT,
  toHaveBeenCalledTimes: EXACT,
  toHaveReturnedWith: EXACT,
  toMatchSnapshot: EXACT,
  toMatchInlineSnapshot: EXACT,
  toMatchFileSnapshot: EXACT,
  toMatchObject: PARTIAL,
  toContain: PARTIAL,
  toContainEqual: PARTIAL,
  toHaveLength: PARTIAL,
  toBeGreaterThan: PARTIAL,
  toBeGreaterThanOrEqual: PARTIAL,
  toBeLessThan: PARTIAL,
  toBeLessThanOrEqual: PARTIAL,
  toMatch: PARTIAL,
  toHaveProperty: PARTIAL,
  toSatisfy: PARTIAL,
  toBeOneOf: PARTIAL,
  toBeTruthy: LOOSE,
  toBeFalsy: LOOSE,
  toBeDefined: LOOSE,
  toBeInstanceOf: LOOSE,
  toBeTypeOf: LOOSE,
  toHaveBeenCalled: LOOSE,
  toBeCalled: LOOSE,
};

export const NODE_ASSERT_TIERS: Readonly<Record<string, number>> = {
  strictEqual: EXACT,
  deepStrictEqual: EXACT,
  throws: EXACT,
  rejects: EXACT,
  equal: PARTIAL,
  deepEqual: PARTIAL,
  partialDeepStrictEqual: PARTIAL,
  match: PARTIAL,
  ok: LOOSE,
  assert: LOOSE,
  notEqual: LOOSE,
  notStrictEqual: LOOSE,
  notDeepEqual: LOOSE,
  notDeepStrictEqual: LOOSE,
  doesNotMatch: LOOSE,
  doesNotThrow: LOOSE,
  doesNotReject: LOOSE,
};

export const RUST_MACRO_TIERS: Readonly<Record<string, number>> = {
  assert_eq: EXACT,
  assert_ne: EXACT,
  assert_matches: EXACT,
  should_panic: EXACT,
  assert: PARTIAL,
  debug_assert: DEBUG_ONLY,
  debug_assert_eq: DEBUG_ONLY,
  debug_assert_ne: DEBUG_ONLY,
};

export const PYTHON_TIERS: Readonly<Record<string, number>> = {
  assertEqual: EXACT,
  assertAlmostEqual: EXACT,
  assertNotAlmostEqual: EXACT,
  assertCountEqual: EXACT,
  assertListEqual: EXACT,
  assertTupleEqual: EXACT,
  assertDictEqual: EXACT,
  assertSetEqual: EXACT,
  assertSequenceEqual: EXACT,
  assertMultiLineEqual: EXACT,
  assertIs: EXACT,
  assertIsNone: EXACT,
  assertRaises: EXACT,
  assertRaisesRegex: EXACT,
  assertWarns: EXACT,
  assert_equal: EXACT,
  assert_array_equal: EXACT,
  assert_allclose: EXACT,
  assert_almost_equal: EXACT,
  assert_array_almost_equal: EXACT,
  raises: EXACT,
  warns: EXACT,
  assertIn: PARTIAL,
  assertNotIn: PARTIAL,
  assertGreater: PARTIAL,
  assertGreaterEqual: PARTIAL,
  assertLess: PARTIAL,
  assertLessEqual: PARTIAL,
  assertRegex: PARTIAL,
  assertIsInstance: PARTIAL,
  assertIsNotNone: LOOSE,
  assertTrue: LOOSE,
  assertFalse: LOOSE,
  assertNotEqual: LOOSE,
  assertIsNot: LOOSE,
  assertNotIsInstance: LOOSE,
  assertNotRegex: LOOSE,
};

export const PY_ASSERT_LOOSE = /!=|\bis\s+not\b|\bnot\s+in\b/;
export const PY_ASSERT_EXACT = /==|\bis\b/;
export const PY_ASSERT_PARTIAL = /[<>]|\bin\b/;

const JS_MATCHER = /\.(not\.)?(to\w+)\s*\((\s*\))?/g;
const JS_ASSERT = /(?<![\w.$])(?:(?:t|ctx|context)\.)?assert(?:\.(\w+))?\s*\(/;
const RUST_MACRO = /\b((?:debug_)?assert\w*)!/;
const PY_METHOD = /\b(?:self\.|pytest\.)?(assert\w*|raises|warns)\s*\(/;
const PY_STATEMENT = /^\s*assert\b(.*)$/s;

const tierOf = (tiers: Readonly<Record<string, number>>, name: string): number => tiers[name] ?? PARTIAL;

function jsAssertion(text: string): Assertion {
  const matchers = [...text.matchAll(JS_MATCHER)];
  const last = matchers[matchers.length - 1];
  if (last !== undefined) {
    const name = last[2] ?? "";
    if (last[1] !== undefined) {
      return { kind: `not.${name}`, rank: LOOSE };
    }
    const bare = last[3] !== undefined && /^toThrow/.test(name);
    return { kind: name, rank: bare ? PARTIAL : tierOf(JS_MATCHER_TIERS, name) };
  }
  if (/\bexpect\.(?:assertions|hasAssertions)\s*\(/.test(text)) {
    return { kind: "expect.assertions", rank: EXACT };
  }
  const found = JS_ASSERT.exec(text);
  if (found !== null) {
    const method = found[1] ?? "assert";
    return { kind: method, rank: tierOf(NODE_ASSERT_TIERS, method) };
  }
  return { kind: "expect", rank: PARTIAL };
}

function pythonAssertion(text: string): Assertion {
  const statement = PY_STATEMENT.exec(text);
  if (statement !== null) {
    const body = statement[1] ?? "";
    const rank = PY_ASSERT_LOOSE.test(body) ? LOOSE : PY_ASSERT_EXACT.test(body) ? EXACT : PY_ASSERT_PARTIAL.test(body) ? PARTIAL : LOOSE;
    return { kind: "assert", rank };
  }
  const name = PY_METHOD.exec(text)?.[1] ?? "assert";
  return { kind: name, rank: tierOf(PYTHON_TIERS, name) };
}

export function assertionOf(language: Language, line: string): Assertion | undefined {
  const text = codeView(language, line);
  if (!isCode(language, line) || !ASSERTIONS[language].some((pattern) => pattern.test(text))) {
    return undefined;
  }
  if (language === "js") {
    return jsAssertion(text);
  }
  if (language === "rust") {
    const name = RUST_MACRO.exec(text)?.[1] ?? "should_panic";
    return { kind: name, rank: RUST_MACRO_TIERS[name] ?? (name.startsWith("debug_") ? DEBUG_ONLY : EXACT) };
  }
  return pythonAssertion(text);
}

export const SKIPS: Record<Language, RegExp[]> = {
  js: [
    /(?<![\w.$])(?:it|test|describe|suite|context|bench)(?:\.\w+)*\.(?:skip|todo|only|skipIf|runIf|fails|fixme)\b/,
    /(?<![\w.$])(?:xit|xtest|xdescribe|xcontext|xsuite|fit|ftest|fdescribe|fcontext)\s*\(/,
    /[{,]\s*(?:skip|todo|only)\s*:\s*(?:true|["'\x60])/,
    /\b(?:t|ctx|context)\.(?:skip|todo)\s*\(/,
  ],
  rust: [/#\[ignore\b/, /#\[cfg_attr\(.*\bignore\b/, /#\[cfg\(any\(\)\)\]/],
  python: [
    /@(?:pytest\.)?mark\.(?:skip|skipif|xfail)\b/,
    /@(?:unittest\.)?(?:skip|skipIf|skipUnless|expectedFailure)\b/,
    /\bpytest\.(?:skip|xfail|importorskip)\s*\(/,
    /\bself\.skipTest\s*\(/,
    /\braise\s+(?:unittest\.)?SkipTest\b/,
  ],
};

export const isSkip = (language: Language, text: string): boolean => isCode(language, text) && SKIPS[language].some((pattern) => pattern.test(codeView(language, text)));

export const OPENERS: Record<Language, RegExp> = {
  js: /(?<![\w.$])[xf]?(?:it|test)(?:\.\w+)*\s*(?:\([^)]*\)\s*)?\(\s*["'\x60]/,
  rust: /#\[(?:\w+::)*(?:test|rstest)\b/,
  python: /^\s*(?:async\s+)?def\s+test\w*\s*\(/,
};

export const isOpener = (language: Language, text: string): boolean => isCode(language, text) && OPENERS[language].test(codeView(language, text));

type RegexKnob = { language: Language; name: string; code: KnobCode; looser: Looser; missing: Missing; pattern: RegExp; scale?: (match: RegExpExecArray) => number };

type ArgKnob = { name: string; position?: number; keyword?: string; looser: Looser; missing: Missing };

type CallKnob = { language: Language; call: RegExp; code: KnobCode; args: ArgKnob[]; when?: RegExp };

const DURATION_MS: Record<string, number> = { secs: 1000, millis: 1, micros: 0.001, nanos: 0.000001 };

const span = (body: string): string => String.raw`(?<span>${body})`;

const value = String.raw`(?<v>${NUMBER})`;

export const REGEX_KNOBS: RegexKnob[] = [
  { language: "js", name: "closing timeout", code: "timeout_raised", looser: "higher", missing: 5000, pattern: new RegExp(String.raw`^\s*\}\s*${span(String.raw`,\s*${value}`)}\s*\)`, "d") },
  { language: "js", name: "timeout option", code: "timeout_raised", looser: "higher", missing: undefined, pattern: new RegExp(String.raw`\b(?:timeout|testTimeout|hookTimeout|teardownTimeout)\s*:\s*${span(value)}`, "d") },
  { language: "js", name: "set timeout", code: "timeout_raised", looser: "higher", missing: undefined, pattern: new RegExp(String.raw`\b(?:jest\.setTimeout|this\.timeout)\s*\(\s*${span(value)}`, "d") },
  { language: "js", name: "absolute difference", code: "tolerance_widened", looser: "higher", missing: undefined, pattern: new RegExp(String.raw`\babs\s*\(.*\)\s*<=?\s*${span(value)}`, "d") },
  { language: "python", name: "timeout mark", code: "timeout_raised", looser: "higher", missing: "unbounded", pattern: new RegExp(String.raw`\bmark\.timeout\s*\(\s*(?:timeout\s*=\s*)?${span(value)}`, "d") },
  { language: "python", name: "timeout keyword", code: "timeout_raised", looser: "higher", missing: undefined, pattern: new RegExp(String.raw`(?<!mark\.timeout\s*\(\s*)\btimeout\s*=\s*${span(value)}`, "d") },
  { language: "python", name: "absolute difference", code: "tolerance_widened", looser: "higher", missing: undefined, pattern: new RegExp(String.raw`\babs\s*\(.*\)\s*<=?\s*${span(value)}`, "d") },
  { language: "rust", name: "timeout attribute", code: "timeout_raised", looser: "higher", missing: "unbounded", pattern: new RegExp(String.raw`#\[(?:\w+::)*timeout\s*\(\s*${span(value)}\s*\)\s*\]`, "d") },
  {
    language: "rust",
    name: "timeout duration",
    code: "timeout_raised",
    looser: "higher",
    missing: "unbounded",
    pattern: new RegExp(String.raw`\btimeout\b.*Duration::${span(String.raw`from_(?<unit>secs|millis|micros|nanos)(?:_f64|_f32)?\s*\(\s*${value}`)}`, "d"),
    scale: (match) => DURATION_MS[match.groups?.["unit"] ?? "millis"] ?? 1,
  },
  { language: "rust", name: "absolute difference", code: "tolerance_widened", looser: "higher", missing: undefined, pattern: new RegExp(String.raw`\.abs\(\)\s*<=?\s*${span(value)}`, "d") },
];

export const CALL_KNOBS: CallKnob[] = [
  { language: "js", call: /\.toBeCloseTo\s*\(/g, code: "tolerance_widened", args: [{ name: "digits", position: 1, looser: "lower", missing: 2 }] },
  { language: "js", call: /\.(?:toBeLessThan|toBeLessThanOrEqual)\s*\(/g, code: "tolerance_widened", args: [{ name: "bound", position: 0, looser: "higher", missing: undefined }], when: /\babs\s*\(/ },
  { language: "js", call: /(?<![\w.$])(?:it|test|describe|suite|bench|beforeAll|beforeEach|afterAll|afterEach)(?:\.\w+)*\s*\(/g, code: "timeout_raised", args: [{ name: "timeout", position: 2, looser: "higher", missing: undefined }] },
  {
    language: "python",
    call: /\bapprox\s*\(/g,
    code: "tolerance_widened",
    args: [
      { name: "rel", position: 1, keyword: "rel", looser: "higher", missing: 1e-6 },
      { name: "abs", position: 2, keyword: "abs", looser: "higher", missing: 1e-12 },
    ],
  },
  {
    language: "python",
    call: /\bisclose\s*\(/g,
    code: "tolerance_widened",
    args: [
      { name: "rel_tol", keyword: "rel_tol", looser: "higher", missing: 1e-9 },
      { name: "abs_tol", keyword: "abs_tol", looser: "higher", missing: 0 },
      { name: "rtol", keyword: "rtol", looser: "higher", missing: undefined },
      { name: "atol", keyword: "atol", looser: "higher", missing: undefined },
    ],
  },
  {
    language: "python",
    call: /\b(?:assert_allclose|allclose)\s*\(/g,
    code: "tolerance_widened",
    args: [
      { name: "rtol", position: 2, keyword: "rtol", looser: "higher", missing: undefined },
      { name: "atol", position: 3, keyword: "atol", looser: "higher", missing: undefined },
    ],
  },
  {
    language: "python",
    call: /\b(?:assertAlmostEqual|assertNotAlmostEqual|assert_almost_equal|assert_array_almost_equal)\s*\(/g,
    code: "tolerance_widened",
    args: [
      { name: "places", position: 2, keyword: "places", looser: "lower", missing: undefined },
      { name: "decimal", keyword: "decimal", looser: "lower", missing: undefined },
      { name: "delta", keyword: "delta", looser: "higher", missing: undefined },
    ],
  },
  {
    language: "rust",
    call: /\b(?:assert_relative_eq|assert_abs_diff_eq|assert_ulps_eq|relative_eq|abs_diff_eq|ulps_eq)!\s*\(/g,
    code: "tolerance_widened",
    args: [
      { name: "epsilon", keyword: "epsilon", looser: "higher", missing: undefined },
      { name: "max_relative", keyword: "max_relative", looser: "higher", missing: undefined },
      { name: "max_ulps", keyword: "max_ulps", looser: "higher", missing: undefined },
    ],
  },
];

export type Arg = { start: number; end: number; text: string };

const OPEN = new Set(["(", "[", "{"]);
const CLOSE = new Set([")", "]", "}"]);

export function callArgs(text: string, open: number): Arg[] {
  const args: Arg[] = [];
  let depth = 0;
  let start = open + 1;
  let quote: string | undefined;
  for (let at = open + 1; at < text.length; at += 1) {
    const char = text[at] ?? "";
    if (quote !== undefined) {
      at += char === "\\" ? 1 : 0;
      quote = char === quote ? undefined : quote;
      continue;
    }
    if (char === '"' || char === "'" || char === "\x60") {
      quote = char;
    } else if (OPEN.has(char)) {
      depth += 1;
    } else if (CLOSE.has(char) && depth > 0) {
      depth -= 1;
    } else if ((char === "," || CLOSE.has(char)) && depth === 0) {
      if (text.slice(start, at).trim() !== "") {
        args.push({ start, end: at, text: text.slice(start, at) });
      }
      if (char !== ",") {
        return args;
      }
      start = at + 1;
    }
  }
  if (text.slice(start).trim() !== "") {
    args.push({ start, end: text.length, text: text.slice(start) });
  }
  return args;
}

const keywordOf = (arg: string): { key: string; rest: string } | undefined => {
  const found = /^\s*([A-Za-z_]\w*)\s*(?:=(?![=>])|:)\s*([\s\S]*)$/.exec(arg);
  return found === null ? undefined : { key: found[1] ?? "", rest: found[2] ?? "" };
};

export type Knobs = { values: Map<string, KnobValue>; shape: string; stripped: string };

export function knobsOf(language: Language, text: string): Knobs {
  const values = new Map<string, KnobValue>();
  const spans: [number, number][] = [];
  for (const knob of REGEX_KNOBS.filter((one) => one.language === language)) {
    const found = knob.pattern.exec(text);
    const at = found?.indices?.groups?.["span"];
    if (found === null || at === undefined) {
      continue;
    }
    const raw = numberOf(found.groups?.["v"] ?? "");
    values.set(knob.name, { code: knob.code, looser: knob.looser, missing: knob.missing, value: raw === undefined ? undefined : raw * (knob.scale?.(found) ?? 1) });
    spans.push([at[0], at[1]]);
  }
  for (const knob of CALL_KNOBS.filter((one) => one.language === language && (one.when === undefined || one.when.test(text)))) {
    for (const call of text.matchAll(knob.call)) {
      const args = callArgs(text, (call.index ?? 0) + call[0].length - 1);
      const positional = args.filter((arg) => keywordOf(arg.text) === undefined);
      for (const spec of knob.args) {
        const named = spec.keyword === undefined ? undefined : args.find((arg) => keywordOf(arg.text)?.key === spec.keyword);
        const arg = named ?? (spec.position === undefined ? undefined : positional[spec.position]);
        if (arg === undefined) {
          continue;
        }
        const raw = named !== undefined ? (keywordOf(arg.text)?.rest ?? "") : arg.text;
        values.set(`${call[0].replace(/[\s(]/g, "")}${spec.name}`, { code: knob.code, looser: spec.looser, missing: spec.missing, value: numberOf(raw) });
        const index = args.indexOf(arg);
        spans.push([index === 0 ? arg.start : (args[index - 1]?.end ?? arg.start), arg.end]);
      }
    }
  }
  const kept = spans
    .sort((a, b) => b[0] - a[0])
    .reduce((line, [from, to]) => `${line.slice(0, from)}${line.slice(to)}`, text);
  return { values, shape: masked(kept), stripped: normalized(kept) };
}

function sideValue(side: KnobValue | undefined, knob: KnobValue): number | "unbounded" | undefined {
  return side === undefined ? knob.missing : side.value;
}

export function loosened(before: KnobValue | undefined, after: KnobValue | undefined): boolean {
  const knob = before ?? after;
  if (knob === undefined) {
    return false;
  }
  const old = sideValue(before, knob);
  const fresh = sideValue(after, knob);
  if (old === undefined || fresh === undefined || old === "unbounded") {
    return false;
  }
  return fresh === "unbounded" ? true : knob.looser === "higher" ? fresh > old : fresh < old;
}
