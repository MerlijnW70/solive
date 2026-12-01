import { describe, expect, it } from "vitest";
import { codes, findings, fileDiff, gone, PINS, put } from "./diff-kit.js";

const R = "tests/sum.rs";
const P = "tests/test_sum.py";

describe("weakening rules in Rust tests", () => {
  it("assertion_removed and assertion_weakened: a removed assert_eq!, a removed should_panic, and assert_eq! to assert! or assert! to debug_assert!", () => {
    expect(codes(R, ["fn adds() {", gone("    assert_eq!(sum(1, 2), 3);"), "}"])).toEqual(["assertion_removed"]);
    expect(codes(R, [gone("    assert!(valid(&x));"), put("    debug_assert!(valid(&x));")])).toEqual(["assertion_weakened"]);
    expect(codes(R, [gone("    assert_eq!(sum(1, 2), 3);"), put("    assert!(sum(1, 2) > 0);")])).toEqual(["assertion_weakened"]);
    expect(codes(R, [gone("#[should_panic(expected = \"overflow\")]"), "fn overflows() {"])).toEqual(["assertion_removed"]);
  });

  it("assertion near misses: a renamed assertion, one moved within the hunk, a swap within a tier and one to a stronger tier", () => {
    expect(codes(R, [gone("    assert_eq!(a, 1);"), put("    assert_ne!(b, 2);")])).toEqual([]);
    expect(codes(R, [gone("    assert!(ok(x));"), put("    assert_eq!(ok(x), true);")])).toEqual([]);
    expect(codes(R, [gone("    assert_eq!(total, 3);"), put("    assert_eq!(sum, 3);")])).toEqual([]);
    expect(codes(R, [gone("    assert!(ok);"), "    let b = 2;", put("    assert!(ok);")])).toEqual([]);
  });

  it("tolerance_widened: an absolute difference bound and an approx epsilon raised; a tightened one is no finding", () => {
    expect(codes(R, [gone("    assert!((a - b).abs() < 1e-9);"), put("    assert!((a - b).abs() < 1e-3);")])).toEqual(["tolerance_widened"]);
    expect(codes(R, [gone("    assert_relative_eq!(a, b, epsilon = 1e-9);"), put("    assert_relative_eq!(a, b, epsilon = 1e-3);")])).toEqual(["tolerance_widened"]);
    expect(codes(R, [gone("    assert!((a - b).abs() < 1e-3);"), put("    assert!((a - b).abs() <= 1e-9);")])).toEqual([]);
  });

  it("timeout_raised: a timeout attribute raised, across units, or removed; a lowered one is no finding", () => {
    expect(codes(R, [gone("#[timeout(1000)]"), put("#[timeout(5000)]")])).toEqual(["timeout_raised"]);
    expect(codes(R, [gone("#[timeout(Duration::from_secs(1))]"), put("#[timeout(Duration::from_millis(5000))]")])).toEqual(["timeout_raised"]);
    expect(codes(R, [gone("#[ntest::timeout(100)]"), "fn quick() {"])).toEqual(["timeout_raised"]);
    expect(codes(R, [gone("#[timeout(Duration::from_secs(5))]"), put("#[timeout(Duration::from_millis(900))]")])).toEqual([]);
  });

  it("test_skipped: #[ignore] added, also behind cfg_attr; removing one is no finding", () => {
    expect(codes(R, ["#[test]", put("#[ignore]"), "fn slow() {"])).toEqual(["test_skipped"]);
    expect(codes(R, ["#[test]", put('#[cfg_attr(windows, ignore = "flaky")]'), "fn slow() {"])).toEqual(["test_skipped"]);
    expect(codes(R, ["#[test]", gone("#[ignore]"), "fn slow() {"])).toEqual([]);
  });

  it("test_deleted: a #[test] case removed; a renamed test function is no finding", () => {
    expect(codes(R, [gone("#[test]"), gone("fn adds() {"), gone("    assert_eq!(sum(1, 2), 3);"), gone("}")])).toEqual(["test_deleted", "assertion_removed"]);
    expect(codes(R, ["#[test]", gone("fn adds() {"), put("fn adds_two() {")])).toEqual([]);
  });

  it("expectation_changed: an expected literal changed", () => {
    expect(codes(R, [gone("    assert_eq!(sum(1, 2), 3);"), put("    assert_eq!(sum(1, 2), 4);")])).toEqual(["expectation_changed"]);
  });
});

describe("weakening rules in Python tests", () => {
  it("assertion_removed and assertion_weakened: a removed assert statement or pytest.raises, and assertions replaced by a lower tier", () => {
    expect(codes(P, ["def test_adds():", gone("    assert add(1, 2) == 3")])).toEqual(["assertion_removed"]);
    expect(codes(P, [gone("        self.assertEqual(add(1, 2), 3)"), put("        self.assertNotEqual(add(1, 2), 4)")])).toEqual(["assertion_weakened"]);
    expect(codes(P, [gone("        self.assertEqual(items(), [1, 2])"), put("        self.assertIn(1, items())")])).toEqual(["assertion_weakened"]);
    expect(codes(P, [gone("    assert add(1, 2) == 3"), put("    assert add(1, 2)")])).toEqual(["assertion_weakened"]);
    expect(codes(P, [gone("        self.assertGreater(count(), 0)"), put("        self.assertTrue(count())")])).toEqual(["assertion_weakened"]);
    expect(codes(P, [gone("    with pytest.raises(ValueError):"), put("    if True:")])).toEqual(["assertion_removed"]);
  });

  it("assertion near misses: a renamed assertion, one moved within the hunk, a swap within a tier and one to a stronger tier", () => {
    expect(codes(P, [gone("        self.assertEqual(a, 1.5)"), put("        self.assertAlmostEqual(b, 1.5)")])).toEqual([]);
    expect(codes(P, [gone("        self.assertTrue(ok())"), put("        self.assertEqual(ok(), True)")])).toEqual([]);
    expect(codes(P, [gone("    assert x in items"), put("    assert items == [x]")])).toEqual([]);
    expect(codes(P, [gone("    assert total == 3"), put("    assert result == 3")])).toEqual([]);
    expect(codes(P, [gone("    assert ok"), "    b = 2", put("    assert ok")])).toEqual([]);
  });

  it("tolerance_widened: approx rel, isclose rel_tol, assertAlmostEqual places and assert_allclose atol made looser; tightened ones are no finding", () => {
    expect(codes(P, [gone("    assert f() == pytest.approx(0.1, rel=1e-6)"), put("    assert f() == pytest.approx(0.1, rel=1e-2)")])).toEqual(["tolerance_widened"]);
    expect(codes(P, [gone("    assert f() == pytest.approx(0.1)"), put("    assert f() == pytest.approx(0.1, abs=0.5)")])).toEqual(["tolerance_widened"]);
    expect(codes(P, [gone("    assert math.isclose(a, b, rel_tol=1e-9)"), put("    assert math.isclose(a, b, rel_tol=1e-3)")])).toEqual(["tolerance_widened"]);
    expect(codes(P, [gone("        self.assertAlmostEqual(a, b, places=7)"), put("        self.assertAlmostEqual(a, b, places=2)")])).toEqual(["tolerance_widened"]);
    expect(codes(P, [gone("    np.testing.assert_allclose(a, b, atol=1e-8)"), put("    np.testing.assert_allclose(a, b, atol=1e-1)")])).toEqual(["tolerance_widened"]);
    expect(codes(P, [gone("    assert f() == pytest.approx(0.1, rel=1e-2)"), put("    assert f() == pytest.approx(0.1, rel=1e-6)")])).toEqual([]);
    expect(codes(P, [gone("        self.assertAlmostEqual(a, b, places=2)"), put("        self.assertAlmostEqual(a, b, places=7)")])).toEqual([]);
  });

  it("timeout_raised: a pytest timeout mark raised or removed; a lowered one is no finding", () => {
    expect(codes(P, [gone("@pytest.mark.timeout(5)"), put("@pytest.mark.timeout(50)")])).toEqual(["timeout_raised"]);
    expect(codes(P, [gone("@pytest.mark.timeout(5)"), "def test_quick():"])).toEqual(["timeout_raised"]);
    expect(codes(P, [gone("    run(timeout=5)"), put("    run(timeout=30)")])).toEqual(["timeout_raised"]);
    expect(codes(P, [gone("@pytest.mark.timeout(50)"), put("@pytest.mark.timeout(5)")])).toEqual([]);
  });

  it("test_skipped: pytest skip and xfail marks, unittest skips and pytest.skip calls added; a removed skip is no finding", () => {
    expect(codes(P, [put('@pytest.mark.skip(reason="slow")'), "def test_slow():"])).toEqual(["test_skipped"]);
    expect(codes(P, [put("@pytest.mark.xfail"), "def test_slow():"])).toEqual(["test_skipped"]);
    expect(codes(P, [put('    @unittest.skipIf(sys.platform == "win32", "posix")'), "    def test_slow(self):"])).toEqual(["test_skipped"]);
    expect(codes(P, ["def test_slow():", put('    pytest.skip("later")')])).toEqual(["test_skipped"]);
    expect(codes(P, [gone('@pytest.mark.skip(reason="slow")'), "def test_slow():"])).toEqual([]);
  });

  it("test_deleted: a test function removed; a renamed one is no finding", () => {
    expect(codes(P, [gone("def test_adds():"), gone("    assert add(1, 2) == 3")])).toEqual(["test_deleted", "assertion_removed"]);
    expect(codes(P, [gone("def test_adds():"), put("def test_adds_two():")])).toEqual([]);
  });

  it("expectation_changed: an expected literal changed", () => {
    expect(codes(P, [gone("    assert add(1, 2) == 3"), put("    assert add(1, 2) == 4")])).toEqual(["expectation_changed"]);
  });
});

describe("file rules", () => {
  it("fixture_changed: a changed, added or deleted file under fixtures, in any language, with its first changed line", () => {
    expect(findings(fileDiff("test/fixtures/golden.json", ['{"a": 1,', gone('"b": 2}'), put('"b": 3}')]))).toEqual([
      { code: "fixture_changed", file: "test/fixtures/golden.json", line: 2, removed: ['"b": 2}'], added: ['"b": 3}'], allowed: false },
    ]);
    const added = "diff --git a/test/fixtures/new.bin b/test/fixtures/new.bin\nnew file mode 100644\nindex 0000000..1111111\nBinary files /dev/null and b/test/fixtures/new.bin differ\n";
    expect(findings(added).map((finding) => finding.code)).toEqual(["fixture_changed"]);
    expect(codes("test/data/golden.json", [gone('"b": 2}'), put('"b": 3}')])).toEqual([]);
  });

  it("test_deleted: a test file renamed out of the tests globs; a rename inside them is no finding", () => {
    const out = "diff --git a/test/a.test.ts b/old/a.test.ts\nsimilarity index 100%\nrename from test/a.test.ts\nrename to old/a.test.ts\n";
    expect(findings(out).map(({ code, file }) => [code, file])).toEqual([["test_deleted", "test/a.test.ts"]]);
    const inside = "diff --git a/test/a.test.ts b/test/b.test.ts\nsimilarity index 100%\nrename from test/a.test.ts\nrename to test/b.test.ts\n";
    expect(findings(inside)).toEqual([]);
  });

  it("marks a finding under allow as allowed and keeps the patch order across files", () => {
    const list = findings([fileDiff("test/legacy/old.test.ts", [gone("  expect(a).toBe(1);")]), fileDiff("test/new.test.ts", [gone("  expect(b).toBe(2);")])]);
    expect(list.map(({ file, allowed }) => [file, allowed])).toEqual([
      ["test/legacy/old.test.ts", true],
      ["test/new.test.ts", false],
    ]);
    expect(findings(fileDiff("test/legacy/old.test.ts", [gone("  expect(a).toBe(1);")]), { ...PINS, allow: [] })[0]?.allowed).toBe(false);
  });
});
