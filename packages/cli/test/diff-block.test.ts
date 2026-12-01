import { describe, expect, it } from "vitest";
import { DIFF_FENCE, DIFF_NOT_UTF8, DIFF_WITH_CASES, diffBlockPreflight, globMatches, manyDiffBlocks, MAX_DIFF_GLOBS, readDiffBlock, readGlob } from "@intent-engine/client/internal";

const encoded = (text: string) => new TextEncoder().encode(text);

const spec = (body: string, more = "") => encoded(`# Job\n\n\`\`\`${DIFF_FENCE}\n${body}\n\`\`\`\n${more}`);

const problemOf = (bytes: Uint8Array): string => {
  const read = readDiffBlock(bytes);
  return "problem" in read ? read.problem : "";
};

const glob = (source: string) => {
  const read = readGlob(source);
  if ("problem" in read) {
    throw new Error(read.problem);
  }
  return read.glob;
};

describe("the judge-diff block", () => {
  it("reads every field and defaults fixtures and allow to none and on_weakening to report", () => {
    expect(readDiffBlock(spec('{"tests": ["test/**/*.test.ts"], "fixtures": ["test/fixtures/**"], "allow": ["test/legacy/**"], "on_weakening": "fail"}'))).toEqual({
      pins: { tests: ["test/**/*.test.ts"], fixtures: ["test/fixtures/**"], allow: ["test/legacy/**"], onWeakening: "fail" },
    });
    expect(readDiffBlock(spec('{"tests": ["tests/*.py"]}'))).toEqual({ pins: { tests: ["tests/*.py"], fixtures: [], allow: [], onWeakening: "report" } });
    expect(readDiffBlock(encoded("# no block\n"))).toEqual({ pins: undefined });
  });

  it("refuses an unknown field, a repeated field, a second block, a bad on_weakening and a judge-cases block beside it", () => {
    expect(problemOf(spec('{"tests": ["a/*"], "skip": true}'))).toBe(`the spec's ${DIFF_FENCE} block has a field "skip" it does not know`);
    expect(problemOf(spec('{"tests": ["a/*"], "tests": ["b/*"]}'))).toBe(`the spec's ${DIFF_FENCE} block has the field "tests" more than once`);
    expect(problemOf(spec('{"tests": ["a/*"]}', `\n\`\`\`${DIFF_FENCE}\n{"tests": ["b/*"]}\n\`\`\`\n`))).toBe(`the spec ${manyDiffBlocks(2)}`);
    expect(problemOf(spec('{"tests": ["a/*"], "on_weakening": "warn"}'))).toContain('has on_weakening "warn", which is not "report" or "fail"');
    expect(problemOf(spec('{"tests": ["a/*"], "on_weakening": true}'))).toContain("has on_weakening true");
    expect(problemOf(spec('{"tests": ["a/*"]}', '\n```judge-cases\n{"cases": []}\n```\n'))).toBe(`the spec ${DIFF_WITH_CASES}`);
    expect(problemOf(spec("not json"))).toContain("is not JSON");
  });

  it("refuses a missing or empty tests list, too many globs, repeated globs and globs that are not strings", () => {
    expect(problemOf(spec("{}"))).toContain("has no tests, which must be a list of 1 to");
    expect(problemOf(spec('{"tests": []}'))).toContain("has tests []");
    expect(problemOf(spec(JSON.stringify({ tests: Array.from({ length: MAX_DIFF_GLOBS + 1 }, (_, n) => `t${n}/*`) })))).toContain("which is not a list of 1 to");
    expect(problemOf(spec('{"tests": ["a/*", "a/*"]}'))).toContain("which is not a list");
    expect(problemOf(spec('{"tests": ["a/*"], "fixtures": [1]}'))).toContain("has fixtures [1]");
    expect(problemOf(spec('{"tests": ["a/*"], "allow": "x/*"}'))).toContain('has allow "x/*"');
  });

  it("refuses each kind of bad glob and names it", () => {
    const bad: [string, string][] = [
      ["", "is empty"],
      ["/abs/*", "starts with /"],
      ["a//b", "empty segment"],
      ["a/../b", "a .. segment"],
      ["./a", "a . segment"],
      ["a/b**", "** inside a segment"],
      ["a\\\\b", "backslash"],
      ["a/[b", "a [ with no ]"],
      ["a/b]", "a ] with no ["],
      ["a/[]", "empty character set"],
      ["a/[z-a]", "runs backwards"],
      ["a/{b", "a { with no }"],
      ["a/b}", "a } with no {"],
      ["a/{b,{c,d}}", "nests braces"],
      ["a/{b}", "braces with no comma"],
      ["a/{b,c/d}", "a / inside braces"],
      ["a\\u0001", "control character"],
      ["x".repeat(257), "longer than 256 bytes"],
      ["{a,b}{c,d}{e,f}{g,h}{i,j}{k,l}", "more than 32 alternatives"],
    ];
    for (const [source, why] of bad) {
      expect(problemOf(spec(`{"tests": ["${source}"]}`)), source).toContain(why);
    }
  });

  it("matches globs by whole segments, with ** across any number of them", () => {
    const tests = glob("packages/**/test/*.test.{ts,mjs}");
    expect(["packages/cli/test/a.test.ts", "packages/a/b/test/x.test.mjs", "packages/test/z.test.ts"].map((path) => globMatches(tests, path))).toEqual([true, true, true]);
    expect(["packages/cli/test/sub/a.test.ts", "packages/cli/test/a.test.js", "other/cli/test/a.test.ts"].map((path) => globMatches(tests, path))).toEqual([false, false, false]);
    expect(globMatches(glob("**"), "a/b/c")).toBe(true);
    expect(globMatches(glob("t?st/[a-c]x[!0-9].py"), "test/bxz.py")).toBe(true);
    expect(globMatches(glob("t?st/[a-c]x[!0-9].py"), "test/bx1.py")).toBe(false);
    expect(globMatches(glob("a.b/*"), "aXb/c")).toBe(false);
    expect(globMatches(glob("*"), ".hidden")).toBe(true);
  });

  it("refuses a fence outside a plain top-level line and a spec that is not UTF-8, and preflight passes a spec without the block", () => {
    expect(problemOf(encoded(`> \`\`\`${DIFF_FENCE}\n> {"tests": ["a/*"]}\n> \`\`\`\n`))).toContain("plain top-level");
    expect(problemOf(Uint8Array.from([...spec('{"tests": ["a/*"]}'), 0xff]))).toBe(`the spec ${DIFF_NOT_UTF8}`);
    expect(diffBlockPreflight(encoded("# plain\n"))).toBeUndefined();
    expect(diffBlockPreflight(spec('{"tests": ["a/*"], "x": 1}'))).toContain("does not know");
  });
});
