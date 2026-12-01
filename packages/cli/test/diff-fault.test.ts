import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { DIFF_FENCE } from "@intent-engine/client/internal";
import { guardWork } from "../src/diff-guard.js";
import { FAIL_RECEIPT_KIND, readReceipt, writeFailReceipt } from "../src/judge-receipt.js";
import { EXIT_RETRY } from "../src/judge-errors.js";
import { guardFault } from "../src/verdict-model.js";
import { cli } from "./harness.js";
import { job } from "./judge-kit.js";
import { PINS } from "./diff-kit.js";

vi.mock("../src/patch-reader.js", async (actual) => ({
  ...(await actual<typeof import("../src/patch-reader.js")>()),
  readPatch: () => {
    throw new TypeError("reader bug");
  },
}));

const PATCH = new TextEncoder().encode("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n");
const SPEC = `# Job\n\n\`\`\`${DIFF_FENCE}\n{"tests": ["test/**"], "on_weakening": "fail"}\n\`\`\`\n`;

describe("a fault of the judge's own patch reader", () => {
  it("is infra, never a verdict on the work: judge exits 75, writes no verdict and runs no check", async () => {
    expect(guardWork(PINS, { single: true, entries: [{ path: "p", bytes: PATCH }] }).ruling).toEqual({ outcome: "infra", reason: guardFault("reader bug") });
    const j = await job(SPEC, createHash("sha256").update(PATCH).digest("hex"));
    const patch = join(j.dir, "work.patch");
    await writeFile(patch, PATCH);
    const verdict = join(j.dir, "verdict.json");
    const marker = join(j.dir, "ran");
    const run = await cli(["judge", "--keypair", "judge.json", "--owner", j.w.owner.address, "--nonce", "0", "--spec", j.spec, "--artifact", patch, "--run", `touch '${marker}'`, "--sandbox", "none", "--i-trust-this-work", "--verdict", verdict], { "judge.json": j.judge });
    expect([run.code, run.out]).toEqual([EXIT_RETRY, ""]);
    expect(run.err).toContain(guardFault("reader bug"));
    expect(existsSync(verdict) || existsSync(marker)).toBe(false);
  });

  it("leaves receipts that record the guard readable, so a reject can rely on a guard's fail receipt", async () => {
    const home = await mkdtemp(join(tmpdir(), "diff-receipt-"));
    const at = { cluster: "c", judge: "11111111111111111111111111111111", intent: "11111111111111111111111111111112", announcement: "11111111111111111111111111111113", deliveredSha256: "ab".repeat(32) } as const;
    const route = { sandbox: "none", command: "judge-diff", diff: { onWeakening: "fail", total: 2, sha256: "cd".repeat(32) } } as const;
    await writeFailReceipt(home, { ...at, outcome: "fail", owner: at.judge, nonce: 0n, specSha256: "ef".repeat(32), route } as never);
    expect((await readReceipt(home, at as never, {}, FAIL_RECEIPT_KIND)).route).toEqual(route);
  });
});
