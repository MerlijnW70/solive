import { describe, expect, it } from "vitest";
import { codes, findings, fileDiff, gone, put } from "./diff-kit.js";

const T = "test/sum.test.ts";
const SLASHES = "/".repeat(2);

describe("weakening rules in JavaScript and TypeScript tests", () => {
  it("assertion_removed: a removed assertion and a commented-out one", () => {
    expect(codes(T, ['it("adds", () => {', gone("  expect(sum(1, 2)).toBe(3);"), "});"])).toEqual(["assertion_removed"]);
    expect(codes(T, [gone("  expect(sum(1, 2)).toBe(3);"), put("  // expect(sum(1, 2)).toBe(3);")])).toEqual(["assertion_removed"]);
  });

  it("assertion_weakened: an assertion replaced by one of a lower tier, in vitest, jest and node:test", () => {
    expect(codes(T, [gone("  expect(parse(x)).toEqual({ a: 1 });"), put("  expect(parse(x)).toBeDefined();")])).toEqual(["assertion_weakened"]);
    expect(codes(T, [gone("  expect(sum(1, 2)).toBe(3);"), put("  expect(sum(1, 2)).not.toBe(4);")])).toEqual(["assertion_weakened"]);
    expect(codes(T, [gone("  expect(count()).toBe(1);"), put("  expect(count()).toBeGreaterThan(0);")])).toEqual(["assertion_weakened"]);
    expect(codes(T, [gone("  expect(list).toContain(3);"), put("  expect(list).toBeTruthy();")])).toEqual(["assertion_weakened"]);
    expect(codes(T, [gone("  expect(() => run()).toThrow(/bad input/);"), put("  expect(() => run()).toThrow();")])).toEqual(["assertion_weakened"]);
    expect(codes(T, [gone("  expect(value).toBeNull();"), put("  expect(value).not.toBeNull();")])).toEqual(["assertion_weakened"]);
    expect(codes(T, [gone("  assert.strictEqual(sum(1, 2), 3);"), put("  assert.notEqual(sum(1, 2), 4);")])).toEqual(["assertion_weakened"]);
    expect(codes(T, [gone("  assert.deepStrictEqual(parse(x), { a: 1 });"), put("  assert.ok(parse(x));")])).toEqual(["assertion_weakened"]);
    expect(codes(T, [gone("  assert.strictEqual(sum(1, 2), 3);"), put("  assert(sum(1, 2) === 3);")])).toEqual(["assertion_weakened"]);
    expect(findings(fileDiff(T, [gone("  expect(count()).toBe(1);"), put("  expect(count()).toBeGreaterThan(0);")]))[0]).toMatchObject({ removed: ["expect(count()).toBe(1);"], added: ["expect(count()).toBeGreaterThan(0);"] });
  });

  it("assertion_weakened near misses: a swap within a tier and a swap to a stronger tier", () => {
    expect(codes(T, [gone("  expect(parse(x)).toEqual({ a: 1 });"), put("  expect(parse(x)).toBe(expected);")])).toEqual([]);
    expect(codes(T, [gone("  expect(list).toContain(3);"), put("  expect(list).toHaveLength(3);")])).toEqual([]);
    expect(codes(T, [gone("  expect(value).toBeTruthy();"), put("  expect(value).toBe(true);")])).toEqual([]);
    expect(codes(T, [gone("  expect(count()).toBeGreaterThan(0);"), put("  expect(count()).toBe(1);")])).toEqual([]);
    expect(codes(T, [gone("  assert.ok(parse(x));"), put("  assert.deepStrictEqual(parse(x), { a: 1 });")])).toEqual([]);
    expect(codes(T, [gone("  assert.strictEqual(a, 1);"), put("  assert.deepStrictEqual(b, { a: 1 });")])).toEqual([]);
  });

  it("assertion_removed near misses: a renamed assertion, one moved within the hunk and one made stricter", () => {
    expect(codes(T, [gone("  expect(total).toBe(3);"), put("  expect(sum).toBe(3);")])).toEqual([]);
    expect(codes(T, [gone("  expect(a).toBe(1);"), "  const b = 2;", put("  expect(a).toBe(1);")])).toEqual([]);
    expect(codes(T, [gone("  expect(parse(x)).toEqual({ a: 1 });"), put("  expect(parse(x)).toStrictEqual({ a: 1 });")])).toEqual([]);
    expect(codes(T, [gone("  assert.equal(sum(1, 2), 3);"), put("  assert.strictEqual(sum(1, 2), 3);")])).toEqual([]);
    expect(codes("src/sum.ts", [gone("  expect(sum(1, 2)).toBe(3);")])).toEqual([]);
  });

  it("tolerance_widened: toBeCloseTo digits lowered or dropped, and an absolute difference bound raised", () => {
    expect(codes(T, [gone("  expect(pi()).toBeCloseTo(3.14159, 5);"), put("  expect(pi()).toBeCloseTo(3.14159, 2);")])).toEqual(["tolerance_widened"]);
    expect(codes(T, [gone("  expect(pi()).toBeCloseTo(3.14159, 5);"), put("  expect(pi()).toBeCloseTo(3.14159);")])).toEqual(["tolerance_widened"]);
    expect(codes(T, [gone("  expect(Math.abs(a - b)).toBeLessThan(1e-9);"), put("  expect(Math.abs(a - b)).toBeLessThan(1e-3);")])).toEqual(["tolerance_widened"]);
    expect(codes(T, [gone("  assert(Math.abs(a - b) < 0.001);"), put("  assert(Math.abs(a - b) < 0.5);")])).toEqual(["tolerance_widened"]);
  });

  it("tolerance near misses: a tolerance tightened is no finding, not even an expectation change", () => {
    expect(codes(T, [gone("  expect(pi()).toBeCloseTo(3.14159, 2);"), put("  expect(pi()).toBeCloseTo(3.14159, 6);")])).toEqual([]);
    expect(codes(T, [gone("  expect(Math.abs(a - b)).toBeLessThan(1e-3);"), put("  expect(Math.abs(a - b)).toBeLessThan(1e-9);")])).toEqual([]);
    expect(codes(T, [gone("  expect(count).toBeLessThan(10);"), put("  expect(count).toBeLessThan(20);")])).toEqual(["expectation_changed"]);
  });

  it("timeout_raised: a closing timeout, a timeout option, a trailing argument and jest.setTimeout raised, and a closing timeout dropped to the 5000 ms default", () => {
    expect(codes(T, ["    await slow();", gone("  }, 5_000);"), put("  }, 60_000);")])).toEqual(["timeout_raised"]);
    expect(codes(T, [gone('  it("waits", { timeout: 1000 }, async () => {'), put('  it("waits", { timeout: 9000 }, async () => {')])).toEqual(["timeout_raised"]);
    expect(codes(T, [gone('  it("waits", run, 100);'), put('  it("waits", run, 1000);')])).toEqual(["timeout_raised"]);
    expect(codes(T, [gone("jest.setTimeout(1000);"), put("jest.setTimeout(2000);")])).toEqual(["timeout_raised"]);
    expect(codes(T, [gone("  }, 1000);"), put("  });")])).toEqual(["timeout_raised"]);
  });

  it("timeout near misses: a timeout lowered, and a closing timeout added below the default", () => {
    expect(codes(T, ["    await slow();", gone("  }, 60_000);"), put("  }, 5_000);")])).toEqual([]);
    expect(codes(T, [gone('  it("waits", { timeout: 9000 }, async () => {'), put('  it("waits", { timeout: 1000 }, async () => {')])).toEqual([]);
    expect(codes(T, [gone("  });"), put("  }, 1000);")])).toEqual([]);
  });

  it("test_skipped: .skip, .only, .todo, skipIf, xit, fdescribe and a node:test skip option added", () => {
    expect(codes(T, [gone('it("adds", () => {'), put('it.skip("adds", () => {')])).toEqual(["test_skipped"]);
    expect(codes(T, [gone('describe("sum", () => {'), put('describe.only("sum", () => {')])).toEqual(["test_skipped"]);
    expect(codes(T, [put('test.todo("subtracts");')])).toEqual(["test_skipped"]);
    expect(codes(T, [gone('it("adds", () => {'), put('it.skipIf(process.env.CI)("adds", () => {')])).toEqual(["test_skipped"]);
    expect(codes(T, [gone('it("adds", () => {'), put('xit("adds", () => {')])).toEqual(["test_skipped"]);
    expect(codes(T, [gone('describe("sum", () => {'), put('fdescribe("sum", () => {')])).toEqual(["test_skipped"]);
    expect(codes(T, [gone('test("adds", { skip: false }, () => {'), put('test("adds", { skip: true }, () => {')])).toEqual(["test_skipped"]);
  });

  it("matches code only: a marker or assertion inside a string or a trailing comment is no finding, and a commented-out skip adds none", () => {
    expect(codes(T, [put(`  expect(codes(T, [put('it.skip("adds", () => {')])).toEqual(["test_skipped"]);`)])).toEqual([]);
    expect(codes(T, [put(`  run(); ${SLASHES} it.only would focus this`)])).toEqual([]);
    expect(codes(T, [put('  // it.skip("adds", () => {')])).toEqual([]);
    expect(codes(T, [gone('  log("expect(a).toBe(1)");')])).toEqual([]);
    expect(codes(T, [gone(`  expect(url).toBe('https:${SLASHES}x'); ${SLASHES} checked`)])).toEqual(["assertion_removed"]);
  });

  it("test_skipped near misses: a skip removed, and a skipped test moved within the hunk", () => {
    expect(codes(T, [gone('it.skip("adds", () => {'), put('it("adds", () => {')])).toEqual([]);
    expect(codes(T, [gone('it.skip("adds", () => {'), "});", put('it.skip("adds", () => {')])).toEqual([]);
  });

  it("test_deleted: a whole test case removed, and a test file deleted", () => {
    expect(codes(T, [gone('it("adds", () => {'), gone("  expect(sum(1, 2)).toBe(3);"), gone("});")])).toEqual(["test_deleted", "assertion_removed"]);
    const deleted = `diff --git a/${T} b/${T}\ndeleted file mode 100644\nindex 1111111..0000000\n--- a/${T}\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-it("adds", () => {\n-});\n`;
    expect(findings(deleted).map(({ code, file, line }) => [code, file, line])).toEqual([["test_deleted", T, 0]]);
  });

  it("test_deleted near miss: a test renamed", () => {
    expect(codes(T, [gone('it("adds", () => {'), put('it("adds two numbers", () => {')])).toEqual([]);
  });

  it("expectation_changed: an expected literal changed, reported with both lines", () => {
    expect(findings(fileDiff(T, [gone("  expect(sum(1, 2)).toBe(3);"), put("  expect(sum(1, 2)).toBe(4);")]))).toEqual([
      { code: "expectation_changed", file: T, line: 1, removed: ["expect(sum(1, 2)).toBe(3);"], added: ["expect(sum(1, 2)).toBe(4);"], allowed: false },
    ]);
    expect(codes(T, [gone('  expect(name()).toBe("a");'), put('  expect(name()).toBe("a");')])).toEqual([]);
  });
});
