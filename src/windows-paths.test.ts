import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as core from '@actions/core';
import fs from 'node:fs';
import os from 'node:os';
import { createFolderImpl } from './create-folder/create-folder-impl';
import { uploadImpl } from './upload/upload-impl';
import { findImpl } from './find/find-impl';
import { downloadImpl } from './download/download-impl';
import { deleteImpl } from './delete/delete-impl';
import { InMemoryDrive, useInMemoryDrive } from './test-support/in-memory-drive';
import { useFakeDrive } from './test-support/fake-drive';
import { setInputs } from './test-support/inputs';

// On Windows, a step may write a Drive path with backslashes, such as "builds\main\app.zip". The actions treat "\" as
// a separator there, because it is the Windows path separator. These tests make the code under test see the Windows
// path module, so they check that handling on every platform. CI also runs every test on a real Windows runner.
vi.mock('node:path', async (importOriginal) => {
  const actualPath = await importOriginal<typeof import('node:path')>();

  return { ...actualPath.win32, default: actualPath.win32 };
});

// Files on this machine still need this machine's own path rules.
const localPath = await vi.importActual<typeof import('node:path')>('node:path');

const credentials = { 'google-service-account-credentials-json': '{"client_email":"tests@example.com"}' };

let scratch: string;

async function run(action: () => Promise<unknown>, inputs: Record<string, string>): Promise<Record<string, unknown>> {
  vi.unstubAllEnvs();
  vi.mocked(core.setOutput).mockClear();
  setInputs({ ...credentials, ...inputs });
  await action();

  return Object.fromEntries(vi.mocked(core.setOutput).mock.calls);
}

beforeEach(() => {
  scratch = fs.mkdtempSync(localPath.join(os.tmpdir(), 'windows-paths-test-'));
});

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
});

describe('Drive paths written with backslashes, on Windows', () => {
  let drive: InMemoryDrive;

  beforeEach(() => {
    drive = useInMemoryDrive();
  });

  it('create-folder creates one folder per segment', async () => {
    const outputs = await run(createFolderImpl, {
      'folder-path': String.raw`builds\main\2026`,
      'google-drive-root-folder-id': drive.rootFolderId,
    });

    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/2026/']);
    expect(outputs['folder-id']).toBe(drive.idOf('builds/main/2026'));
  });

  it('create-folder treats a mix of slashes and backslashes the same way', async () => {
    drive.create('builds/main/');

    await run(createFolderImpl, {
      'folder-path': String.raw`builds/main\2026`,
      'google-drive-root-folder-id': drive.rootFolderId,
    });

    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/2026/']);
  });

  it('find follows the path one folder at a time', async () => {
    drive.create('builds/main/app.zip');

    const outputs = await run(findImpl, {
      'drive-path': String.raw`builds\main\app.zip`,
      'google-drive-root-folder-id': drive.rootFolderId,
    });

    expect(outputs['file-id']).toBe(drive.idOf('builds/main/app.zip'));
  });

  it('upload puts the file in the folder at the end of destination-folder-path', async () => {
    drive.create('builds/main/');
    const localFile = localPath.join(scratch, 'app.zip');
    fs.writeFileSync(localFile, 'build');

    await run(uploadImpl, {
      'file-path': localFile,
      'destination-folder-path': String.raw`builds\main`,
      'google-drive-root-folder-id': drive.rootFolderId,
    });

    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/app.zip']);
  });

  it('delete trashes the file at the end of the path', async () => {
    drive.create('builds/main/app.zip');
    drive.create('builds/main/other.zip');

    await run(deleteImpl, {
      'drive-file-path': String.raw`builds\main\app.zip`,
      'google-drive-root-folder-id': drive.rootFolderId,
    });

    expect(drive.paths()).toEqual(['builds/', 'builds/main/', 'builds/main/other.zip']);
  });
});

describe('download by a path written with backslashes, on Windows', () => {
  it('names the file after the last segment of the path when download-name is not given', async () => {
    const drive = useFakeDrive();
    drive.findFileIDByName
      .mockResolvedValueOnce('id-builds')
      .mockResolvedValueOnce('id-linux')
      .mockResolvedValueOnce('id-file');

    await run(downloadImpl, {
      'drive-path': String.raw`builds\linux\app.zip`,
      'google-drive-root-folder-id': 'id-root',
      'destination-path': 'downloads',
    });

    expect(drive.findFileIDByName.mock.calls).toEqual([
      ['id-root', 'builds'],
      ['id-builds', 'linux'],
      ['id-linux', 'app.zip'],
    ]);
    expect(drive.downloadFile).toHaveBeenCalledExactlyOnceWith('id-file', localPath.win32.join('downloads', 'app.zip'));
  });
});
