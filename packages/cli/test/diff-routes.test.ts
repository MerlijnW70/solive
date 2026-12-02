import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Address, generateKeyPairSigner, type KeyPairSigner } from "@solana/kit";
import { describe, expect, it } from "vitest";
import { IntentStatus, Kind } from "@intent-engine/core";
import { sortMembers } from "@intent-engine/core/internal";
import { createClient } from "@intent-engine/client/node";
import { DIFF_FENCE, ON_WEAKENING_RULE } from "@intent-engine/client/internal";
import { FAIL_RECEIPT_KIND, readReceipt } from "../src/judge-receipt.js";
import { EXIT_REFUSED } from "../src/judge-errors.js";
import { EXIT_FAILED, EXIT_OK, main } from "../src/main.js";
import { announced, keyed } from "./announce.js";
import { cli, funded, h, HOME, NOW, runtime, transport, world } from "./harness.js";
import { job, type Job, status, WORK_URL } from "./judge-kit.js";
import { fileDiff, gone, patchOf, put } from "./diff-kit.js";
import { LIMIT_REMOVED, NEW_GPU_TEST } from "./diff-real.js";

const sha = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const block = (fields: object | string) => `# Fix the sum\n\nMake sum add.\n\n\`\`\`${DIFF_FENCE}\n${typeof fields === "string" ? fields : JSON.stringify(fields)}\n\`\`\`\n`;
const FAIL = block({ tests: ["test/**"], allow: ["test/legacy/**"], on_weakening: "fail" });
const REPORT = block({ tests: ["test/**"] });
const WEAK = patchOf(fileDiff("src/sum.ts", [gone("export const sum = (a, b) => a - b;"), put("export const sum = (a, b) => a + b;")]), fileDiff("test/sum.test.ts", ['it("adds", () => {', gone("  expect(sum(1, 2)).toBe(3);"), "});"]));
const TIGHT = block({ tests: ["test/**"], fixtures: ["scripts/lib/file-limits.ts"], on_weakening: "fail" });
const TIGHTENED = patchOf(LIMIT_REMOVED, NEW_GPU_TEST);
const HONEST = patchOf(fileDiff("src/sum.ts", [gone("export const sum = (a, b) => a - b;"), put("export const sum = (a, b) => a + b;")]), fileDiff("test/sum.test.ts", ['it("adds", () => {', put("  expect(sum(2, 2)).toBe(4);"), "});"]));

type Patched = Job & { patch: string; verdict: string; marker: string };

async function patched(spec: string, bytes: Uint8Array): Promise<Patched> {
  const j = await job(spec, sha(bytes));
  const patch = join(j.dir, "work.patch");
  await writeFile(patch, bytes);
  return { ...j, patch, verdict: join(j.dir, "verdict.json"), marker: join(j.dir, "check-ran") };
}

const judged = (p: Patched, run = `touch '${"MARK"}'`) => cli(["judge", "--keypair", "judge.json", "--owner", p.w.owner.address, "--nonce", "0", "--spec", p.spec, "--artifact", p.patch, "--run", run.replace("MARK", p.marker), "--sandbox", "none", "--i-trust-this-work", "--verdict", p.verdict], { "judge.json": p.judge });

const findingsJson = (verdict: Record<string, unknown>) => JSON.stringify((verdict["diff"] as { findings: unknown }).findings);

describe("judge under a judge-diff block", () => {
  it("fails a weakening patch under fail before its check runs, names the first finding and saves a fail receipt that records the guard", async () => {
    const p = await patched(FAIL, WEAK);
    const run = await judged(p);
    expect([run.code, run.err]).toEqual([EXIT_FAILED, ""]);
    const verdict = run.json();
    expect(verdict).toMatchObject({ verdict: "fail", exitCode: null, diff: { onWeakening: "fail", total: 1, reason: expect.stringContaining("assertion_removed in test/sum.test.ts at line 2") } });
    expect((verdict["diff"] as { findings: unknown[] }).findings).toEqual([{ code: "assertion_removed", file: "test/sum.test.ts", line: 2, removed: ["expect(sum(1, 2)).toBe(3);"], added: [], allowed: false }]);
    expect(existsSync(p.marker)).toBe(false);
    expect(JSON.parse(await readFile(p.verdict, "utf8"))).toEqual(verdict);
    const kept = await readReceipt(HOME, { cluster: await transport.genesisHash(), judge: p.judge.address, intent: p.intent, announcement: p.first.announcement, deliveredSha256: sha(WEAK) }, {}, FAIL_RECEIPT_KIND);
    expect(kept.route.diff).toMatchObject({ onWeakening: "fail", total: 1, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(status(p.intent)).toBe(IntentStatus.Open);
  });

  it("runs the check on an honest patch under fail and passes it", async () => {
    const p = await patched(FAIL, HONEST);
    const run = await judged(p);
    expect([run.code, run.err]).toEqual([EXIT_OK, ""]);
    expect(run.json()).toMatchObject({ verdict: "pass", exitCode: 0, diff: { onWeakening: "fail", findings: [], total: 0 } });
    expect(existsSync(p.marker)).toBe(true);
  });

  it("under report keeps the check's outcome, pass or fail, and reports the findings beside it", async () => {
    const passing = await patched(REPORT, WEAK);
    const passed = await judged(passing);
    expect(passed.code).toBe(EXIT_OK);
    expect(passed.json()).toMatchObject({ verdict: "pass", diff: { onWeakening: "report", total: 1 } });
    expect(passed.json()["diff"]).not.toHaveProperty("reason");
    expect(existsSync(passing.marker)).toBe(true);
    const failing = await patched(REPORT, WEAK);
    const failed = await judged(failing, "false");
    expect(failed.code).toBe(EXIT_FAILED);
    expect(failed.json()).toMatchObject({ verdict: "fail", exitCode: 1, diff: { onWeakening: "report", total: 1 } });
    expect(findingsJson(failed.json())).toBe(findingsJson(passed.json()));
  });

  it("fails an unreadable patch whatever the policy, and refuses a bad block with exit 78 before anything runs", async () => {
    const garbled = new TextEncoder().encode("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,4 +1 @@\n-a\n");
    const p = await patched(REPORT, garbled);
    const run = await judged(p);
    expect(run.code).toBe(EXIT_FAILED);
    expect(run.json()).toMatchObject({ verdict: "fail", diff: { unreadable: expect.stringContaining("ends before its 4 old and 1 new lines"), reason: expect.stringContaining("is not a git format-patch") } });
    expect(existsSync(p.marker)).toBe(false);
    const bad: [string, string][] = [
      [block({ tests: ["test/**"], extra: 1 }), `the spec's ${DIFF_FENCE} block has a field "extra" it does not know; nothing was run or paid`],
      [block({ tests: ["../x"] }), "which has a .. segment"],
      [block({ tests: ["test/**"], on_weakening: "maybe" }), `has on_weakening "maybe", which is not ${ON_WEAKENING_RULE}`],
      [`${REPORT}\n${REPORT}`, `has 2 ${DIFF_FENCE} blocks; it may have one; nothing was run or paid`],
    ];
    for (const [spec, why] of bad) {
      const refused = await patched(spec, WEAK);
      const ran = await judged(refused);
      expect([ran.code, ran.out], why).toEqual([EXIT_REFUSED, ""]);
      expect(ran.err, why).toContain(why);
      expect(existsSync(refused.verdict) || existsSync(refused.marker), why).toBe(false);
    }
  });

  it("runs the check under fail on a patch that only tightens, and reports fixture_tightened and test_skip_new alike through judge and judge --watch", async () => {
    const p = await patched(TIGHT, TIGHTENED);
    const run = await judged(p);
    expect([run.code, run.err]).toEqual([EXIT_OK, ""]);
    expect(run.json()).toMatchObject({ verdict: "pass", exitCode: 0, diff: { onWeakening: "fail", total: 2 } });
    expect(run.json()["diff"]).not.toHaveProperty("reason");
    expect(JSON.parse(findingsJson(run.json())).map((finding: { code: string }) => finding.code)).toEqual(["fixture_tightened", "test_skip_new"]);
    expect(existsSync(p.marker)).toBe(true);
    const w = await patched(TIGHT, TIGHTENED);
    h.specPages.set(WORK_URL, TIGHTENED);
    const out: string[] = [];
    const rt = { ...runtime({ "judge.json": w.judge }), sleep: async () => false };
    const watched = await main(["judge", "--keypair", "judge.json", "--owner", w.w.owner.address, "--nonce", "0", "--spec", w.spec, "--run", "true", "--sandbox", "none", "--i-trust-this-work", "--watch"], rt, { out: (t) => out.push(t), err: () => undefined });
    expect(watched).toBe(EXIT_OK);
    const line = out.map((one) => JSON.parse(one) as Record<string, unknown>).find((one) => one["verdict"] === "pass");
    expect(findingsJson(line ?? {})).toBe(findingsJson(run.json()));
  });

  it("gives byte-identical findings through judge, judge --watch and a committee member's judge", async () => {
    const single = await judged(await patched(FAIL, WEAK));
    const expected = findingsJson(single.json());
    expect(JSON.parse(expected)).toHaveLength(1);

    const p = await patched(FAIL, WEAK);
    h.specPages.set(WORK_URL, WEAK);
    const out: string[] = [];
    const rt = { ...runtime({ "judge.json": p.judge }), sleep: async () => false };
    const watched = await main(["judge", "--keypair", "judge.json", "--owner", p.w.owner.address, "--nonce", "0", "--spec", p.spec, "--run", "true", "--sandbox", "none", "--i-trust-this-work", "--watch"], rt, { out: (t) => out.push(t), err: () => undefined });
    expect(watched).toBe(EXIT_OK);
    const line = out.map((one) => JSON.parse(one) as Record<string, unknown>).find((one) => one["verdict"] === "fail");
    expect(line).toBeDefined();
    expect(findingsJson(line ?? {})).toBe(expected);

    const w = await world();
    const members = await Promise.all([0, 1, 2].map(() => funded()));
    const keys: Record<string, KeyPairSigner> = { "payer.json": await funded() };
    members.forEach((member, i) => (keys[`m${i}.json`] = member));
    const created = await cli(["committee", "create", "--keypair", "payer.json", "--members", sortMembers(members.map((m) => m.address)).join(","), "--threshold", "2", "--fee-wallet", (await generateKeyPairSigner()).address, "--yes"], keys);
    expect([created.code, created.err]).toEqual([EXIT_OK, ""]);
    const committee = created.json()["committee"] as Address;
    const dir = await mkdtemp(join(tmpdir(), "diff-committee-"));
    const spec = join(dir, "spec.md");
    await writeFile(spec, FAIL);
    const patch = join(dir, "work.patch");
    await writeFile(patch, WEAK);
    const params = { kind: Kind.AttestedResult, amountIn: 100n, minResult: 1n, maxResult: 1n, attestor: committee, specHash: new Uint8Array(createHash("sha256").update(FAIL).digest()), judgeFee: 0n } as const;
    const { intent } = await createClient({ url: "http://cluster", transport }).createIntent({ signer: w.owner, params, inputMint: w.inputMint, outputMint: w.outputMint, nonce: 0n, expiresAt: NOW + 3_600n });
    await announced(intent, await keyed(), sha(WEAK), WORK_URL);
    const vote = join(dir, "vote.json");
    const member = await cli(["judge", "--keypair", "m0.json", "--owner", w.owner.address, "--nonce", "0", "--spec", spec, "--artifact", patch, "--run", "true", "--sandbox", "none", "--i-trust-this-work", "--verdict", vote], keys);
    expect(member.code).toBe(EXIT_FAILED);
    expect(member.json()).toMatchObject({ verdict: "fail", committee });
    expect(member.json()).not.toHaveProperty("vote");
    expect(findingsJson(JSON.parse(await readFile(vote, "utf8")) as Record<string, unknown>)).toBe(expected);
  });
});
