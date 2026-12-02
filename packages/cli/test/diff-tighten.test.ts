import { describe, expect, it } from "vitest";
import { FINDING_CODES, guardWork } from "../src/diff-guard.js";
import { changeOf, LIMIT_FIELDS, looserOf } from "../src/fixture-rules.js";
import { codes, fileDiff, findings, gone, patchOf, PINS, put } from "./diff-kit.js";
import { GPU_SKIP_LINE, LIMIT_REMOVED, NEW_GPU_TEST, REAL_PINS } from "./diff-real.js";

const FIXTURES = { ...PINS, fixtures: ["test/fixtures/**", "limits/**"] };
const TS = "limits/file-limits.ts";
const JSON_FILE = "test/fixtures/limits.json";
const TOML = "limits/limits.toml";

const created = (path: string, lines: readonly string[]): string =>
  `diff --git a/${path} b/${path}\nnew file mode 100644\nindex 0000000..1111111\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join("\n")}\n`;

const fixtureCodes = (path: string, lines: Parameters<typeof fileDiff>[1]) => codes(path, lines, FIXTURES);

const verdictOf = (...diffs: string[]) => guardWork(REAL_PINS, { single: true, entries: [{ path: "work.patch", bytes: patchOf(...diffs) }] });

describe("the two real findings", () => {
  it("a removed time-limit exemption in a pinned limits file is fixture_tightened and no longer fails", () => {
    const ran = verdictOf(LIMIT_REMOVED);
    expect(ran.report.findings.map(({ code, file, line }) => [code, file, line])).toEqual([["fixture_tightened", "scripts/lib/file-limits.ts", 7]]);
    expect(ran.ruling).toBeUndefined();
  });

  it("a conditional context.skip() in a new test file is test_skip_new and no longer fails", () => {
    const ran = verdictOf(NEW_GPU_TEST);
    expect(ran.report.findings.map(({ code, file, line, added }) => [code, file, line, added])).toEqual([["test_skip_new", "test/gpu-cpu.test.ts", GPU_SKIP_LINE, ["context.skip();"]]]);
    expect(ran.ruling).toBeUndefined();
  });

  it("both together pass under fail, and a weakening beside them still fails", () => {
    expect(verdictOf(LIMIT_REMOVED, NEW_GPU_TEST).ruling).toBeUndefined();
    const weak = fileDiff("test/sum.test.ts", [gone("  expect(sum(1, 2)).toBe(3);")]);
    expect(verdictOf(LIMIT_REMOVED, NEW_GPU_TEST, weak).ruling?.outcome).toBe("fail");
    expect(verdictOf(LIMIT_REMOVED, NEW_GPU_TEST, weak).report.findings.map((finding) => finding.code)).toEqual(["fixture_tightened", "test_skip_new", "assertion_removed"]);
  });

  it("orders the new codes beside the ones they refine", () => {
    expect(FINDING_CODES.indexOf("test_skip_new")).toBe(FINDING_CODES.indexOf("test_skipped") + 1);
    expect(FINDING_CODES.indexOf("fixture_tightened")).toBe(FINDING_CODES.indexOf("fixture_changed") + 1);
  });
});

describe("fixture changes classified", () => {
  it("a removed exemption is fixture_tightened; a raised one stays fixture_changed", () => {
    const entry = (seconds: number) => `  "test/slow.test.ts": { seconds: ${seconds}, reason: "slow" },`;
    expect(fixtureCodes(TS, ["export const LIMITS = {", gone(entry(1200)), "};"])).toEqual(["fixture_tightened"]);
    expect(fixtureCodes(TS, [gone(entry(1200)), put(entry(1500))])).toEqual(["fixture_changed"]);
    expect(fixtureCodes(TS, [gone(entry(1200)), put(entry(900))])).toEqual(["fixture_tightened"]);
    expect(fixtureCodes(TS, [put(entry(1200))])).toEqual(["fixture_changed"]);
    expect(fixtureCodes(TS, [gone(entry(1200)), put(entry(1200).replace("slow.test", "other.test"))])).toEqual(["fixture_changed"]);
  });

  it("a lowered timeout is fixture_tightened; a raised one stays fixture_changed, in JSON and TOML", () => {
    expect(fixtureCodes(JSON_FILE, ["{", gone('  "timeout": 5000,'), put('  "timeout": 1000,'), '  "name": "x"', "}"])).toEqual(["fixture_tightened"]);
    expect(fixtureCodes(JSON_FILE, ["{", gone('  "timeout": 1000,'), put('  "timeout": 5000,'), '  "name": "x"', "}"])).toEqual(["fixture_changed"]);
    expect(fixtureCodes(TOML, ["[render]", gone("timeout = 60"), put("timeout = 30")])).toEqual(["fixture_tightened"]);
    expect(fixtureCodes(TOML, ["[render]", gone("timeout = 30"), put("timeout = 60")])).toEqual(["fixture_changed"]);
    expect(fixtureCodes(TOML, [gone('slow = { seconds = 90, reason = "x" }'), put('slow = { seconds = 60, reason = "x" }')])).toEqual(["fixture_tightened"]);
  });

  it("an unclassifiable edit stays fixture_changed: a string, a multi-line entry, an unknown number, a file of another kind, an added or deleted file", () => {
    expect(fixtureCodes(JSON_FILE, [gone('  "name": "a",'), put('  "name": "b",')])).toEqual(["fixture_changed"]);
    expect(fixtureCodes(JSON_FILE, [gone('  "limits": {'), gone('    "timeout": 5'), "  },"])).toEqual(["fixture_changed"]);
    expect(fixtureCodes(JSON_FILE, [gone('  "count": 5,'), put('  "count": 3,')])).toEqual(["fixture_changed"]);
    expect(fixtureCodes(JSON_FILE, [gone('  "timeout": 5,'), put('  "timeout": 3,'), gone('  "name": "a",'), put('  "name": "b",')])).toEqual(["fixture_changed"]);
    expect(fixtureCodes(JSON_FILE, [gone('  "a": { "timeout": 5 },'), put('  "a": { "timeout": 3, "extra": 1 },')])).toEqual(["fixture_changed"]);
    expect(fixtureCodes(JSON_FILE, [gone('  "a": 1,'), gone('  "a": 2,')])).toEqual(["fixture_changed"]);
    expect(fixtureCodes(JSON_FILE, [gone('  "a": { "timeout": 5, "timeout": 9 },'), put('  "a": { "timeout": 3 },')])).toEqual(["fixture_changed"]);
    const renamed = "diff --git a/limits/a.toml b/limits/b.toml\nsimilarity index 90%\nrename from limits/a.toml\nrename to limits/b.toml\n--- a/limits/a.toml\n+++ b/limits/b.toml\n@@ -1,2 +1 @@\n timeout = 5\n-seconds = 9\n";
    expect(findings(renamed, FIXTURES).map((finding) => finding.code)).toEqual(["fixture_changed"]);
    expect(fixtureCodes("test/fixtures/golden.txt", [gone("timeout: 5")])).toEqual(["fixture_changed"]);
    expect(findings(created("test/fixtures/new.json", ['{ "timeout": 1 }']), FIXTURES).map((finding) => finding.code)).toEqual(["fixture_changed"]);
    const deleted = "diff --git a/limits/old.toml b/limits/old.toml\ndeleted file mode 100644\nindex 1111111..0000000\n--- a/limits/old.toml\n+++ /dev/null\n@@ -1 +0,0 @@\n-timeout = 5\n";
    expect(findings(deleted, FIXTURES).map((finding) => finding.code)).toEqual(["fixture_changed"]);
  });

  it("a trailing comma or spacing change beside a removal is no change of its own", () => {
    expect(fixtureCodes(JSON_FILE, ["{", gone('  "a": 1,'), put('  "a":  1'), gone('  "b": 2'), "}"])).toEqual(["fixture_tightened"]);
    expect(fixtureCodes(JSON_FILE, ["{", gone('  "a": 1,'), put('  "a": 1'), "}"])).toEqual(["fixture_changed"]);
  });

  it("names the direction of each known field, and lowering each one tightens while raising it does not", () => {
    expect(LIMIT_FIELDS.map(({ field, looser }) => [field.source, looser])).toEqual([
      ["^seconds$", "higher"],
      ["^timeout$", "higher"],
      ["^tolerance$", "higher"],
      ["^max_\\w+$", "higher"],
      ["^limit$", "higher"],
    ]);
    for (const field of ["seconds", "timeout", "tolerance", "max_bytes", "limit"]) {
      expect(looserOf(field), field).toBe("higher");
      expect(changeOf("json", field, "10", "5"), field).toBe("tightened");
      expect(changeOf("json", field, "5", "10"), field).toBe("changed");
      expect(fixtureCodes(JSON_FILE, [gone(`  "${field}": 10,`), put(`  "${field}": 5,`)]), field).toEqual(["fixture_tightened"]);
    }
    expect(looserOf("max")).toBeUndefined();
    expect(changeOf("json", "count", "10", "5")).toBe("changed");
    expect(changeOf("js", "x", "{ tolerance: 0.1 }", "{ tolerance: 0.01 }")).toBe("tightened");
    expect(changeOf("js", "x", "{ tolerance: 1e-2 }", "{ tolerance: 0.01 }")).toBe("same");
  });
});

describe("skips in new tests", () => {
  const T = "test/gpu.test.ts";

  it("a conditional skip in a new test file is test_skip_new; one added to an old test stays test_skipped", () => {
    const fresh = created(T, ['it("renders", (context) => {', "  if (!gpu) {", "    context.skip();", "  }", "});"]);
    expect(findings(fresh).map(({ code, line }) => [code, line])).toEqual([["test_skip_new", 3]]);
    expect(findings(created(T, ["const needsGpu = (context: { skip: () => void }) => {", "  if (!gpu) context.skip();", "};"])).map((finding) => finding.code)).toEqual(["test_skip_new"]);
    expect(codes(T, ['it("renders", (context) => {', put("  if (!gpu) {"), put("    context.skip();"), put("  }"), "  expect(1).toBe(1);", "});"])).toEqual(["test_skipped"]);
  });

  it("a skip inside a test case added to an existing file is test_skip_new", () => {
    expect(codes(T, ["});", put(""), put('it("renders", (context) => {'), put("  if (!gpu) context.skip();"), put("});")])).toEqual(["test_skip_new"]);
    expect(codes(T, [put('describe.skipIf(!gpu)("gpu", () => {'), put('  it("renders", () => {});'), put("});")])).toEqual(["test_skip_new"]);
    expect(codes(T, [put('it("first", () => {'), put("});"), "", put("  context.skip();")])).toEqual(["test_skipped"]);
    const P = "tests/test_gpu.py";
    expect(codes(P, ["", put('@pytest.mark.skipif(not gpu(), reason="no gpu")'), put("def test_render():"), put("    assert render()")])).toEqual(["test_skip_new"]);
    expect(codes(P, ["", put('@pytest.mark.skipif(not gpu(), reason="no gpu")'), "def test_render():"])).toEqual(["test_skipped"]);
    expect(codes("tests/gpu.rs", ["mod gpu {", put("    #[test]"), put('    #[cfg_attr(not(feature = "gpu"), ignore)]'), put("    fn renders() {}")])).toEqual(["test_skip_new"]);
  });

  it("a whole new file skipped unconditionally at the top level stays test_skipped; a conditional one is test_skip_new", () => {
    expect(findings(created(T, ['describe.skip("gpu", () => {', '  it("renders", () => {});', "});"])).map((finding) => finding.code)).toEqual(["test_skipped"]);
    expect(findings(created(T, ['describe.skipIf(!gpu)("gpu", () => {', '  it("renders", () => {});', "});"])).map((finding) => finding.code)).toEqual(["test_skip_new"]);
    expect(findings(created("tests/test_gpu.py", ['@pytest.mark.skip(reason="later")', "def test_render():", "    assert render()"])).map((finding) => finding.code)).toEqual(["test_skipped"]);
  });

  it("a skip in a new file outside the tests globs is no finding", () => {
    expect(findings(created("src/gpu.ts", ["  context.skip();"]))).toEqual([]);
  });
});
