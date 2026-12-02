# Job: The test guard tells tightening from weakening (judge-diff-guard-2)

**Rules:**
1. The guard fails work only for changes that make its tests easier to pass. A change that makes them stricter, or adds new checks, never fails work.
2. Every finding still goes into the verdict, with its classification, so a human can see what changed.

Today `packages/cli/src/diff-guard.ts` and its rules fail two honest changes. Both came from a real delivery: a test-health job whose own spec asked for both changes.
- **`fixture_changed` on a removed limit.** The patch removed a raised time-limit exemption from a pinned limits file: `"test/prop-families.test.ts": { seconds: 1200, reason: ... },` was deleted because the test got fast enough to meet the default. Removing an exemption tightens the suite, but any change to a `fixtures` file outside `allow` fails.
- **`test_skipped` in a new test.** The patch added a new test file that calls `context.skip()` when no GPU is present, as the spec required ("skips visibly without one"). A conditional skip inside a test the patch adds removes no existing coverage, but the guard treats it like `.skip` on an existing test.

## Build

1. **Fixture changes classified.**
   - In a `fixtures` file, compare removed and added entries by key where the file is a key-value table: JSON objects, JS or TS object literals, and TOML.
   - An entry removed outright, or a numeric limit lowered (a timeout, seconds, a tolerance or a count budget), is `fixture_tightened`, reported but never a fail.
   - An entry added, a number raised, or a change the reader cannot classify stays `fixture_changed`, and fails under `"fail"` unless it is allowed.
   - The direction of each known field (`seconds`, `timeout`, `tolerance`, `max_*`, `limit`) is named in code, with tests.
2. **Skips in new tests.**
   - A skip added inside a test file the patch creates, or inside a test case the patch adds to an existing file, is `test_skip_new`: reported, never a fail.
   - A skip added to a test case that existed before the patch stays `test_skipped`.
   - Unconditional skips of a whole new file (`describe.skip` at the top level of a new file) stay `test_skipped`, because they add a test that never runs.
3. **Verdict.** The new codes appear in the verdict on every route in the same order, and in `docs/judge.md` next to the other codes.

## Tests

- Each new classification: a patch that triggers it and a near-miss that must stay a fail:
  - a removed exemption against a raised one;
  - a lowered timeout against a raised one;
  - an unclassifiable edit;
  - a conditional skip in a new test against one added to an old test;
  - a whole new file skipped unconditionally.
- **Regression:** the two real findings above (reproduce them as fixtures) no longer fail, and every existing guard test still passes.
- **Mutants:** removing each new rule or classification fails a test.
- This job's own patch passes its own guard under `"fail"`; show that run.

## Rules

- Follow `CONTRIBUTING.md`: no code comments, nothing bypassed, files under about 500 lines.
- No program change. No change to a money rule.
- Rebase onto the latest local `main` of `F:\solive` right before delivering, and name the base commit.
- Never write to the shared git config, never export `GIT_DIR` or `GIT_WORK_TREE` around test runs, and never add a `Signed-off-by` line.
- Run the full test suite of the cli package, plus typecheck, lint and the docs checks.
- The machine is shared with other jobs. Run only the suites of the packages you change, one at a time.

## Report

- For each Build item: what changed, where, and the test that covers it.
- The guard's findings on this job's own patch.

## Acceptance

1. `bash scripts/ci.sh` passes with the patch applied to `main` at the commit the delivery names.
