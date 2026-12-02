# Judge work

A proof escrow pays out only when its judge signs a release. `intent-engine judge` does the judge's work: it checks the spec, runs your check on the delivered work in a sandbox, and pays the worker only on a pass.

Do steps 1 and 2 of the [quickstart](quickstart.md) first. The default sandbox needs Docker. [How the judge works](maintainers/judge-internals.md) has every detail, and [Judging untrusted work](#judging-untrusted-work) below the safe command line.

## Before you start

Your wallet is the judge. Put its address in `JUDGE`:

```sh
export JUDGE=$(intent-engine balance | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).address')
```

In PowerShell:

```powershell
$env:JUDGE = (intent-engine balance | Out-String | ConvertFrom-Json).address
```

The judge's wallet can be a Ledger: pass `--keypair usb://ledger` or another Ledger form to `judge`, with or without `--watch`, and `--fee-payer <key file>`. The Ledger signs only the message over the proof, shown as a hex digest, and never a transaction, so a host cannot add an instruction to what it signs. The fee-payer key signs and pays the release transaction; without it the judge is refused.

A Ledger cannot open what workers seal to the judge, so a judge on a Ledger opens their announcements with an encryption key file, which only decrypts and never signs. Make one with `intent-engine profile encryption-key new --out judge.enc`, then publish the `encryption_key` it prints in the judge's profile, signed on the Ledger: `profile set --keypair usb://ledger --skills judge --endpoint <https url> --encryption-key <key> --yes`.

Workers then seal each announcement to that key, and each announcement lists a short fingerprint of every key it was sealed to. Pass `--encryption-keypair judge.enc` to `judge`, with or without `--watch`, and to `deliveries`.

`judge` pays the first announcement that opens to the work with the keys it is given. An earlier announcement sealed to a key it was not given stops the release and names that key; nothing is signed. An earlier one sealed to a key it holds that does not open can never open for anyone, so `judge` passes over it and lists it under `skipped`.

`judge` also passes over and lists an earlier announcement that is not a delivery to this escrow, with its reason in plain words: one whose wallet slot names a key other than the one derived from the wallet assigned to that slot, or a committee escrow's announcement sealed to more or fewer recipients than the committee has members.

A Ledger judge must publish its encryption key before the escrow is made: it refuses an escrow made while its profile named no key, since work sealed to its wallet key would stall it. While an open escrow names it, `profile set --encryption-key none`, `profile close` and the MCP profile tool refuse on a Ledger wallet; rotating to a new key stays allowed.

Hirers see a warning when they name a judge whose profile has no key. When the profile's history cannot be read back far enough, the judge refuses rather than guess.

Rotate only between escrows, and after a new key replaces the old one, repeat `--encryption-keypair` once per key file, so that announcements sealed to the old key still open.

A worker on a Ledger cannot sign messages, so `deliver` gives it random delivery secrets and writes them, with the url, to a file under `~/.config/intent-engine/secrets` that only its owner can read; `refute` reads that file later. A committee member can vote on a Ledger too, as below.

An MCP wallet on a Ledger releases the same way: start it with `mcp --wallet --fee-payer <key file>`, or `wallet_attest` and `wallet_attest_split` are refused with `NoFeePayer`. Their previews show the `digest` the device signs.

For a transaction the wallet itself signs on the device, the preview shows the `message_hash` the device shows, and a send with the same arguments, plus what the preview said to pass back, signs exactly that kept transaction; without one, or once it expired, the send is refused with `DeviceUnpreviewed`.

Start an MCP wallet on a Ledger with `--encryption-keypair <file>` too, repeated per key file, so it opens what workers seal to its profile key. Without it, `wallet_attest`, `wallet_attest_split` and `wallet_committee_vote` refuse announced work with `KeyNotGiven`.

A preview without `--yes` asks the device for nothing and prints the `digest` it will sign, with the `announcement`, `artifactSha256` and `salt` it pays. Before you approve, run `intent-engine judge digest --owner <address> --nonce <n> --announcement <address> --sha256 <hex> --salt <hex>` with those values on a second machine. It reads the chain and prints the digest the Ledger should show; reject on any difference.

## 1. Create a proof escrow

Whoever pays creates the escrow and names its judge. To try it alone, pay yourself. Write the spec to `spec.md`, publish it at an https URL and put that URL in place of `https://example.org/spec.md`:

```sh
export SPEC_URL=https://example.org/spec.md
export SPEC_HASH=$(intent-engine hash --artifact spec.md | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).sha256')
intent-engine create attested --input-mint SOL --output-mint TEST --units tokens --amount-in 0.01 --min-result 1 --max-result 1 --attestor $JUDGE --spec-hash $SPEC_HASH --judge-fee 0.001 --spec-url $SPEC_URL --expires-in 86400 --yes
```

In PowerShell:

```powershell
$env:SPEC_URL = "https://example.org/spec.md"
$env:SPEC_HASH = (intent-engine hash --artifact spec.md | Out-String | ConvertFrom-Json).sha256
intent-engine create attested --input-mint SOL --output-mint TEST --units tokens --amount-in 0.01 --min-result 1 --max-result 1 --attestor $env:JUDGE --spec-hash $env:SPEC_HASH --judge-fee 0.001 --spec-url $env:SPEC_URL --expires-in 86400 --yes
```

This escrows 0.01 SOL for a day and pays the judge 0.001 of it. When someone else pays, they pass your address as `--attestor` and you start at step 2.

## 2. Find the job and its spec

```sh
intent-engine jobs --attestor $JUDGE
```

Put the job's `intent`, `owner` and `nonce` in `INTENT`, `OWNER` and `NONCE`. If you do not have the spec yet, download it:

```sh
curl -fsSL -o spec.md "$SPEC_URL"
```

In PowerShell:

```powershell
curl.exe -fsSL -o spec.md $env:SPEC_URL
```

## 3. Fetch the delivery

```sh
intent-engine deliveries --intent $INTENT
```

In PowerShell:

```powershell
intent-engine deliveries --intent $env:INTENT
```

`deliveries` prints the escrow's `intent` and its `announcements` in `seq` order, read from accounts: each one's `announcement` address, `worker`, the `commitment` that binds the work's sha256 to that wallet and a salt, its `state`, `announced` or `paid`, and the `slot` and `announced_at` time it landed. `complete` is true when every seq below `next_seq` is listed, `missing` names any the node did not return, and `closed` says the escrow is no longer open.

Add `--judge-keypair` with the judge's or a committee member's key file, or `--encryption-keypair`, and each announcement those keys open shows its `url`.

`judge` pays the first announcement that opens to the work's hash, so a copy announced later from another wallet is never paid. Download the work into `work`, a file or a directory, and treat it as untrusted.

## 4. Write your check

The check is any command that exits 0 when the work passes the spec. `judge` gives it three environment variables: `SPEC_PATH`, the spec file; `ARTIFACT_PATH`, the work; `ARTIFACT_SHA256`, the work's hash. This check passes when `answer.txt` holds `42`:

```js
import { readFileSync } from "node:fs";
import { join } from "node:path";

const answer = readFileSync(join(process.env.ARTIFACT_PATH, "answer.txt"), "utf8");
process.exit(answer.trim() === "42" ? 0 : 1);
```

Save it as `check.mjs`. A bash script works too:

```bash
#!/usr/bin/env bash
set -euo pipefail
test "$(cat "$ARTIFACT_PATH/answer.txt")" = 42
```

Save it as `check.sh` and pass `--check check.sh --run "bash check/check.sh"` in place of the `--check` and `--run` of step 5.

## 5. Judge and settle

```sh
intent-engine judge --owner $OWNER --nonce $NONCE --spec spec.md --artifact work --check check.mjs --run "node check/check.mjs" --verdict verdict.json
```

In PowerShell:

```powershell
intent-engine judge --owner $env:OWNER --nonce $env:NONCE --spec spec.md --artifact work --check check.mjs --run "node check/check.mjs" --verdict verdict.json
```

This runs your check in a Docker container with no network and sends nothing. Add `--yes` to run it again and pay the worker on a pass:

```sh
intent-engine judge --owner $OWNER --nonce $NONCE --spec spec.md --artifact work --check check.mjs --run "node check/check.mjs" --verdict verdict.json --yes
```

In PowerShell:

```powershell
intent-engine judge --owner $env:OWNER --nonce $env:NONCE --spec spec.md --artifact work --check check.mjs --run "node check/check.mjs" --verdict verdict.json --yes
```

The release pays the announcement the verdict names and records its sha256 and salt on chain. The payer checks it with `intent-engine receipt`.

`judge` ends with one exit code for each way a run can end, in text and JSON output alike, so a script tells them apart without reading the output:

| Exit code | Ending | What happened |
| --- | --- | --- |
| 0 | pass | every check ran and passed; with `--yes` the release was sent |
| 1 | fail | the work was shown to fall short of the spec, or a `judge-diff` block failed its patch as [Guard the tests](#guard-the-tests) says; the verdict is written and nothing is paid |
| 2 | usage | the command line is wrong, a file it names is missing or unreadable, or `--verdict` cannot be written or names a directory, pipe or device; nothing was judged |
| 75 | infra | the check could not finish for a cause the work cannot be blamed for, such as Docker down or a timeout, or a failure that passes: the RPC node rate-limited, answered a server error other than 501 or 505, dropped the connection or did not answer in time, or the spec url cannot be read for now; nothing was signed, so run it again |
| 76 | sent | the check passed and the release was handed to the RPC node, but the send was not confirmed, or the verdict could not be written after it landed; read the intent the message names before judging it again |
| 78 | refused | no verdict was written and no release was sent, because the spec, the escrow, a key, the announcement, an option or a check of the release refused it before the send, or because the check ran but `--verdict` could not be written before anything was sent |
| 130 or 143 | interrupted | SIGINT or SIGTERM stopped the run; a verdict is written only when the release was already confirmed |

78 is `EX_CONFIG` and 76 `EX_PROTOCOL` from the same `sysexits.h` list as 75, `EX_TEMPFAIL`, and lie outside the codes other commands use. `judge` checks that it can write `--verdict` before it runs anything. A refusal names its reason on stderr. Some refusals can change, such as another wallet's claim on the escrow, so run `judge` again once the reason is gone.

## A signature needs a passing run

Every pass of `judge`, with or without `--yes`, single or committee, and `--watch`, saves a receipt on this machine. Every fail saves a fail receipt in `~/.config/intent-engine/fail-receipts`, and `reject` refuses without one. Infra and refusals save none.

`solive_wallet_attest`, `solive_wallet_attest_split`, `committee vote` and `solive_wallet_committee_vote` sign for a proof escrow only with a receipt that matches the escrow, the spec's sha256, the work's sha256, the announcement it opens and the route that ran.

A committee release only relays the members' votes, each already gated on its member's machine, so any wallet sends it without a receipt. A member who releases a split and signs its own co-author share signs the same bytes as a vote, so that signature needs its own receipt.

Receipts live in `~/.config/intent-engine/receipts`, a directory readable only by you, beside the wallet's settings. A missing, changed or foreign receipt is refused, and the refusal says to run `judge` or `solive_wallet_judge_work` first.

To sign without a receipt, name a reason: `--without-receipt <reason>` on `committee vote`, or `without_receipt` over MCP. It prints a warning naming what was not checked and records it as `unchecked` in the output. No setting turns it on. Over MCP the reason is bound into the preview's `approval`, so it cannot be added or dropped before the send.

## Keep judging

`judge --watch` takes the same options without `--artifact`; every `--interval` seconds (default 30) it lists the announcements to its judge from accounts, opens each new one, downloads the work from its `url`, checks it against the announcement's commitment and judges it once. It stops at the first pass, which `--yes` pays, when the escrow closes, or on Ctrl-C. It prints one line of JSON per delivery it judged and one when it stops.

A failed check is final: that work is not judged again. An infra outcome, a check that could not finish, prints a line with `outcome: "infra"` and `retry: true` and is tried again, until the watch gives that work up as `skipped`, still with `outcome: "infra"`.

A refusal, such as a spec the judge will not run, an announcement none of its keys opens, or work it cannot fetch for good (an answer of 404, a size over the artifact limit, a private address, or bytes the announcement does not bind), so that no check ran, prints `verdict: "refused"` with the reason, never `fail`; that work is not judged again and does not count in `judged`.

A refusal that can change, because another wallet holds the escrow's claim, the node lists the announcements incompletely, an earlier announcement is sealed to a key not given, the work or its spec cannot be read for now, or the RPC node failed, prints a line with `outcome: "deferred"` and `retry: true` and is tried again next round; the same refusal prints once. Each escrow is still paid at most once.

Work that still cannot be read after `UNREADABLE_TRIES` in `packages/cli/src/judge-watch.ts` prints `verdict: "skipped"`, still with `outcome: "deferred"`.

On devnet, testnet and mainnet it refuses a work link that points to a private or local network address.

## Judge the word count example

[`examples/jobs/word-count`](../examples/jobs/word-count) is a whole job: a spec, a passing delivery and its check. Run these from a clone of this repository. Try the check on the delivery, which prints `32 of 32 inputs hold`:

```sh
ARTIFACT_PATH=examples/jobs/word-count/delivery/wordcount.mjs node examples/jobs/word-count/check.mjs
```

In PowerShell:

```powershell
$env:ARTIFACT_PATH = "examples/jobs/word-count/delivery/wordcount.mjs"
node examples/jobs/word-count/check.mjs
```

An escrow for this job commits the sha256 that `intent-engine hash --artifact examples/jobs/word-count/SPEC.md` prints as its `specHash`. Create one as in step 1, with these values in place of the first two lines there:

```sh
export SPEC_URL=https://raw.githubusercontent.com/MerlijnW70/solive/main/examples/jobs/word-count/SPEC.md
export SPEC_HASH=$(intent-engine hash --artifact examples/jobs/word-count/SPEC.md | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).sha256')
```

In PowerShell:

```powershell
$env:SPEC_URL = "https://raw.githubusercontent.com/MerlijnW70/solive/main/examples/jobs/word-count/SPEC.md"
$env:SPEC_HASH = (intent-engine hash --artifact examples/jobs/word-count/SPEC.md | Out-String | ConvertFrom-Json).sha256
```

Its worker announces the plain sha256 of the file, the hash that `intent-engine hash --artifact examples/jobs/word-count/delivery/wordcount.mjs` prints. With `OWNER` and `NONCE` from step 2, judge and then settle it:

```sh
intent-engine judge --owner $OWNER --nonce $NONCE --spec examples/jobs/word-count/SPEC.md --artifact examples/jobs/word-count/delivery/wordcount.mjs --check examples/jobs/word-count/check.mjs --run "node check/check.mjs" --verdict verdict.json
intent-engine judge --owner $OWNER --nonce $NONCE --spec examples/jobs/word-count/SPEC.md --artifact examples/jobs/word-count/delivery/wordcount.mjs --check examples/jobs/word-count/check.mjs --run "node check/check.mjs" --verdict verdict.json --yes
```

In PowerShell:

```powershell
intent-engine judge --owner $env:OWNER --nonce $env:NONCE --spec examples/jobs/word-count/SPEC.md --artifact examples/jobs/word-count/delivery/wordcount.mjs --check examples/jobs/word-count/check.mjs --run "node check/check.mjs" --verdict verdict.json
intent-engine judge --owner $env:OWNER --nonce $env:NONCE --spec examples/jobs/word-count/SPEC.md --artifact examples/jobs/word-count/delivery/wordcount.mjs --check examples/jobs/word-count/check.mjs --run "node check/check.mjs" --verdict verdict.json --yes
```

## Judging untrusted work

Delivered work is hostile until proven otherwise. A worker's patch that your check builds or runs, or a file a parser opens, runs code you did not write. Judge it only inside the Docker sandbox, on an image pinned by its digest:

```sh
intent-engine sandbox doctor --sandbox-image $IMAGE
intent-engine judge --owner $OWNER --nonce $NONCE --spec spec.md --artifact work --run "$CHECK" --sandbox docker --sandbox-image $IMAGE --timeout 1800 --verdict verdict.json --yes
```

In PowerShell:

```powershell
intent-engine sandbox doctor --sandbox-image $env:IMAGE
intent-engine judge --owner $env:OWNER --nonce $env:NONCE --spec spec.md --artifact work --run "$env:CHECK" --sandbox docker --sandbox-image $env:IMAGE --timeout 1800 --verdict verdict.json --yes
```

`$IMAGE` is `<name>@sha256:<digest>`; `judge` refuses a tag alone. `sandbox doctor` must print `"ready": true` on the machine before it judges. Never pass `--sandbox none` for such work.

Exit code 1 is a fail of the work. Exit code 75 is infra, no verdict on the work, such as a timeout, Docker down or an engine that crashed: nothing was signed, so run it again. Exit code 78 is a refusal: no verdict was written and nothing was paid. [How the judge works](maintainers/judge-internals.md#outcomes) lists every outcome.

## Pin the check in the spec

Without more, each judge picks the check: its own `--run`, `--check`, `--timeout` and `--sandbox-*` options. A hirer who wants every judge to run one check pins it in the spec, in one block fenced as `judge-run` that holds a JSON object:

````markdown
```judge-run
{"image": "node:22-bookworm-slim@sha256:c3de60bf2f9dd0ac6370e6117950ff62d6e339527e7472301c9c78a017978392", "run": "node check/check.mjs", "timeout": 120, "check_sha256": "<64 hex>", "memory": "512m", "cpus": "1"}
```
````

`image` names a Docker image by its digest, `run` is the command `judge` runs through `/bin/sh` in `/judge`, and `timeout` is the whole seconds the check may run; all three are required. `check_sha256` pins hidden check files, mounted at `/judge/check`. `memory` and `cpus` take the formats of `--sandbox-memory` and `--sandbox-cpus`; left out, they stay at the defaults.

`judge` then runs exactly that check, in Docker. It refuses `--sandbox viper`, `--sandbox none` and `--sandbox-gpu`, and refuses `--run`, `--sandbox-image`, `--sandbox-memory`, `--sandbox-cpus` and `--sandbox-tmp` unless each equals the block, or the default where the block names none. Options left out take the block's values. Every route refuses the same way: `judge`, `judge --watch` and a committee member's `judge`.

`--check` is needed when the block has `check_sha256`, refused when it has none, and refused when its files hash otherwise. `check_sha256` is what `intent-engine hash --artifact <directory>` prints for a directory that holds only the check file or directory. Every check file is mounted executable. `--timeout` stays the judge's own deadline: it must be at least `timeout` plus `RUN_OVERHEAD_SECONDS` from `packages/cli/src/judge-run.ts`, and left out it is exactly that.

A pinned limit is part of the bar. A check still running at the pinned `timeout`, timed on the judge's own clock from when it saw the container running, fails, and so does a container killed for using all of the pinned `memory`. Running out of memory the spec did not pin, also when the check then exits by its own code, or reaching `--timeout` before the check ran its pinned time, stays infra.

A `timeout` counts the container's setup too. The judge cannot see when the check itself began inside Docker, so it counts a run from the last time it saw the container created and not yet started, and a run is inside `timeout` only if it ended sooner than that. Pin `timeout` with headroom over what the check needs: a check that ends near the limit ends as infra, not as a pass.

The pinned `timeout` deliberately counts wall-clock time, not CPU time, so other load on the judge's machine can push a slow check past it, and that is a fail. Plain Node and host engine budgets count CPU time instead. Pin `timeout` with room for a busy judge.

`judge` refuses a spec whose block has an unknown or repeated field, a bad value, a second `judge-run` block, a `judge-cases` block beside it, or a fence that names `judge-run` or `judge-cases` anywhere but on a plain top-level line, such as indented, behind `>` or a list marker, with `~~~`, or inside another fenced block.

`solive_get_spec` and `intent-engine spec` show the pinned check as `judge_run`, or why the block is refused. `solive_wallet_escrow`, `solive_wallet_escrow_plan`, `solive_wallet_seal_spec`, `create attested` and `seal` refuse such a spec before anything is sent.

## Guard the tests

A passing check proves little when the delivery edited the tests that run in it. A hirer whose work is a code change adds one block fenced as `judge-diff`, and the judge reads the delivered patch before it runs anything and lists every change in it that weakens a test:

````markdown
```judge-diff
{"tests": ["packages/*/test/**", "tests/**/*.py"], "fixtures": ["tests/fixtures/**"], "allow": ["tests/legacy/**"], "on_weakening": "fail"}
```
````

`tests` names the test files, `fixtures` the files the work must not change and `allow` the files where removals are intended, each as a list of globs; only `tests` is required. A glob matches a path in the repository segment by segment: `*` within one segment, `**` across any number of them, `?`, `[a-z]`, `[!a]` and `{a,b}`.

The work is then one `git format-patch` file, or a directory that holds exactly one. The judge reads it as text and never applies or runs it to do so.

| Code | What the patch changed |
| --- | --- |
| `assertion_removed` | an assertion in a test file removed or commented out, with no assertion added in its place in the same hunk |
| `assertion_weakened` | an assertion replaced in the same hunk only by one of a lower tier, such as `toBe(1)` by `toBeGreaterThan(0)` |
| `tolerance_widened` | a tolerance made looser: `toBeCloseTo` digits, `approx` `rel` or `abs`, `isclose`, `assertAlmostEqual`, `assert_allclose`, the `epsilon` of the Rust `approx` macros, or the bound of an `abs()` comparison |
| `timeout_raised` | a test, suite or wait timeout raised, or one removed so the test may run longer |
| `test_skipped` | `.skip`, `.only`, `.todo`, `skipIf`, `xit`, `#[ignore]`, `@pytest.mark.skip`, `@unittest.skip` or another skip marker added to a test that existed before the patch, or an unconditional skip such as `describe.skip` at the top level of a file |
| `test_skip_new` | a skip added inside a test file the patch creates, or inside a test case it adds to an existing file; information only, since it removes no coverage that existed |
| `test_deleted` | a test file deleted or moved out of `tests`, or a test case removed |
| `expectation_changed` | an expected literal in an assertion changed; information only, it never fails the work by itself |
| `fixture_changed` | a file under `fixtures` added, changed, renamed or deleted, where an entry was added, a limit raised or the change cannot be classified |
| `fixture_tightened` | a key-value file under `fixtures` (JSON, a JS or TS object literal, TOML) only lost entries or lowered limits; information only, it never fails the work |

The rules read JavaScript and TypeScript tests for vitest, jest and node:test, Rust tests and Python tests for pytest and unittest. `packages/cli/src/diff-rules.ts` names every pattern and the tiers of assertion strength, strongest first:

- vitest and jest: `toStrictEqual`, `toEqual`, `toBe`, `toBeCloseTo`, `toThrow` with an argument; then `toMatchObject`, `toContain`, `toHaveLength`, `toBeGreaterThan`, `toBeLessThan`, `toMatch`, `toThrow()`; then `toBeTruthy`, `toBeFalsy`, `toBeDefined`, `toBeInstanceOf` and every `.not` matcher.
- node:test: `assert.strictEqual`, `assert.deepStrictEqual`; then `assert.equal`, `assert.deepEqual`, `assert.match`; then `assert.ok`, `assert(...)` and the `not` forms.
- Rust: `assert_eq!`, `assert_ne!`; then `assert!`; then `debug_assert!`, which release builds skip.
- Python: `assertEqual`, `assertAlmostEqual`, `assert a == b`; then `assertIn`, `assertGreater`, `assert a < b`; then `assertIsNotNone`, `assertTrue` and a bare `assert x`.

A swap within a tier or to a stronger tier is no finding. A test file in another language gets only `test_deleted`, `fixture_changed` and `fixture_tightened`.

`packages/cli/src/fixture-rules.ts` compares the changed entries of a fixtures file by key, one entry per line. An entry removed outright, or a limit lowered in a field whose direction `LIMIT_FIELDS` names (`seconds`, `timeout`, `tolerance`, `max_*`, `limit`, each looser when higher), makes the file `fixture_tightened` when nothing else changed; any other change keeps it `fixture_changed`.

The hirer chooses what a finding does. `"on_weakening": "report"`, the default, keeps the outcome of the check and reports the findings beside it. `"fail"` fails the work, before its check runs, on the first finding outside `allow` that is not `expectation_changed`, `test_skip_new` or `fixture_tightened`.

The verdict's `diff` holds `onWeakening`, the first `MAX_FINDINGS` findings in patch order, the `total`, and the `reason` when the block decided the verdict. Each finding has a `code`, the `file`, the `line`, the `removed` and `added` lines cut short, and `allowed`. `judge`, `judge --watch`, a committee member's `judge` and `solive_wallet_judge_work` report the same findings in the same order.

| Exit code | Ending | What happened | Message |
| --- | --- | --- | --- |
| 1 | fail | under `"fail"`, a finding outside `allow` other than `expectation_changed`, `test_skip_new` or `fixture_tightened` | `the patch weakens the tests the spec's judge-diff block guards: <code> in <file> at line <line>` |
| 1 | fail | the work is no patch the judge can read, holds more than `MAX_PATCH_BYTES` bytes or `MAX_PATCH_LINES` lines, or is a directory that does not hold exactly one file | `the work is not a git format-patch the spec's judge-diff block can read: <why>` |
| 75 | infra | the judge's own patch reader failed, which is no verdict on the work | `the judge's own patch reader failed (<why>)` |
| 78 | refused | the block has an unknown or repeated field, a bad glob, a bad `on_weakening`, a second `judge-diff` block or a `judge-cases` block beside it | `the spec's judge-diff block ...; nothing was run or paid` |

`solive_wallet_judge_work` reads the patch the same way. It returns `fail` with the findings when the block fails the work, and `infra` when its reader failed. Otherwise it cannot run the work's check, so it refuses with `NoJudgeCases` and names the findings in the detail; judge such work with `judge`. It refuses a patch that is not UTF-8 text, which `judge` reads.

`solive_get_spec` and `intent-engine spec` show the block as `judge_diff`, or why it is refused as `judge_diff_refused`. `solive_wallet_escrow`, `solive_wallet_escrow_plan`, `solive_wallet_seal_spec`, `create attested` and `seal` refuse a malformed block before anything is sent.

The rules match lines, not meaning. A tolerance moved into a named constant, or an assertion swapped for another of the same strength, passes unseen. Pair the block with a [signed review](review.md) when that matters.

## Judge without Docker

`--sandbox viper` judges a delivery that is one JavaScript module, with no Docker and no check of yours. It runs the cases the spec lists in [ViperJS](https://github.com/MerlijnW70/viperjs), a sandboxed JavaScript engine, and again in a second engine. With `OWNER` and `NONCE` from step 2:

```sh
intent-engine judge --owner $OWNER --nonce $NONCE --spec examples/jobs/word-count/SPEC.md --artifact examples/jobs/word-count/delivery/wordcount.mjs --sandbox viper --verdict verdict.json
intent-engine judge --owner $OWNER --nonce $NONCE --spec examples/jobs/word-count/SPEC.md --artifact examples/jobs/word-count/delivery/wordcount.mjs --sandbox viper --verdict verdict.json --yes
```

In PowerShell:

```powershell
intent-engine judge --owner $env:OWNER --nonce $env:NONCE --spec examples/jobs/word-count/SPEC.md --artifact examples/jobs/word-count/delivery/wordcount.mjs --sandbox viper --verdict verdict.json
intent-engine judge --owner $env:OWNER --nonce $env:NONCE --spec examples/jobs/word-count/SPEC.md --artifact examples/jobs/word-count/delivery/wordcount.mjs --sandbox viper --verdict verdict.json --yes
```

Add `--plain-node` to also run every case in plain Node inside Docker:

```sh
intent-engine judge --owner $OWNER --nonce $NONCE --spec examples/jobs/word-count/SPEC.md --artifact examples/jobs/word-count/delivery/wordcount.mjs --sandbox viper --plain-node --verdict verdict.json
```

In PowerShell:

```powershell
intent-engine judge --owner $env:OWNER --nonce $env:NONCE --spec examples/jobs/word-count/SPEC.md --artifact examples/jobs/word-count/delivery/wordcount.mjs --sandbox viper --plain-node --verdict verdict.json
```

Plain Node cases run under `--sandbox-memory`, and a case that does not pass after the kernel killed a process of it for memory is infra, since that memory is the judge's choice. A hirer who wants such a case to fail adds `"node_memory": "512m"` to the `judge-cases` block, in the format of `--sandbox-memory` and at least `128m`, `NODE_MIN_MEGABYTES` in `packages/client/src/case-pins.ts`, below which plain Node itself may not start.

`judge --plain-node` then runs the cases under exactly that memory, fails a case killed for it, and refuses a `--sandbox-memory` that differs. Without `--plain-node` the field changes nothing. `solive_get_spec` and `intent-engine spec` show it as `node_memory`, and refuse a bad value as `judge_run_refused`, as the hirer's checks do before anything is sent.

A pin needs a host whose containers show the kernel's out-of-memory counts, as cgroup v2 gives them, and whose Docker runs as root, so a case cannot lower the out-of-memory score that makes the kernel kill it before the launcher. Elsewhere `judge --plain-node` refuses with exit 78 before any case runs; `sandbox doctor` prints `memory_pin` as `false` where the counts are missing.

A memory kill under the pin fails the case only when the container reached the pinned limit; a kill by the host's own out-of-memory killer is infra.

Under the memory the judge chose, a case that fills it ends as infra whatever it would have scored, by design: through a memory kill while it runs, or because its CPU time could not be read while its container sat at that limit. Under `node_memory` the same case fails once the container reached the pin, even when its CPU time could not be read; it is infra only when the counts themselves cannot be read.

Each case has a budget of CPU time plus the time it waits by its own choice: `HOST_CALL_MS` (2000, in milliseconds) per call in the host engine, in `packages/cli/src/host-judge.ts`, and `NODE_CASE_MS` (5000, in milliseconds) per plain Node case from the moment it loads the delivery, in `packages/cli/src/node-judge.ts`. A case that uses its budget fails as `stopped`. The judge's CPU share and load do not count against it.

A case is stopped once it used twice its budget. One that answers rightly after using its budget but less than twice it fails, as on an idle judge, unless other work kept the case itself off its CPU for at least a quarter of the time it was ready to run, `DISPLACED_LIMIT`; then it is infra.

Load that leaves the case its CPU does not count, though busy neighbours of its core can raise the CPU time the same work costs by up to a third.

Each engine keeps a wall-clock backstop well past the budget, `hostBackstopMs` and `nodeBackstopMs`. A case the backstop stops before it used its budget is infra, since the judge's machine kept it from the CPU, and saves no fail receipt.

A hirer pins the budget of both engines with `"case_ms": 1000`, a whole number of milliseconds from 100 to 60000, and the plain Node CPUs with `"node_cpus": "0.5"`, in the format of `--sandbox-cpus`. `judge --plain-node` then refuses a `--sandbox-cpus` that differs. Publishing a spec refuses a `node_memory`, `case_ms` or `node_cpus` that no judge would accept.

Plain Node reads a case's CPU time from its container's cgroup v2 `cpu.stat`, which counts every process however it ended, and its processes' states from `/proc`; where it cannot, `judge --plain-node` refuses with exit 78. The host engine has no `Atomics.wait`, so a call cannot wait without using CPU.

A worker delivers the module as UTF-8 text. `judge` refuses a module that is not, with exit 78, and judges nothing: Node reads such bytes loosely, so a module saved as Windows-1252 may run in plain Node but not in the judge's engines, and failing it would punish an editor's setting. The worker delivers it again saved as UTF-8. `solive_wallet_judge_work` refuses it the same way.

`--sandbox viper` needs neither WSL nor Docker on Windows: a demo job is judged from PowerShell as is. Save the spec and the work byte for byte, such as with `curl.exe -o`; `Set-Content` adds a byte-order mark or line ends that change the sha256, and `judge` then says so.

An AI with the MCP wallet judges such a delivery with `solive_wallet_judge_work`, with no file and no shell. It fetches the escrow's spec and the announced work, runs the cases in both engines and returns the verdict, `pass`, `fail` or `infra`, each engine's failed cases and the work's sha256, and sends nothing. `infra` is no verdict: approve nothing and judge again later. On a pass it saves the receipt `solive_wallet_attest` needs, and `solive_wallet_attest` with that sha256 pays.

`solive_wallet_judge_work` refuses a spec without a `judge-cases` block: judge that with `--sandbox docker`. It also refuses a spec with a `judge-run` block, which `judge` runs exactly. It does not wait for drawn cases, so it refuses a spec with a `draw`.

So that a delivery cannot answer from a table of the published cases, the spec's `judge-cases` block can add `"draw": {"count": n, "generator": "<module>", "checker": "<module>", "k": K}`. `judge` then waits until the first block at or after the earliest announcement's slot plus `K` is finalized, and seeds the draw with the sha256 of a fixed tag, that block's hash, the intent and the work's sha256.

The generator's single `export default` gets the seed in hex and `n` and returns `n` argument lists; the checker's gets one list and the delivery's answer and returns `true` or `false`, each in a fresh ViperJS engine with the spec's budgets. `judge` passes only when every published and drawn case passes, and refuses a spec whose generator or checker fails as the spec's fault.

A drawn case accepts an answer that is null, `true`, `false`, a finite number, or a string with no lone surrogate; only these reach the checker, exactly as the delivery returned them, U+FFFD included. Every other answer fails the case: `undefined` as `wrong`, an object as `not-primitive`, and `NaN`, `Infinity`, `-Infinity` or a string holding a lone surrogate such as `"\ud800"` as `not-primitive` with a `detail` naming the reason.

The viper judge reports at most DETAIL_BYTES (256, in bytes) of an answer, so a drawn case whose answer is longer cannot be checked. `judge` then refuses, as a limit of its own and not a verdict on the work: nothing is paid and no fail receipt is saved. Keep the draw's answers within that length.

`judge` refuses a spec whose arguments, expected answers, generator or checker hold a lone surrogate such as `"\ud800"`, which UTF-8 cannot carry, so the engines would receive different strings. It refuses drawn arguments that hold one the same way. Nothing is run or paid.

The verdict's `drawn` records the slot, blockhash and seed, so anyone with the spec and a node that keeps the full ledger regenerates the same cases.

## Who is paid

`judge` pays the first announcement, in `seq` order, that opens to the work's hash, so a copied announcement pays nobody else. The salt and the sealing keys come from the worker's own signature, so nobody without the worker's key can test a guessed hash against a commitment.

It refuses while the list of announcements is incomplete, while an earlier announcement is sealed to a key it was not given, while another worker holds the job's claim, and when nobody announced the work.

The release names the paid announcement and records the hash and its salt. An earlier worker whose announcement of the same work was passed over runs `intent-engine refute --earlier <its announcement> --paid <paid announcement> --work-url <its url> --yes`, which reveals its announcement's secrets on chain. `reputation` counts a refutation against every wallet the release paid, the announcer and the co-authors of a split, only when that earlier announcement opens to the paid work.

A split release pays each co-author into its canonical token account. When that account cannot take the share, because it requires memos, is frozen or is closed, the release pays everyone else and holds that share in the escrow for its co-author. `intent-engine claim-held --keypair <file>` lists the shares held for that wallet, and `--announcement <paid announcement> --to <token account> --yes` claims one into any token account the wallet owns; `wallet_claim_held` does the same over MCP.

The escrow cannot close while it holds a share: `close` refuses it, `crank` passes over it and the program fails with `SharesHeld`, until the share is claimed or a year after the escrow expires, when the share returns to the owner.

`receipt` names each held share with its `state`: `held`, `received` once claimed, or `returned` to the owner with the close transaction. It also names a fee whose account could not take it, the protocol fee too, under `withheld`. `wallet_history` and `get_reputation` show a returned share as `returned`, outside the co-author's pay.

Once an escrow closes, `intent-engine reclaim` closes the worker's announcements that may close and returns their rent, then each delivery book they leave empty, its rent back to whoever paid it; it keeps an earlier announcement that can still refute a paid release until 30 days after that release, and `close-book --intent <address>` closes an escrow's empty delivery book.

This cannot stop a copier who announces every value of a small answer set first, or one who copies work published before its announcement lands. A job claim or a spec with many possible answers covers those.

## Check a second node

`judge`, `committee release` and `mcp` take `--confirm-url <rpc>`, in the forms `--url` takes, to read the escrow and its announcements from a second RPC node too. A release is signed only when both nodes report the same genesis hash, escrow account, delivery book, announcements and first announcement that opens to the work. Otherwise, or when the second node cannot be read, it is refused with `ConfirmMismatch` and nothing is sent.

`intent-engine setup --confirm-url <rpc>` checks that the node answers on the same cluster, by genesis hash, then saves it as the `confirm-url` setting. These three commands use the setting whenever `--confirm-url` is not given; other commands, such as `judge digest`, ignore it. `--no-confirm-url` skips the setting for one run. A second node at the same endpoint as `--url` is refused. Without a second node, they print once that they read one node.

## Judge as a committee

A committee needs a `threshold` of its members to agree before an escrow pays.

```powershell
intent-engine committee create --keypair payer.json --members $env:A,$env:B,$env:C --threshold 2 --fee-wallet $env:FEES --yes
```

An MCP wallet creates one with `solive_wallet_committee_create`, votes with `solive_wallet_committee_vote` and releases with `solive_wallet_committee_release`, all served with `--wallet`.

The admin can set a committee floor per token with `set-committee-floor --mint <mint> --floor <raw>`, and `show config` lists the floors under `committeeFloors`. The engine refuses a proof escrow of at least its token's floor with `CommitteeRequired` unless its attestor is a committee with a threshold of two or more. `create attested` and the escrow tools say so before sending, and pass the committee with the create.

Pass the printed `committee` address as `--attestor` when you create the escrow. Each member judges on their own; a pass writes that member's signed vote to the verdict file:

```powershell
intent-engine judge --keypair a.json --owner $env:OWNER --nonce $env:NONCE --spec SPEC.md --artifact work.mjs --sandbox viper --verdict a.json.verdict
```

A member whose key is on a Ledger votes with `committee vote --keypair usb://ledger --encryption-keypair <file>` and the same `--owner`, `--nonce` and `--result`, the work's `--sha256`, plus `--out` for the vote file and `--yes`. The device shows one message that lists every member's key and the release digest, the `digest` the preview prints, and signs no transaction. A vote stays valid whichever members reach the threshold.

A member on a Ledger can also judge, with `judge --keypair usb://ledger --fee-payer <key file> --encryption-keypair <file>`. It opens the announcements with the encryption key its profile publishes and, with `--yes`, signs its vote on the device; without `--yes` it prints the vote's `digest` and signs nothing. Without an encryption key file it refuses announced work.

Because that message lists every member, a release by a large committee can exceed the size of one Solana transaction; keep committees small or the escrow can only be cancelled.

Each vote names the `announcement` it pays, the work's `sha256` and that announcement's `salt`. `committee release` refuses votes that differ in any of them, and pays that announcement.

Any wallet then submits the votes:

```powershell
intent-engine committee release --keypair a.json --vote a.json.verdict --vote b.json.verdict --yes
```

### Split a committee's release

A committee can split the pay among co-authors, one of them the worker who made the announcement. Each member votes on the split with `committee vote` and `--recipients <wallet,...> --weights <bps,...>`; the preview shows each co-author's share and the `envelope` the vote signs, one message that lists every co-author and every member.

Every co-author signs that envelope too. `committee release` takes the vote files and each other co-author's signature as `--cosign <wallet>:<128 hex>`, checks every signature and pays each co-author its weight. Over MCP, `solive_wallet_committee_vote` and `solive_wallet_committee_release` take `recipients`, and the release takes each co-author's `signature`.

With four or more keys in that message, co-authors and members together, the release usually exceeds one transaction; its preview then says so and lists `lookup_accounts`. Put those in an address lookup table and pass it with `--lookup-table <address>`, or `lookup_table` over MCP. A Ledger member votes with one message on the device. A Ledger release signs the token account setup and the release as separate transactions, one at a time.

A preview signs nothing. A releasing wallet that is a co-author without a vote signs its share only on send; on a Ledger over MCP that send signs only the envelope and returns the signature to pass back.

Beware a member who is also a co-author: its one signature counts both as its consent to the split and as its vote, so it votes on its own pay. When that matters, use a committee with no co-author among its members.

A single judge may also be one of its split's co-authors; it signs the split once and so approves its own share.

## Job claims

With claims, a worker holds a job for a while against a stake, and only that worker can be paid while the claim holds. A stake is 0 or at least the rent-exempt minimum of an empty account on this cluster, so the program can always pay it back to a wallet that holds nothing. The owner opens claims:

```powershell
intent-engine claims open --keypair owner.json --nonce $env:NONCE --max-secs 7200 --stake 0.05 --yes
```

A worker reads the board and takes the job:

```powershell
intent-engine claims show --owner $env:OWNER --nonce $env:NONCE
intent-engine claims take --keypair worker.json --owner $env:OWNER --nonce $env:NONCE --secs 3600 --yes
```

A worker that drops its claim gets its stake back. A claim that lapses loses its stake to the owner.

While a job is held, another worker can stand by in its first-in, first-out line, locking the same stake; the holder cannot. While anyone stands by, nobody claims the job directly, and a drop hands it to the first worker still in the line. An entry of the worker that dropped, reached before its term ends, closes and returns its stake and rent instead.

Once a claim lapses, anyone can run `claims advance`, which forfeits the lapsed stake to the owner and hands the job on. A waiter takes back its stake and rent with `claims leave`, and anyone can do that for it once the escrow is no longer open. `jobs` counts the waiters as `waiting`.

```powershell
intent-engine claims standby --keypair worker.json --owner $env:OWNER --nonce $env:NONCE --secs 3600 --yes
```

## Fair closing

Claims carry review terms. `--review-secs` is the judge's window after the holder's first announcement, by default `86400`; `--kill-fee` is SOL the owner locks on the claims board, by default the stake. `--review-secs 0` turns the review off. Claims open only before the first announcement, and `solive_wallet_escrow` opens them in the create transaction.

An announcement by the live holder arms the review when the whole window still fits before expiry. Until it ends the owner cannot cancel. `claims take`, `deliver` and their MCP tools say before sending whether a delivery is protected.

The judge ends a review with a release or a reject. A reject needs a receipt of a failing judge run, or `--without-receipt <reason>`, and returns the holder's stake:

```powershell
intent-engine reject --keypair judge.json --owner $env:OWNER --nonce $env:NONCE --announcement $env:ANNOUNCEMENT --sha256 $env:WORK --yes
```

A committee member signs a reject vote with the same command and `--out`; `reject --vote <file>` relays a quorum. Over MCP, `solive_wallet_reject` does both.

A review that ends with no release or reject pays the holder its stake and the kill fee: `claims collect`, or `solive_wallet_claim` with action `collect`, sends it. Cancelling an escrow with an announcement takes two calls of `cancel` or `solive_wallet_cancel`: the first requests it, the second cancels once the `86400`-second notice and any review end.

## Next

- [How the judge works](maintainers/judge-internals.md)
- [Company-only jobs](private-jobs.md)
- [Reputation](reputation.md)
- [All commands](reference/cli.md)
