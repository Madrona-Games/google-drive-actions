import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as core from '@actions/core';
import path from 'node:path';
import { restoreCache, saveCache } from './cache';
import * as utils from './cache-utils';
import { createTar, extractTar } from './tar';
import { CompressionMethod } from '../constants';
import { useFakeDrive, type FakeDrive } from '../../test-support/fake-drive';
import { setInputs } from '../../test-support/inputs';

vi.mock('./tar', () => ({ createTar: vi.fn(), extractTar: vi.fn(), listTar: vi.fn() }));
vi.mock(import('./cache-utils'), async (importOriginal) => ({
  ...(await importOriginal()),
  getCompressionMethod: vi.fn(),
  createTemporaryDirectory: vi.fn(),
  getArchiveFileSizeInBytes: vi.fn(),
  unlinkFile: vi.fn(),
  resolvePaths: vi.fn(),
}));

const temporaryDirectory = path.join('runner-temp', 'archive');

let drive: FakeDrive;

/**
 * Makes the fake cache folder hold the given archives, newest first, which is the order Drive lists them in.
 */
function driveHolds(...names: string[]): void {
  drive.getFilesInFolder.mockResolvedValue(names.map((name) => ({ id: `id:${name}`, name })));
}

beforeEach(() => {
  drive = useFakeDrive();
  driveHolds();
  vi.mocked(utils.getCompressionMethod).mockResolvedValue(CompressionMethod.Gzip);
  vi.mocked(utils.createTemporaryDirectory).mockResolvedValue(temporaryDirectory);
  vi.mocked(utils.getArchiveFileSizeInBytes).mockReturnValue(2048);
  vi.mocked(utils.resolvePaths).mockResolvedValue(['Library']);
  setInputs({ 'google-service-account-credentials-json': '{"client_email":"tests@example.com"}' });
});

describe('restoreCache', () => {
  it.each([
    {
      description: 'more than 10 keys',
      primaryKey: 'Library-Linux-abc',
      restoreKeys: Array.from({ length: 10 }, (_, index) => `Library-${index}`),
      message: 'Keys are limited to a maximum of 10',
    },
    {
      description: 'a key longer than 512 characters',
      primaryKey: 'k'.repeat(513),
      restoreKeys: [],
      message: 'cannot be larger than 512 characters',
    },
    {
      description: 'a key containing a comma',
      primaryKey: 'Library,Linux',
      restoreKeys: [],
      message: 'cannot contain commas',
    },
    {
      description: 'a restore key containing a double quote',
      primaryKey: 'Library-Linux-abc',
      restoreKeys: ['Library"Linux'],
      message: 'cannot contain double quotes',
    },
  ])('rejects $description before contacting Drive', async ({ primaryKey, restoreKeys, message }) => {
    await expect(restoreCache('id-folder', primaryKey, false, restoreKeys)).rejects.toThrow(message);
    expect(drive.getFilesInFolder).not.toHaveBeenCalled();
  });

  it('returns nothing when no archive in the folder matches', async () => {
    driveHolds('Library-macOS-abc.tgz');

    expect(await restoreCache('id-folder', 'Library-Linux-abc', false)).toBeUndefined();
    expect(drive.downloadFile).not.toHaveBeenCalled();
  });

  it('downloads and extracts the archive that matches the key, then removes the download', async () => {
    driveHolds('Library-Linux-abc.tgz');
    const archivePath = path.join(temporaryDirectory, 'Library-Linux-abc.tgz');

    const restoredKey = await restoreCache('id-folder', 'Library-Linux-abc', false);

    expect(restoredKey).toBe('Library-Linux-abc');
    expect(drive.getFilesInFolder).toHaveBeenCalledWith('id-folder');
    expect(drive.downloadFile).toHaveBeenCalledExactlyOnceWith('id:Library-Linux-abc.tgz', archivePath);
    expect(extractTar).toHaveBeenCalledExactlyOnceWith(archivePath, CompressionMethod.Gzip, 'Library-Linux-abc');
    expect(drive.updateDescription).toHaveBeenCalledWith(
      'id:Library-Linux-abc.tgz',
      expect.stringMatching(/^last restored: /),
    );
    expect(utils.unlinkFile).toHaveBeenCalledWith(archivePath);
  });

  it('prefers an exact match on the key over a newer archive whose name only starts with it', async () => {
    driveHolds('Library-Linux-abc-2.tgz', 'Library-Linux-abc.tgz');

    const restoredKey = await restoreCache('id-folder', 'Library-Linux-abc', false, ['Library-Linux-']);

    expect(restoredKey).toBe('Library-Linux-abc');
    expect(drive.downloadFile).toHaveBeenCalledExactlyOnceWith('id:Library-Linux-abc.tgz', expect.any(String));
  });

  it("falls back to the newest archive that starts with the key, and reports that archive's own key", async () => {
    driveHolds('Library-Linux-abc-2.tgz', 'Library-Linux-abc-1.tgz');

    const restoredKey = await restoreCache('id-folder', 'Library-Linux-abc', false);

    expect(restoredKey).toBe('Library-Linux-abc-2');
    expect(drive.downloadFile).toHaveBeenCalledExactlyOnceWith('id:Library-Linux-abc-2.tgz', expect.any(String));
  });

  it('matches the key with its letter case, since Drive keeps build and BUILD as different files', async () => {
    driveHolds('build.tgz', 'BUILD.tgz');

    const restoredKey = await restoreCache('id-folder', 'BUILD', false);

    expect(restoredKey).toBe('BUILD');
    expect(drive.downloadFile).toHaveBeenCalledExactlyOnceWith('id:BUILD.tgz', expect.any(String));
  });

  it("matches a prefix against each cache's key, not against its file extension", async () => {
    driveHolds('build.tgz', 'build-old.tgz');

    const restoredKey = await restoreCache('id-folder', 'build.t', false, ['build-']);

    expect(restoredKey).toBe('build-old');
    expect(drive.downloadFile).toHaveBeenCalledExactlyOnceWith('id:build-old.tgz', expect.any(String));
  });

  it('tries the restore keys in the order given when the key matches nothing', async () => {
    driveHolds('Library-macOS-1.tgz', 'Library-Linux-1.tgz');

    const restoredKey = await restoreCache('id-folder', 'Library-Linux-new', false, ['Library-Linux-', 'Library-']);

    expect(restoredKey).toBe('Library-Linux-1');
    expect(drive.downloadFile).toHaveBeenCalledExactlyOnceWith('id:Library-Linux-1.tgz', expect.any(String));
  });

  it('only looks the archive up when lookupOnly is set', async () => {
    driveHolds('Library-Linux-abc.tgz');

    expect(await restoreCache('id-folder', 'Library-Linux-abc', true)).toBe('Library-Linux-abc');
    expect(drive.downloadFile).not.toHaveBeenCalled();
    expect(extractTar).not.toHaveBeenCalled();
  });

  it('warns and reports a miss when Drive fails, because a cache problem must not fail the job', async () => {
    drive.getFilesInFolder.mockRejectedValue(new Error('Rate limit exceeded'));

    expect(await restoreCache('id-folder', 'Library-Linux-abc', false)).toBeUndefined();
    expect(core.warning).toHaveBeenCalledWith('Failed to restore: Rate limit exceeded');
  });

  it('removes the download even when extraction fails', async () => {
    driveHolds('Library-Linux-abc.tgz');
    vi.mocked(extractTar).mockRejectedValue(new Error('tar failed with error: exit code 2'));

    expect(await restoreCache('id-folder', 'Library-Linux-abc', false)).toBeUndefined();
    expect(utils.unlinkFile).toHaveBeenCalledWith(path.join(temporaryDirectory, 'Library-Linux-abc.tgz'));
  });
});

describe('saveCache', () => {
  const archivePath = path.join(temporaryDirectory, 'Library-Linux-abc.tgz');

  it('rejects an empty list of paths', async () => {
    await expect(saveCache('id-folder', [], 'Library-Linux-abc')).rejects.toThrow(
      'At least one directory or file path is required',
    );
  });

  it('rejects when none of the paths exist, and uploads nothing', async () => {
    vi.mocked(utils.resolvePaths).mockResolvedValue([]);

    await expect(saveCache('id-folder', ['Library'], 'Library-Linux-abc')).rejects.toThrow(
      'do(es) not exist, hence no cache is being saved',
    );
    expect(drive.uploadFile).not.toHaveBeenCalled();
  });

  it('archives the paths, uploads the archive, then removes it', async () => {
    const result = await saveCache('id-folder', ['Library'], 'Library-Linux-abc');

    expect(createTar).toHaveBeenCalledExactlyOnceWith(
      temporaryDirectory,
      ['Library'],
      CompressionMethod.Gzip,
      'Library-Linux-abc',
    );
    expect(drive.uploadFile).toHaveBeenCalledExactlyOnceWith('id-folder', archivePath);
    expect(utils.unlinkFile).toHaveBeenCalledWith(archivePath);
    expect(result, 'a result of -1 means the cache was not saved').not.toBe(-1);
  });

  it('warns and reports "not saved" when the upload fails', async () => {
    drive.uploadFile.mockRejectedValue(new Error('The user has exceeded their Drive storage quota'));

    expect(await saveCache('id-folder', ['Library'], 'Library-Linux-abc')).toBe(-1);
    expect(core.warning).toHaveBeenCalledWith('Failed to save: The user has exceeded their Drive storage quota');
    expect(utils.unlinkFile).toHaveBeenCalledWith(archivePath);
  });
});
