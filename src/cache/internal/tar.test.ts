import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTar, extractTar } from './tar';
import { getCacheFileName } from './cache-utils';
import { CompressionMethod } from '../constants';

// These tests run the real tar, with gzip. CI runs them on Linux, Windows and macOS, so they cover the tar each of
// those picks: GNU tar on Linux, Git's GNU tar on Windows, and GNU or BSD tar on macOS. The zstd branches are not
// covered.

let scratch: string;

/**
 * Creates a workspace holding a Library folder to cache and one file that is not cached.
 */
function createWorkspace(name: string): string {
  const workspace = path.join(scratch, name);
  fs.mkdirSync(path.join(workspace, 'Library', 'nested'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'Library', 'asset.txt'), 'asset');
  fs.writeFileSync(path.join(workspace, 'Library', 'nested', 'deep.txt'), 'deep');
  fs.writeFileSync(path.join(workspace, 'notes.txt'), 'not cached');
  vi.stubEnv('GITHUB_WORKSPACE', workspace);

  return workspace;
}

/**
 * Archives Library, deletes it, restores it from the archive, and returns the path of the archive.
 */
async function archiveAndRestore(workspace: string, key: string): Promise<string> {
  const archiveFolder = path.join(scratch, 'archive');
  fs.mkdirSync(archiveFolder);
  const archivePath = path.join(archiveFolder, getCacheFileName(key, CompressionMethod.Gzip));

  await createTar(archiveFolder, ['Library'], CompressionMethod.Gzip, key);
  fs.rmSync(path.join(workspace, 'Library'), { recursive: true });
  await extractTar(archivePath, CompressionMethod.Gzip, key);

  return archivePath;
}

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'tar-test-'));
});

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
});

describe('createTar and extractTar', () => {
  it('archive the listed paths and restore them into the workspace', async () => {
    const workspace = createWorkspace('workspace');

    const archivePath = await archiveAndRestore(workspace, 'Library-Linux-abc');

    expect(fs.statSync(archivePath).size).toBeGreaterThan(0);
    expect(fs.readFileSync(path.join(workspace, 'Library', 'asset.txt'), 'utf8')).toBe('asset');
    expect(fs.readFileSync(path.join(workspace, 'Library', 'nested', 'deep.txt'), 'utf8')).toBe('deep');
  });

  it('work when the key and the workspace path contain spaces', async () => {
    const workspace = createWorkspace('work space');

    await archiveAndRestore(workspace, 'Library Linux abc');

    expect(fs.readFileSync(path.join(workspace, 'Library', 'asset.txt'), 'utf8')).toBe('asset');
    expect(fs.readFileSync(path.join(workspace, 'Library', 'nested', 'deep.txt'), 'utf8')).toBe('deep');
  });

  it('refuse a key containing a double quote, which could otherwise add options to the tar command', async () => {
    createWorkspace('workspace');
    const archiveFolder = path.join(scratch, 'archive');
    fs.mkdirSync(archiveFolder);

    // If the quote ended the quoting early, tar would run this script at its first checkpoint.
    const marker = path.join(scratch, 'marker');
    const script = path.join(scratch, 'mark.sh');
    fs.writeFileSync(script, `#!/bin/sh\ntouch "${marker}"\n`, { mode: 0o755 });
    const key = `Library" --checkpoint=1 --checkpoint-action=exec=${script} "x`;

    await expect(createTar(archiveFolder, ['Library'], CompressionMethod.Gzip, key)).rejects.toThrow('double quote');
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('refuse an archive whose name contains a double quote, such as a file someone put in the cache folder', async () => {
    createWorkspace('workspace');
    const archivePath = path.join(scratch, 'Library" --checkpoint=1 "x.tgz');

    await expect(extractTar(archivePath, CompressionMethod.Gzip, 'Library')).rejects.toThrow('double quote');
  });

  it('reject when tar fails', async () => {
    createWorkspace('workspace');
    const missingArchive = path.join(scratch, 'missing.tgz');

    await expect(extractTar(missingArchive, CompressionMethod.Gzip, 'missing')).rejects.toThrow('failed with error');
  });
});
