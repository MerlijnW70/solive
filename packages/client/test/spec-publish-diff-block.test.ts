import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Transport } from "../src/index.js";
import { DIFF_FENCE, diffBlockProblem, MIRROR_OFF, publishSpec, RUN_BLOCK_UNJUDGEABLE } from "../src/internal.js";

const fenced = (body: object) => "```" + DIFF_FENCE + "\n" + JSON.stringify(body) + "\n```\n";
const bytesOf = (text: string) => new TextEncoder().encode(text);
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const idle = {} as Transport;

describe("publishSpec preflight of a judge-diff block", () => {
  it("refuses a block no judge can run, with the reason, and uploads nothing", async () => {
    const text = `# Job\n\n${fenced({ tests: ["test/**"], on_weakening: "warn" })}`;
    const reason = `the spec's ${DIFF_FENCE} block has on_weakening "warn", which is not "report" or "fail"`;
    expect(diffBlockProblem(bytesOf(text))).toBe(reason);
    expect(await publishSpec(bytesOf(text), { transport: idle, mirror: null })).toEqual({ published: false, sha256: sha(text), reason: `${reason}; ${RUN_BLOCK_UNJUDGEABLE}` });
  });

  it("goes on as before for a valid block", async () => {
    const text = `# Job\n\n${fenced({ tests: ["test/**"], fixtures: ["test/fixtures/**"], on_weakening: "fail" })}`;
    expect(diffBlockProblem(bytesOf(text))).toBeUndefined();
    expect(await publishSpec(bytesOf(text), { transport: idle, mirror: null })).toEqual({ published: false, sha256: sha(text), reason: MIRROR_OFF });
  });
});
