import test from "node:test";
import * as assert from "node:assert/strict";
import { loadModules } from "./helpers";

const { Utils } = loadModules();

test("hasTextExtension detects known text extensions", () => {
  assert.equal(Utils.hasTextExtension("note.md"), true);
  assert.equal(Utils.hasTextExtension("data.json"), true);
  assert.equal(Utils.hasTextExtension("script.js"), true);
  assert.equal(Utils.hasTextExtension("style.css"), true);
  assert.equal(Utils.hasTextExtension("data.csv"), true);
  assert.equal(Utils.hasTextExtension("log.txt"), true);
});

test("hasTextExtension returns false for binary files", () => {
  assert.equal(Utils.hasTextExtension("image.png"), false);
  assert.equal(Utils.hasTextExtension("document.pdf"), false);
  assert.equal(Utils.hasTextExtension("archive.zip"), false);
});

test("decodeBase64String handles plain ASCII", () => {
  assert.equal(Utils.decodeBase64String("aGVsbG8="), "hello");
});

test("decodeBase64String handles multi-byte UTF-8", () => {
  // "🚀" is 4 bytes in UTF-8 and encodes to 8 base64 characters.
  assert.equal(Utils.decodeBase64String("8J+agA=="), "🚀");
});