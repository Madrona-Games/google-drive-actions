import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as core from '@actions/core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFolderImpl } from './create-folder/create-folder-impl';
import { uploadImpl } from './upload/upload-impl';
import { findImpl } from './find/find-impl';
import { downloadImpl } from './download/download-impl';
import { deleteImpl } from './delete/delete-impl';
import { InMemoryDrive, useInMemoryDrive } from './test-support/in-memory-drive';
import { setInputs } from './test-support/inputs';

// These tests run the actions against a model of Drive that keeps what they create, and check the folder tree
// that results. They guard how the actions turn a path such as "builds/main/app.zip" into nested folders.

const credentials = { 'google-service-account-credentials-json': '{"client_email":"tests@example.com"}' };

let drive: InMemoryDrive;
let scratch: string;

/**
 * Runs an action with only the given inputs set, as one workflow step would, and returns the outputs it set.
 */
async function run(action: () => Promise<unknown>, inputs: Record<string, string>): Promise<Record<string, unknown>> {
  vi.unstubAllEnvs();
  vi.mocked(core.setOutput).mockClear();
  setInputs({ ...credentials, ...inputs });
  await action();

  return Object.fromEntries(vi.mocked(core.setOutput).mock.calls);
}

function createFolder(folderPath: string, root = drive.rootFolderId): Promise<Record<string, unknown>> {
  return run(createFolderImpl, { 'folder-path': folderPath, 'google-drive-root-folder-id': root });
}

function find(drivePath: string): Promise<Record<string, unknown>> {
  return run(findImpl, { 'drive-path': drivePath, 'google-drive-root-folder-id': drive.rootFolderId });
}

async function findID(drivePath: string): Promise<unknown> {
  const outputs = await find(drivePath);

  return outputs['file-id'];
}

/**
 * Writes a file on the "runner" to upload.
 */
function localFile(name: string, content: string): string {
  const filePath = path.join(scratch, name);
  fs.writeFileSync(filePath, content);

  return filePath;
}

beforeEach(() => {
  drive = useInMemoryDrive();
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'folder-structure-test-'));
});

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
});

describe('create-folder', () => {
  it('creates each missing folder inside the one before it', async () => {
    const outputs = await createFolder('builds/main/2026');

    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/2026/']);
    expect(outputs['folder-id']).toBe(drive.idOf('builds/main/2026'));
  });

  it('changes nothing when run again for the same path', async () => {
    const first = await createFolder('builds/main/2026');
    const second = await createFolder('builds/main/2026');

    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/2026/']);
    expect(second['folder-id']).toBe(first['folder-id']);
  });

  it('shares the folders that two paths have in common', async () => {
    await createFolder('builds/main/windows');
    await createFolder('builds/main/linux');

    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/linux/', 'builds/main/windows/']);
  });

  it('creates only the levels that are missing below an existing folder', async () => {
    const existingBuilds = drive.create('builds/');

    await createFolder('builds/main/2026');

    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/2026/']);
    expect(drive.idOf('builds')).toBe(existingBuilds);
  });

  it('keeps folders with the same name at different levels apart', async () => {
    await createFolder('builds/builds/builds');

    expect(drive.paths()).toEqual(['builds/', 'builds/builds/', 'builds/builds/builds/']);
  });

  it('looks for each folder only inside the folder before it', async () => {
    const windows = await createFolder('windows/latest');
    const linux = await createFolder('linux/latest');

    expect(drive.paths()).toEqual(['linux/', 'linux/latest/', 'windows/', 'windows/latest/']);
    expect(windows['folder-id']).toBe(drive.idOf('windows/latest'));
    expect(linux['folder-id']).toBe(drive.idOf('linux/latest'));
  });

  it('ignores leading, trailing and repeated slashes', async () => {
    await createFolder('/builds//main/');

    expect(drive.paths()).toEqual(['builds/', 'builds/main/']);
  });

  it('starts from the folder given as the root', async () => {
    const team = drive.create('team/');

    await createFolder('builds/main', team);

    expect(drive.paths()).toEqual(['team/', 'team/builds/', 'team/builds/main/']);
  });
});

describe('upload', () => {
  it('puts the file in the folder at the end of destination-folder-path', async () => {
    drive.create('builds/main/');

    const outputs = await run(uploadImpl, {
      'file-path': localFile('app.zip', 'build'),
      'destination-folder-path': 'builds/main',
      'google-drive-root-folder-id': drive.rootFolderId,
    });

    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/app.zip']);
    expect(outputs['file-id']).toBe(drive.idOf('builds/main/app.zip'));
  });

  it('fails, and creates nothing, when a folder on the way is missing', async () => {
    drive.create('builds/');

    const upload = run(uploadImpl, {
      'file-path': localFile('app.zip', 'build'),
      'destination-folder-path': 'builds/missing/main',
      'google-drive-root-folder-id': drive.rootFolderId,
    });

    await expect(upload).rejects.toThrow('File not found: builds/missing/main');
    expect(drive.paths()).toEqual(['builds/']);
  });
});

describe('find', () => {
  it('finds every level of a nested path', async () => {
    drive.create('builds/main/app.zip');

    expect(await findID('builds')).toBe(drive.idOf('builds'));
    expect(await findID('builds/main')).toBe(drive.idOf('builds/main'));
    expect(await findID('builds/main/app.zip')).toBe(drive.idOf('builds/main/app.zip'));
  });

  it('finds the file in the right folder when other folders hold a file with the same name', async () => {
    drive.create('builds/windows/app.zip');
    drive.create('builds/linux/app.zip');

    expect(await findID('builds/linux/app.zip')).toBe(drive.idOf('builds/linux/app.zip'));
    expect(await findID('builds/windows/app.zip')).toBe(drive.idOf('builds/windows/app.zip'));
  });

  it('reports nothing, and creates nothing, when a folder on the way is missing', async () => {
    drive.create('builds/main/app.zip');

    expect(await find('builds/missing/app.zip')).toEqual({});
    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/app.zip']);
  });
});

describe('download', () => {
  it('downloads the file at a nested path, not a file with the same name elsewhere', async () => {
    drive.create('builds/windows/app.zip', 'windows build');
    drive.create('builds/linux/app.zip', 'linux build');

    await run(downloadImpl, {
      'drive-path': 'builds/linux/app.zip',
      'google-drive-root-folder-id': drive.rootFolderId,
      'destination-path': scratch,
    });

    expect(fs.readFileSync(path.join(scratch, 'app.zip'), 'utf8')).toBe('linux build');
  });
});

describe('delete', () => {
  it('trashes only the file at the end of the path, and keeps the folders around it', async () => {
    drive.create('builds/main/app.zip');
    drive.create('builds/main/other.zip');

    await run(deleteImpl, {
      'drive-file-path': 'builds/main/app.zip',
      'google-drive-root-folder-id': drive.rootFolderId,
    });

    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/other.zip']);
  });

  it('fails, and trashes nothing, when a folder on the way is missing', async () => {
    drive.create('builds/main/app.zip');

    const deletion = run(deleteImpl, {
      'drive-file-path': 'builds/missing/app.zip',
      'google-drive-root-folder-id': drive.rootFolderId,
    });

    await expect(deletion).rejects.toThrow('File not found: builds/missing/app.zip');
    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/app.zip']);
  });
});

describe('the actions together', () => {
  it('create, upload, find, download and delete through the same nested folders', async () => {
    const created = await createFolder('releases/2026/12');
    const uploaded = await run(uploadImpl, {
      'file-path': localFile('notes.txt', 'release notes'),
      'destination-folder-path': 'releases/2026/12',
      'google-drive-root-folder-id': drive.rootFolderId,
    });
    const found = await find('releases/2026/12/notes.txt');
    await run(downloadImpl, {
      'drive-path': 'releases/2026/12/notes.txt',
      'google-drive-root-folder-id': drive.rootFolderId,
      'destination-path': scratch,
      'download-name': 'downloaded.txt',
    });

    expect(created['folder-id']).toBe(drive.idOf('releases/2026/12'));
    expect(found['file-id']).toBe(uploaded['file-id']);
    expect(fs.readFileSync(path.join(scratch, 'downloaded.txt'), 'utf8')).toBe('release notes');
    expect(drive.paths()).toEqual(['releases/', 'releases/2026/', 'releases/2026/12/', 'releases/2026/12/notes.txt']);

    await run(deleteImpl, { 'file-id': String(found['file-id']) });

    expect(drive.paths()).toEqual(['releases/', 'releases/2026/', 'releases/2026/12/']);
  });
});
