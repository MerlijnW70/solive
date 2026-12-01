# Job: The judge flags a delivery that weakens the tests it is judged by (judge-diff-guard)

**Rules:**
1. When a spec asks for it, the judge reads a delivered patch before it runs anything, and finds every change that weakens a test:
   - an assertion removed or loosened;
   - a tolerance or timeout widened;
   - a test skipped, focused away or deleted;
   - a pinned fixture changed.
2. The findings are part of the verdict on every route, in the same order, so two judges of the same work report the same findings.
3. A finding fails the work only when the spec says so. Otherwise the work keeps the outcome of its check, and the findings are reported beside it.
4. Parsing the patch runs no delivered code. A patch the judge cannot read under a block that requires one fails the work; the judge itself failing to read it is infra.
5. Every exit code and message matches the exit-code table in `docs/judge.md`.

Today:
- **The outcome depends only on exit codes and case answers.** `combine`, `containerOutcome` and `caseOutcome` in `packages/cli/src/verdict-model.ts` never look at what the work changed. A worker whose patch deletes the failing assertion, adds `.skip`, or widens a tolerance until the check passes is paid like honest work.
- **Spec rules against weakening are prose.** Specs say "do not weaken any assertion or raise any timeout", but nothing checks it. Only a `judge-review` reviewer (`reviewGate` in `packages/cli/src/review.ts`) can catch it, and only by reading the patch by hand.
- **A known failure mode.** A large AI-assisted port recently found more than 100 weakened assertions in tests that still passed. A test suite that is green after the change proves little if the change edited the suite.

## Build

1. **A `judge-diff` block.** A sibling of `judge-run` and `judge-cases`, parsed and refused the same way as `RUN_FIELDS` in `packages/client/src/run-block.ts` and `readReviewBlock` in `packages/cli/src/review-block.ts`. Fields:
   - `tests`: globs that name test files;
   - `fixtures`: globs of files the work must not change;
   - `allow`: globs where removals are intended;
   - `on_weakening`: `"report"` or `"fail"`.

   The artifact is then a `git format-patch` file, or a directory holding exactly one. `solive_get_spec`, `intent-engine spec`, the escrow and seal tools show the block or refuse a bad one before anything is sent, as they do for `judge-run`.
2. **A patch reader.** It reads unified diffs as `git format-patch` writes them: renames, mode changes, binary markers, `\ No newline` and multiple commits. It never runs or applies them. Bound its time and memory, and refuse more than a stated size as a fail of the work with a reason.
3. **Weakening rules,** each with a stable code. For JavaScript and TypeScript (vitest, jest, node:test), Rust and Python (pytest, unittest) at least:
   - **`assertion_removed`:** an assertion line removed from a test file and not replaced by an equal or stricter one in the same hunk;
   - **`tolerance_widened`:** a numeric argument of a tolerance or closeness call made looser, such as `toBeCloseTo` digits lowered, `approx` or `rel`/`abs` raised, or `assert!((a - b).abs() < eps)` with eps raised;
   - **`timeout_raised`:** a test or suite timeout raised;
   - **`test_skipped`:** `.skip`, `xit`, `xdescribe`, `#[ignore]`, `@pytest.mark.skip`, `skipIf` or `todo` added; or `.only` added, which skips the rest;
   - **`test_deleted`:** a test file deleted, or a test case's whole body removed;
   - **`expectation_changed`:** an expected literal in an assertion changed, reported as information, never as a fail by itself;
   - **`fixture_changed`:** a file matching `fixtures` changed.

   Name every rule's exact pattern in code, with tests; no rule matches on prose.
4. **Verdict and receipt.**
   - The findings (code, file, line, the removed and added lines, capped) go into the verdict JSON on every route: `judge`, `judge --watch`, `solive_wallet_judge_work` and a committee member's `judge`.
   - Under `"fail"`, any finding outside `allow`, other than `expectation_changed`, gives fail with a reason naming the first finding, decided in `verdict-model.ts`, before the check runs.
   - Add the outcome to the outcome table in `docs/maintainers/judge-internals.md`, and the exit code and message to `docs/judge.md`.
5. **Docs.** A section in `docs/judge.md`, "Guard the tests", shows the block, each finding code, and how a hirer chooses report or fail.

## Tests

- **Each rule:** a patch that triggers it and a near-miss that must not, in each language: a renamed assertion, an assertion moved within the hunk, a tolerance tightened, a timeout lowered, a skip removed.
- **Patch reader:**
  - renames, binary files, a file with no trailing newline, two commits in one patch;
  - a malformed patch gives fail under a block that requires one, and infra when the reader itself throws;
  - an over-size patch gives fail with its reason.
- **Routes:** the same patch gives byte-identical findings through `judge` and `solive_wallet_judge_work`, and through a committee member.
- **Policy:**
  - `"report"` keeps the check's outcome;
  - `"fail"` fails on a finding;
  - a finding inside `allow` does not fail;
  - `expectation_changed` alone never fails.
- **Refusals:** an unknown field, a bad glob, a second block or a bad `on_weakening` are refused by `judge` and by the escrow tools.
- **Mutants:** removing each rule, and the fail decision, fails a test.
- The existing suites of every package you change still pass. Do not weaken any assertion or raise any timeout. This job's own patch must pass its own guard under `"fail"`; show that run.

## Rules

- Follow `CONTRIBUTING.md`: no code comments, nothing bypassed, files under about 500 lines. Use `performance.now()` for any new wait.
- No program change. No change to a money rule.
- Rebase onto the latest local `main` of `F:\solive` right before delivering, and name the base commit.
- Never write to the shared git config, never export `GIT_DIR` or `GIT_WORK_TREE` around test runs, and never add a `Signed-off-by` line.
- Run the full test suite of each package you change, plus typecheck, lint and the docs checks.
- The machine is shared with other jobs. Run only the suites of the packages you change, one at a time.

## Report

- For each Build item: what changed, where, and the test that covers it.
- Every weakening rule with its exact pattern, and the near-misses it was tested against.
- The guard's findings on this job's own patch.
- **Same defect elsewhere:** `path:line — why`.

## Acceptance

1. `bash scripts/ci.sh` passes with the patch applied to `main` at the commit the delivery names.
2. A review confirms rules 1 to 5 on every route, and that a weakening patch is caught under `"fail"` while an honest patch is not.

## Deliver

One `git format-patch` file plus the report. Announce its sha256 to the judge.
