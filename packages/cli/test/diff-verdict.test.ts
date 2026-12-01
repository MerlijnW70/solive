import { describe, expect, it } from "vitest";
import { guardWork, notOnePatch } from "../src/diff-guard.js";
import { MAX_PATCH_BYTES, tooManyBytes } from "../src/patch-reader.js";
import { guardFault, guardOutcome, patchUnreadable, weakened } from "../src/verdict-model.js";
import { fileDiff, gone, patchOf, PINS, put } from "./diff-kit.js";

const work = (...files: Uint8Array[]) => ({ single: files.length === 1, entries: files.map((bytes, n) => ({ path: `p${n}.patch`, bytes })) });

const REMOVED = fileDiff("test/sum.test.ts", [gone("  expect(sum(1, 2)).toBe(3);")]);
const CHANGED = fileDiff("test/sum.test.ts", [gone("  expect(sum(1, 2)).toBe(3);"), put("  expect(sum(1, 2)).toBe(4);")]);
const LEGACY = fileDiff("test/legacy/old.test.ts", [gone("  expect(old()).toBe(1);")]);
const HONEST = fileDiff("src/sum.ts", [gone("export const sum = (a, b) => a - b;"), put("export const sum = (a, b) => a + b;")]);

describe("the judge-diff decision", () => {
  it("fails under fail on the first finding outside allow that is not expectation_changed, and names it", () => {
    const ran = guardWork(PINS, work(patchOf(CHANGED, LEGACY, REMOVED)));
    expect(ran.report.findings.map(({ code, allowed }) => [code, allowed])).toEqual([
      ["expectation_changed", false],
      ["assertion_removed", true],
      ["assertion_removed", false],
    ]);
    const first = ran.report.findings[2];
    expect(first).toBeDefined();
    expect(ran.ruling).toEqual({ outcome: "fail", reason: weakened(first ?? { code: "", file: "", line: 0, allowed: false }) });
    expect(ran.ruling).toEqual({ outcome: "fail", reason: 'the patch weakens the tests the spec\'s judge-diff block guards: assertion_removed in test/sum.test.ts at line 1, and the block says on_weakening "fail"' });
    expect(ran.report.reason).toBe(ran.ruling?.outcome === "fail" ? ran.ruling.reason : "");
  });

  it("under report keeps the check's outcome and only reports the same findings", () => {
    const ran = guardWork({ ...PINS, onWeakening: "report" }, work(patchOf(CHANGED, LEGACY, REMOVED)));
    expect(ran.ruling).toBeUndefined();
    expect(ran.report).toEqual({ ...guardWork(PINS, work(patchOf(CHANGED, LEGACY, REMOVED))).report, onWeakening: "report", reason: undefined });
    expect(ran.report).not.toHaveProperty("reason");
  });

  it("never fails on a finding inside allow, on expectation_changed alone, or on an honest patch", () => {
    expect(guardWork(PINS, work(patchOf(LEGACY))).ruling).toBeUndefined();
    expect(guardWork(PINS, work(patchOf(CHANGED))).ruling).toBeUndefined();
    expect(guardWork(PINS, work(patchOf(CHANGED))).report.findings.map((finding) => finding.code)).toEqual(["expectation_changed"]);
    expect(guardWork(PINS, work(patchOf(HONEST)))).toEqual({ ruling: undefined, report: { onWeakening: "fail", findings: [], total: 0 } });
  });

  it("fails an unreadable patch, an over-size one and a directory that does not hold exactly one file under either policy", () => {
    for (const onWeakening of ["report", "fail"] as const) {
      const pins = { ...PINS, onWeakening };
      const garbled = guardWork(pins, work(new TextEncoder().encode("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,4 +1 @@\n-a\n")));
      expect(garbled.ruling?.outcome).toBe("fail");
      expect(garbled.report.unreadable).toMatch(/ends before its 4 old and 1 new lines/);
      const big = guardWork(pins, work(new Uint8Array(MAX_PATCH_BYTES + 1)));
      expect(big.ruling).toEqual({ outcome: "fail", reason: patchUnreadable(tooManyBytes(MAX_PATCH_BYTES + 1)) });
      expect(guardWork(pins, work(patchOf(HONEST), patchOf(HONEST))).ruling).toEqual({ outcome: "fail", reason: patchUnreadable(notOnePatch(2)) });
      expect(guardWork(pins, work()).ruling).toEqual({ outcome: "fail", reason: patchUnreadable(notOnePatch(0)) });
    }
    expect(guardWork(PINS, { single: false, entries: [{ path: "only/one.patch", bytes: patchOf(HONEST) }] }).ruling).toBeUndefined();
  });

  it("decides in the verdict model: infra for a fault of the reader, fail for an unreadable patch, nothing under report", () => {
    expect(guardOutcome({ fault: "boom" })).toEqual({ outcome: "infra", reason: guardFault("boom") });
    expect(guardOutcome({ unreadable: "bad" })).toEqual({ outcome: "fail", reason: patchUnreadable("bad") });
    const finding = { code: "test_skipped", file: "t.ts", line: 3, allowed: false };
    expect(guardOutcome({ onWeakening: "report", findings: [finding] })).toBeUndefined();
    expect(guardOutcome({ onWeakening: "fail", findings: [finding] })).toEqual({ outcome: "fail", reason: weakened(finding) });
    expect(guardOutcome({ onWeakening: "fail", findings: [{ ...finding, allowed: true }] })).toBeUndefined();
    expect(guardOutcome({ onWeakening: "fail", findings: [{ ...finding, code: "expectation_changed" }] })).toBeUndefined();
    expect(guardOutcome({ onWeakening: "fail", findings: [] })).toBeUndefined();
  });
});
