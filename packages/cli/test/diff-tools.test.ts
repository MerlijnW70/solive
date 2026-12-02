import { createHash } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Address, getBase58Decoder, lamports, none } from "@solana/kit";
import { getMintEncoder, getMintSize, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { DEVNET_TEST_MINT, IntentStatus, NATIVE_MINT } from "@intent-engine/core";
import { getIntentDecoder } from "@intent-engine/core/internal";
import { svmTransport } from "@intent-engine/client/svm";
import { DIFF_FENCE } from "@intent-engine/client/internal";
import { tool } from "../src/agent/names.js";
import { WALLET_NOTICE } from "../src/agent/wallet.js";
import { guardOnly, JUDGED_GUARD_FAIL } from "../src/agent/wallet/judge-work.js";
import { RUN_UNJUDGEABLE } from "../src/agent/wallet/seal.js";
import { EXIT_FAILED, EXIT_OK, main } from "../src/main.js";
import { cli, DOMAIN, h, runtime, world } from "./harness.js";
import { approved } from "./approved.js";
import { job } from "./judge-kit.js";
import { fileDiff, gone, patchOf, put } from "./diff-kit.js";
import { NEW_GPU_TEST } from "./diff-real.js";

type Json = Record<string, unknown> & { [key: string]: any };

const encoded = (text: string) => new TextEncoder().encode(text);
const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const block = (fields: object) => encoded(`# Fix the sum\n\n\`\`\`${DIFF_FENCE}\n${JSON.stringify(fields)}\n\`\`\`\n`);
const FAIL = block({ tests: ["test/**"], on_weakening: "fail" });
const REPORT = block({ tests: ["test/**"] });
const WEAK = patchOf(
  fileDiff("test/sum.test.ts", ['it("adds", () => {', gone("  expect(sum(1, 2)).toBe(3);"), put("  expect(sum(1, 2)).toBeDefined();"), "});"]),
  fileDiff("test/pi.test.ts", [gone("  expect(pi()).toBeCloseTo(3.14159, 5);"), put("  expect(pi()).toBeCloseTo(3.14159, 1);")]),
  NEW_GPU_TEST,
);
const SPEC_URL = "https://" + "spec.example.org/" + "d".repeat(32) + ".md";
const REPORT_URL = "https://" + "spec.example.org/" + "r".repeat(32) + ".md";
const WORK_URL = "https://" + "work.example.org/" + "p".repeat(32) + ".patch";

function preset(at: Address): void {
  const space = BigInt(getMintSize());
  h.svm.setAccount({
    address: at,
    data: Uint8Array.from(getMintEncoder().encode({ mintAuthority: none(), supply: 0n, decimals: 9, isInitialized: true, freezeAuthority: none() })),
    executable: false,
    lamports: lamports(h.svm.minimumBalanceForRentExemption(space)),
    programAddress: TOKEN_PROGRAM_ADDRESS,
    space,
  });
}

async function server(home: string): Promise<Client> {
  h.served.length = 0;
  const err: string[] = [];
  const code = await main(["mcp", "--url", "devnet", "--wallet"], { ...runtime({}), home }, { out: () => undefined, err: (t) => err.push(t) });
  expect([code, err.join("\n")]).toEqual([EXIT_OK, WALLET_NOTICE.join("\n")]);
  const [near, far] = InMemoryTransport.createLinkedPair();
  await h.served[0]?.connect(near);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(far);
  return client;
}

async function call(client: Client, name: string, args: object = {}): Promise<{ error: boolean; value: Json }> {
  const result = await client.callTool({ name: tool(name), arguments: args as Record<string, unknown> });
  return { error: result.isError === true, value: result.structuredContent as Json };
}

async function ok(client: Client, name: string, args: object = {}): Promise<Json> {
  const { error, value } = await call(client, name, args);
  expect(error, JSON.stringify(value)).toBe(false);
  return value;
}

async function wallets() {
  await world();
  preset(NATIVE_MINT);
  preset(DEVNET_TEST_MINT);
  h.through = svmTransport(h.svm, { genesisHash: getBase58Decoder().decode(DOMAIN) });
  const judge = await server(await mkdtemp(join(tmpdir(), "diff-judge-")));
  const judgeWallet = (await ok(judge, "wallet_setup"))["address"] as Address;
  const worker = await server(await mkdtemp(join(tmpdir(), "diff-worker-")));
  await ok(worker, "wallet_setup");
  h.watched.push(judgeWallet);
  h.specPages.set(SPEC_URL, FAIL);
  h.specPages.set(REPORT_URL, REPORT);
  h.specPages.set(WORK_URL, WEAK);
  const escrowed = async (spec: Uint8Array, url: string): Promise<Address> => {
    const escrow = await ok(judge, "wallet_escrow", await approved(judge, "wallet_escrow", { sell: "SOL", amount: "0.05", attestor: judgeWallet, spec_hash: sha(spec), spec_url: url }));
    const intent = escrow["intent"] as Address;
    expect(await ok(worker, "wallet_deliver", await approved(worker, "wallet_deliver", { intent, sha256: sha(WEAK), url: WORK_URL, send: true }))).toMatchObject({ sent: true });
    return intent;
  };
  return { judge, judgeWallet, worker, escrowed };
}

const status = (intent: Address) => {
  const account = h.svm.getAccount(intent);
  return account.exists ? getIntentDecoder().decode(account.data).status : undefined;
};

describe("the MCP tools under a judge-diff block", () => {
  it("wallet_judge_work fails a weakening patch under fail with findings byte-identical to judge's, and saves a fail receipt", async () => {
    const j = await job(new TextDecoder().decode(FAIL), sha(WEAK));
    const patch = join(j.dir, "work.patch");
    await writeFile(patch, WEAK);
    const run = await cli(["judge", "--keypair", "judge.json", "--owner", j.w.owner.address, "--nonce", "0", "--spec", j.spec, "--artifact", patch, "--run", "true", "--sandbox", "none", "--i-trust-this-work"], { "judge.json": j.judge });
    expect(run.code).toBe(EXIT_FAILED);
    const fromJudge = run.json()["diff"] as Json;

    const s = await wallets();
    const intent = await s.escrowed(FAIL, SPEC_URL);
    const judged = await ok(s.judge, "wallet_judge_work", { intent });
    expect(judged).toMatchObject({ verdict: "fail", sha256: sha(WEAK), sent: false, next: JUDGED_GUARD_FAIL, fail_receipt: expect.any(String) });
    expect(judged).not.toHaveProperty("cases");
    expect(JSON.stringify(judged["diff"]["findings"])).toBe(JSON.stringify(fromJudge["findings"]));
    expect(judged["diff"]["findings"].map((finding: Json) => finding["code"])).toEqual(["assertion_weakened", "tolerance_widened", "test_skip_new"]);
    expect(judged["diff"]["reason"]).toBe(fromJudge["reason"]);
    expect(judged["reason"]).toBe(fromJudge["reason"]);
    expect(status(intent)).toBe(IntentStatus.Open);
  });

  it("wallet_judge_work under report reads the patch, names its findings and refuses to judge the check it cannot run", async () => {
    const s = await wallets();
    const intent = await s.escrowed(REPORT, REPORT_URL);
    const refused = await call(s.judge, "wallet_judge_work", { intent });
    expect(refused.error).toBe(true);
    expect(refused.value).toMatchObject({ code: "NoJudgeCases", hint: guardOnly(false) });
    expect(String(refused.value["untrustedDetail"])).toContain("assertion_weakened");
  });

  it("get_spec shows the block, and wallet_escrow and wallet_seal_spec refuse each bad block before money moves", async () => {
    const s = await wallets();
    const intent = await s.escrowed(FAIL, SPEC_URL);
    expect(await ok(s.worker, "get_spec", { intent })).toMatchObject({ matches: true, judge_diff: { tests: ["test/**"], fixtures: [], allow: [], on_weakening: "fail" } });
    const bad: [Uint8Array, string][] = [
      [block({ tests: ["test/**"], extra: true }), 'has a field "extra" it does not know'],
      [block({ tests: ["test/[x"] }), "a [ with no ]"],
      [block({ tests: ["test/**"], on_weakening: "warn" }), 'has on_weakening "warn"'],
      [encoded(`${new TextDecoder().decode(REPORT)}\n${new TextDecoder().decode(REPORT)}`), `has 2 ${DIFF_FENCE} blocks`],
      [encoded(`${new TextDecoder().decode(REPORT)}\n\`\`\`judge-cases\n{"cases": [{"args": [], "expected": 1}]}\n\`\`\`\n`), "a judge-cases check judges one module"],
    ];
    const before = h.wires.length;
    for (const [n, [bytes, why]] of bad.entries()) {
      const url = "https://" + "spec.example.org/" + String(n).repeat(32) + ".md";
      h.specPages.set(url, bytes);
      for (const send of [false, true]) {
        const escrow = await call(s.judge, "wallet_escrow", { sell: "SOL", amount: "0.05", attestor: s.judgeWallet, spec_hash: sha(bytes), spec_url: url, send });
        expect(escrow.error, why).toBe(true);
        expect(JSON.stringify(escrow.value), why).toContain(RUN_UNJUDGEABLE);
        expect(JSON.stringify(escrow.value), why).toContain(JSON.stringify(why).slice(1, -1));
      }
      const sealed = await call(s.judge, "wallet_seal_spec", { text: new TextDecoder().decode(bytes), invite: [s.judgeWallet] });
      expect([sealed.error, JSON.stringify(sealed.value).includes(JSON.stringify(why).slice(1, -1))], why).toEqual([true, true]);
    }
    expect(h.wires.length).toBe(before);
  });
});
