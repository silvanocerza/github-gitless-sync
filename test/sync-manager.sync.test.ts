import test from "node:test";
import * as assert from "node:assert/strict";
import * as sinon from "sinon";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { Vault } from "../mock-obsidian";
import { loadModules } from "./helpers";

const { SyncManager, Logger, Settings } = loadModules();

// Known git blob SHAs for "hello\n" and "world\n".
const SHA_HELLO = "ce013625030ba8dba906f756967f9e9ca394464a";
const SHA_WORLD = "cc628ccd10742baea8241c5924df992b5c019f71";
const SHA_OTHER = "e45c9c2666d44e0327c1f9c239a74c508336053e";

const treeItem = (path: string, sha: string): any => ({
  path,
  mode: "100644",
  type: "blob",
  sha,
  size: 0,
  url: "",
});

const fileMeta = (path: string, sha: string): any => ({
  path,
  sha,
  dirty: false,
  justDownloaded: false,
  lastModified: 1000,
});

/**
 * Creates a SyncManager backed by a temp vault, with local metadata already
 * initialized (instead of runniing loadMetadata, which scans the vault).
 */
function makeSyncManager(settingsOverrides: any = {}) {
  const vaultRoot = mkdtempSync(join(tmpdir(), "gitless-sync-test-"));
  const vault: any = new Vault(vaultRoot);
  const logger: any = new Logger(vault, false);
  const settings = { ...Settings.DEFAULT_SETTINGS, ...settingsOverrides };
  const syncManager: any = new SyncManager(
    vault,
    settings,
    async () => [],
    logger,
  );
  syncManager.metadataStore.data = { lastSync: 0, files: {} };
  return { vaultRoot, syncManager };
}

/**
 * Stubs every GitHub API method on the SyncManager's client so syncImpl can run
 * without touching the network.
 */
function stubClient(
  syncManager: any,
  treeFiles: Record<string, any>,
  remoteMetadata: any,
  manifestSha: string,
  blobContents: Record<string, string>,
) {
  const client = syncManager.client;
  const stubs: any = {};

  stubs.getRepoContent = sinon
    .stub(client, "getRepoContent")
    .resolves({ files: treeFiles, sha: "tree-sha" });

  stubs.getBlob = sinon.stub(client, "getBlob").callsFake(async ({ sha }: any) => {
    if (sha in blobContents) {
      return { content: Buffer.from(blobContents[sha]).toString("base64") };
    }
    throw new Error(`Unexpected getBlob sha: ${sha}`);
  });

  stubs.createBlob = sinon.stub(client, "createBlob").resolves({ sha: "blob-sha" });
  stubs.createTree = sinon.stub(client, "createTree").resolves("new-tree-sha");
  stubs.getBranchHeadSha = sinon
    .stub(client, "getBranchHeadSha")
    .resolves("branch-head-sha");
  stubs.createCommit = sinon.stub(client, "createCommit").resolves("commit-sha");
  stubs.updateBranchHead = sinon.stub(client, "updateBranchHead").resolves();

  return stubs;
}

test("sync does not commit when only local downloads happen", async () => {
  const { vaultRoot, syncManager } = makeSyncManager();
  try {
    // Local file is unchanged ("hello\n"), remote has an external edit ("world\n").
    writeFileSync(join(vaultRoot, "note.md"), "hello\n");
    syncManager.metadataStore.data.files["note.md"] = fileMeta(
      "note.md",
      SHA_HELLO,
    );

    const manifestSha = "1".repeat(40);
    const treeFiles = {
      "note.md": treeItem("note.md", SHA_WORLD),
      ".obsidian/github-sync-metadata.json": treeItem(
        ".obsidian/github-sync-metadata.json",
        manifestSha,
      ),
    };
    const remoteMetadata = {
      lastSync: 1000,
      files: { "note.md": fileMeta("note.md", SHA_HELLO) },
    };

    const stubs = stubClient(
      syncManager,
      treeFiles,
      remoteMetadata,
      manifestSha,
      {
        [manifestSha]: JSON.stringify(remoteMetadata),
        [SHA_WORLD]: "world\n",
      },
    );

    await syncManager.syncImpl();

    // The file was pulled down but nothing was pushed, so no commit is created.
    assert.equal(readFileSync(join(vaultRoot, "note.md"), "utf8"), "world\n");
    assert.equal(stubs.createTree.callCount, 0);
    assert.equal(stubs.createCommit.callCount, 0);
    assert.equal(stubs.updateBranchHead.callCount, 0);
  } finally {
    sinon.restore();
    rmSync(vaultRoot, { recursive: true, force: true });
  }
});

test("sync commits when there is a local upload", async () => {
  const { vaultRoot, syncManager } = makeSyncManager();
  try {
    // Local file was edited ("world\n"), remote is still "hello\n".
    writeFileSync(join(vaultRoot, "note.md"), "world\n");
    syncManager.metadataStore.data.files["note.md"] = fileMeta(
      "note.md",
      SHA_HELLO,
    );

    const manifestSha = "2".repeat(40);
    const treeFiles = {
      "note.md": treeItem("note.md", SHA_HELLO),
      ".obsidian/github-sync-metadata.json": treeItem(
        ".obsidian/github-sync-metadata.json",
        manifestSha,
      ),
    };
    const remoteMetadata = {
      lastSync: 1000,
      files: { "note.md": fileMeta("note.md", SHA_HELLO) },
    };

    const stubs = stubClient(syncManager, treeFiles, remoteMetadata, manifestSha, {
      [manifestSha]: JSON.stringify(remoteMetadata),
    });

    await syncManager.syncImpl();

    // An upload changed the remote tree, so a commit must be created.
    assert.equal(stubs.createTree.callCount, 1);
    assert.equal(stubs.createCommit.callCount, 1);
    assert.equal(stubs.updateBranchHead.callCount, 1);
  } finally {
    sinon.restore();
    rmSync(vaultRoot, { recursive: true, force: true });
  }
});

test("overwriteLocal resolves conflicts by downloading the remote file", async () => {
  const { vaultRoot, syncManager } = makeSyncManager({
    conflictHandling: "overwriteLocal",
  });
  try {
    // Local was edited ("world\n"), remote was also edited ("other\n").
    writeFileSync(join(vaultRoot, "note.md"), "world\n");
    syncManager.metadataStore.data.files["note.md"] = fileMeta(
      "note.md",
      SHA_HELLO,
    );

    const manifestSha = "3".repeat(40);
    const treeFiles = {
      "note.md": treeItem("note.md", SHA_OTHER),
      ".obsidian/github-sync-metadata.json": treeItem(
        ".obsidian/github-sync-metadata.json",
        manifestSha,
      ),
    };
    const remoteMetadata = {
      lastSync: 1000,
      files: { "note.md": fileMeta("note.md", SHA_HELLO) },
    };

    const stubs = stubClient(syncManager, treeFiles, remoteMetadata, manifestSha, {
      [manifestSha]: JSON.stringify(remoteMetadata),
      [SHA_OTHER]: "other\n",
    });

    await syncManager.syncImpl();

    // The local file was overwritten with remote content, and nothing pushed.
    assert.equal(readFileSync(join(vaultRoot, "note.md"), "utf8"), "other\n");
    assert.equal(stubs.createTree.callCount, 0);
    assert.equal(stubs.createCommit.callCount, 0);
    assert.equal(stubs.updateBranchHead.callCount, 0);
  } finally {
    sinon.restore();
    rmSync(vaultRoot, { recursive: true, force: true });
  }
});

test("overwriteRemote resolves conflicts by uploading the local file", async () => {
  const { vaultRoot, syncManager } = makeSyncManager({
    conflictHandling: "overwriteRemote",
  });
  try {
    writeFileSync(join(vaultRoot, "note.md"), "world\n");
    syncManager.metadataStore.data.files["note.md"] = fileMeta(
      "note.md",
      SHA_HELLO,
    );

    const manifestSha = "4".repeat(40);
    const treeFiles = {
      "note.md": treeItem("note.md", SHA_OTHER),
      ".obsidian/github-sync-metadata.json": treeItem(
        ".obsidian/github-sync-metadata.json",
        manifestSha,
      ),
    };
    const remoteMetadata = {
      lastSync: 1000,
      files: { "note.md": fileMeta("note.md", SHA_HELLO) },
    };

    const stubs = stubClient(syncManager, treeFiles, remoteMetadata, manifestSha, {
      [manifestSha]: JSON.stringify(remoteMetadata),
      [SHA_OTHER]: "other\n",
    });

    await syncManager.syncImpl();

    // The local content is pushed, so a commit is created.
    assert.equal(stubs.createTree.callCount, 1);
    assert.equal(stubs.createCommit.callCount, 1);
    assert.equal(stubs.updateBranchHead.callCount, 1);
  } finally {
    sinon.restore();
    rmSync(vaultRoot, { recursive: true, force: true });
  }
});
test("sync skips a manifest download whose file is missing from the remote tree", async () => {
  const { vaultRoot, syncManager } = makeSyncManager();
  try {
    // The manifest lists ghost.md but the tree does not contain it.
    const manifestSha = "4".repeat(40);
    const treeFiles = {
      ".obsidian/github-sync-metadata.json": treeItem(
        ".obsidian/github-sync-metadata.json",
        manifestSha,
      ),
    };
    const remoteMetadata = {
      lastSync: 1000,
      files: { "ghost.md": fileMeta("ghost.md", SHA_HELLO) },
    };

    stubClient(syncManager, treeFiles, remoteMetadata, manifestSha, {
      [manifestSha]: JSON.stringify(remoteMetadata),
    });

    await assert.doesNotReject(() => syncManager.syncImpl());
    assert.equal(syncManager.metadataStore.data.files["ghost.md"], undefined);
  } finally {
    sinon.restore();
    rmSync(vaultRoot, { recursive: true, force: true });
  }
});
