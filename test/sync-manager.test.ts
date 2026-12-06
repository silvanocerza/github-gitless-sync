import test from "node:test";
import * as assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { Vault } from "../mock-obsidian";
import { loadModules } from "./helpers";

const { SyncManager, Logger, Settings } = loadModules();

function makeSyncManager() {
  const vaultRoot = mkdtempSync(join(tmpdir(), "gitless-test-"));
  // The mock Vault is a partial implementation of Obsidian's Vault, so we
  // treat it as `any` (the same way benchmark.ts sidesteps the type system).
  const vault: any = new Vault(vaultRoot);
  const logger = new Logger(vault, false);
  const onConflicts = async () => [];
  const syncManager = new SyncManager(
    vault,
    Settings.DEFAULT_SETTINGS,
    onConflicts,
    logger,
  );
  return { vaultRoot, vault, syncManager };
}

test("calculateSHA produces the same SHA as git blob hashing", async () => {
  const { vaultRoot, syncManager } = makeSyncManager();
  try {
    const filePath = "note.md";
    // "hello\n" is a known input, its git blob SHA is stable and well-known.
    writeFileSync(join(vaultRoot, filePath), "hello\n");
    const sha = await syncManager.calculateSHA(filePath);
    assert.equal(sha, "ce013625030ba8dba906f756967f9e9ca394464a");
  } finally {
    rmSync(vaultRoot, { recursive: true, force: true });
  }
});

test("calculateSHA returns null for a missing file", async () => {
  const { vaultRoot, syncManager } = makeSyncManager();
  try {
    const sha = await syncManager.calculateSHA("does-not-exist.md");
    assert.equal(sha, null);
  } finally {
    rmSync(vaultRoot, { recursive: true, force: true });
  }
});