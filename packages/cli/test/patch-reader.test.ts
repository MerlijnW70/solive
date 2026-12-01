import { describe, expect, it } from "vitest";
import { MAX_PATCH_BYTES, MAX_PATCH_LINES, NO_DIFF, PatchTooLarge, PatchUnreadable, readPatch, tooManyBytes, tooManyLines } from "../src/patch-reader.js";

const encoded = (text: string) => new TextEncoder().encode(text);

const head = (sha: string, subject: string) => `From ${sha} Mon Sep 17 00:00:00 2001\nFrom: a <a@b>\nDate: Thu, 1 Jan 2026 00:00:00 +0000\nSubject: [PATCH] ${subject}\n\n---\n stat | 1 +\n\n`;

const TWO_COMMITS = [
  head("67626f6bf13da9e0d69176af4aeac36e9565d081", "one"),
  "diff --git a/bin.dat b/bin.dat\nindex 8352675d67aed6625ece79af41c27fdb4ee2e867..c5793f98784f13b7d87422d8fa5b096867553a45 100644\nGIT binary patch\nliteral 3\nKcmZSJWC8#H7XS<Z\n\nliteral 3\nKcmZQzWC8#H2LJ>B\n\n",
  "diff --git a/tail.txt b/tail.txt\nindex c1b0730..e25f181 100644\n--- a/tail.txt\n+++ b/tail.txt\n@@ -1 +1 @@\n-x\n\\ No newline at end of file\n+y\n\\ No newline at end of file\n",
  'diff --git a/test/add.test.ts b/test/add.test.ts\nindex bd5f694..b3df675 100644\n--- a/test/add.test.ts\n+++ b/test/add.test.ts\n@@ -2,5 +2,5 @@ import { expect, it } from "vitest";\n \n it("adds", () => {\n   expect(1 + 1).toBe(2);\n-  expect(add(2, 2)).toBe(4);\n+\n });\n',
  "diff --git a/test/sp ace.txt b/test/sp ace2.txt\nsimilarity index 100%\nrename from test/sp ace.txt\nrename to test/sp ace2.txt\n-- \n2.56.0\n\n\n",
  head("51c6d535536f17ac7c84625923ec014c12cf3175", "two"),
  "diff --git a/tail.txt b/tail.txt\nold mode 100644\nnew mode 100755\n-- \n2.56.0\n\n",
].join("");

const ADDED_AND_DELETED = [
  head("e1ab0c82a1f23cba27210002e5a4c0309e6feb73", "three"),
  'diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"\nnew file mode 100644\nindex 0000000..b680253\n--- /dev/null\n+++ "b/caf\\303\\251.txt"\n@@ -0,0 +1 @@\n+z\n',
  "diff --git a/test/sp ace2.txt b/test/sp ace2.txt\ndeleted file mode 100644\nindex 3f76760..0000000\n--- a/test/sp ace2.txt\t\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-old\n-name\n",
  "diff --git a/logo.png b/logo.png\nindex 1111111..2222222 100644\nBinary files a/logo.png and b/logo.png differ\n-- \n2.56.0\n",
].join("");

describe("the patch reader", () => {
  it("reads two commits with a binary patch, a missing trailing newline, a rename and a mode change", () => {
    const patch = readPatch(encoded(TWO_COMMITS));
    expect(patch.commits).toBe(2);
    expect(patch.files.map((file) => [file.commit, file.status, file.oldPath, file.newPath, file.binary])).toEqual([
      [1, "modified", "bin.dat", "bin.dat", true],
      [1, "modified", "tail.txt", "tail.txt", false],
      [1, "modified", "test/add.test.ts", "test/add.test.ts", false],
      [1, "renamed", "test/sp ace.txt", "test/sp ace2.txt", false],
      [2, "modified", "tail.txt", "tail.txt", false],
    ]);
    const tail = patch.files[1]?.hunks[0]?.lines;
    expect(tail).toEqual([
      { kind: "removed", text: "x", old: 1, new: null, noNewline: true },
      { kind: "added", text: "y", old: null, new: 1, noNewline: true },
    ]);
    const add = patch.files[2]?.hunks[0];
    expect([add?.oldStart, add?.oldLines, add?.newStart, add?.newLines]).toEqual([2, 5, 2, 5]);
    expect(add?.lines.filter((line) => line.kind !== "context")).toEqual([
      { kind: "removed", text: "  expect(add(2, 2)).toBe(4);", old: 5, new: null, noNewline: false },
      { kind: "added", text: "", old: null, new: 5, noNewline: false },
    ]);
    expect([patch.files[4]?.oldMode, patch.files[4]?.newMode]).toEqual(["100644", "100755"]);
  });

  it("reads a quoted UTF-8 name, a new file, a deleted file whose name has a space and a binary file without data", () => {
    const patch = readPatch(encoded(ADDED_AND_DELETED));
    expect(patch.files.map((file) => [file.status, file.oldPath, file.newPath, file.binary, file.hunks.length])).toEqual([
      ["added", null, "café.txt", false, 1],
      ["deleted", "test/sp ace2.txt", null, false, 1],
      ["modified", "logo.png", "logo.png", true, 0],
    ]);
  });

  it("reads a plain git diff with no mail header as one commit, and a traditional diff git apply would also apply", () => {
    const plain = readPatch(encoded("diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\n"));
    expect([plain.commits, plain.files[0]?.newPath]).toEqual([1, "x.ts"]);
    const hidden = readPatch(encoded(`${head("a".repeat(40), "hidden")}some words\n--- a/test/x.test.ts\n+++ b/test/x.test.ts\n@@ -1 +1 @@\n-expect(a).toBe(1);\n+a;\n`));
    expect(hidden.files.map((file) => [file.status, file.newPath])).toEqual([["modified", "test/x.test.ts"]]);
  });

  it("reads a hunk whose content holds lines that look like diff headers", () => {
    const patch = readPatch(encoded("diff --git a/a.patch b/a.patch\n--- a/a.patch\n+++ b/a.patch\n@@ -1,2 +1,2 @@\n-diff --git a/q b/q\n---- a/q\n+diff --git a/r b/r\n+--- a/r\n"));
    expect(patch.files).toHaveLength(1);
    expect(patch.files[0]?.hunks[0]?.lines.map((line) => line.text)).toEqual(["diff --git a/q b/q", "--- a/q", "diff --git a/r b/r", "--- a/r"]);
  });

  it("refuses a malformed patch as unreadable, never as a crash", () => {
    const cases = [
      "no diff here\n",
      "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n-a\n+b\n",
      "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n?a\n+b\n",
      "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ bad @@\n",
      "diff --git a/x b/x\n--- a/x\nnot plus\n",
      "diff --git a/x b/x\n",
      "diff --git a/x b/x\nold mode 12\n",
      "diff --git a/x b/x\nGIT binary patch\nnope\n",
      'diff --git "a/x\\q" "b/x"\nnew file mode 100644\n',
      "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n-b\n+c\n",
    ];
    for (const text of cases) {
      expect(() => readPatch(encoded(text)), text).toThrow(PatchUnreadable);
    }
    expect(() => readPatch(encoded("plain words\n"))).toThrow(NO_DIFF);
  });

  it("refuses a patch over its byte or line limit as too large, with the reason", () => {
    const big = new Uint8Array(MAX_PATCH_BYTES + 1);
    expect(() => readPatch(big)).toThrow(PatchTooLarge);
    expect(() => readPatch(big)).toThrow(tooManyBytes(MAX_PATCH_BYTES + 1));
    const lines = "\n".repeat(MAX_PATCH_LINES);
    expect(() => readPatch(encoded(lines))).toThrow(tooManyLines(MAX_PATCH_LINES + 1));
    expect(() => readPatch(encoded("\n".repeat(MAX_PATCH_LINES - 1)))).toThrow(NO_DIFF);
  });
});
