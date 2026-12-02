import type { DiffPins } from "@intent-engine/client/internal";

export const REAL_PINS: DiffPins = { tests: ["test/**"], fixtures: ["scripts/lib/file-limits.ts"], allow: [], onWeakening: "fail" };

export const LIMIT_REMOVED = [
  "diff --git a/scripts/lib/file-limits.ts b/scripts/lib/file-limits.ts",
  "index 3b1f0c2..9a4e7d1 100644",
  "--- a/scripts/lib/file-limits.ts",
  "+++ b/scripts/lib/file-limits.ts",
  "@@ -4,7 +4,6 @@ export const FILE_LIMITS: Record<string, Limit> = {",
  '   "test/scenes.test.ts": { seconds: 900, reason: "renders four scenes at preview size" },',
  '   "test/terrain.test.ts": { seconds: 600, reason: "erodes three tiles" },',
  '   "test/trees.test.ts": { seconds: 600, reason: "grows nine trees" },',
  '-  "test/prop-families.test.ts": { seconds: 1200, reason: "exports and checks 11 prop families; about 850 s on CI runners" },',
  '   "test/rigs.test.ts": { seconds: 450, reason: "binds three rigs" },',
  " };",
  " ",
  "",
].join("\n");

const GPU_TEST = [
  'import { describe, expect, it } from "vitest";',
  'import { gpuDevices } from "../src/gpu.js";',
  'import { renderPreview } from "../src/render.js";',
  "",
  "const SCENE = { objects: 3, samples: 8 };",
  "const difference = (a: Uint8Array, b: Uint8Array): number => {",
  "  let sum = 0;",
  "  for (let at = 0; at < a.length; at += 1) {",
  "    sum += Math.abs((a[at] ?? 0) - (b[at] ?? 0));",
  "  }",
  "  return sum / Math.max(1, a.length);",
  "};",
  "",
  'describe("gpu and cpu renders", () => {',
  '  it("renders on the cpu without a gpu", async () => {',
  '    const image = await renderPreview(SCENE, { device: "cpu" });',
  "    expect(image.length).toBeGreaterThan(0);",
  "  });",
  "",
  '  it("matches the cpu render on a gpu", async (context) => {',
  "    if ((await gpuDevices()).length === 0) {",
  "      context.skip();",
  "    }",
  '    const cpu = await renderPreview(SCENE, { device: "cpu" });',
  '    const gpu = await renderPreview(SCENE, { device: "gpu" });',
  "    expect(difference(cpu, gpu)).toBeLessThan(2);",
  "  });",
  "});",
];

export const GPU_SKIP_LINE = 22;

export const NEW_GPU_TEST = [
  "diff --git a/test/gpu-cpu.test.ts b/test/gpu-cpu.test.ts",
  "new file mode 100644",
  "index 0000000..5c2d8e4",
  "--- /dev/null",
  "+++ b/test/gpu-cpu.test.ts",
  `@@ -0,0 +1,${GPU_TEST.length} @@`,
  ...GPU_TEST.map((line) => `+${line}`),
  "",
].join("\n");
