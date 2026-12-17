import { beforeEach, describe, expect, it } from 'vitest';
import * as core from '@actions/core';
import { findFileID, findImpl } from './find-impl';
import { FileNotFoundException } from '../core/exceptions';
import { useFakeDrive, type FakeDrive } from '../test-support/fake-drive';
import { setInputs } from '../test-support/inputs';

let drive: FakeDrive;

beforeEach(() => {
  drive = useFakeDrive();
});

describe('findFileID', () => {
  it('walks a Drive path one folder at a time', async () => {
    drive.findFileIDByName.mockResolvedValueOnce('id-builds').mockResolvedValueOnce('id-main');

    const fileID = await findFileID('builds/main', 'id-root', drive);

    expect(drive.findFileIDByName).toHaveBeenNthCalledWith(1, 'id-root', 'builds');
    expect(drive.findFileIDByName).toHaveBeenNthCalledWith(2, 'id-builds', 'main');
    expect(fileID).toBe('id-main');
  });

  it('ignores leading, trailing and repeated slashes', async () => {
    drive.findFileIDByName.mockResolvedValueOnce('id-builds').mockResolvedValueOnce('id-main');

    const fileID = await findFileID('/builds//main/', 'id-root', drive);

    expect(drive.findFileIDByName).toHaveBeenCalledTimes(2);
    expect(fileID).toBe('id-main');
  });

  it('stops at the first missing segment and names the whole path', async () => {
    drive.findFileIDByName.mockResolvedValueOnce('id-builds');

    const lookup = findFileID('builds/missing/file.zip', 'id-root', drive);

    await expect(lookup).rejects.toThrow(FileNotFoundException);
    await expect(lookup).rejects.toThrow('File not found: builds/missing/file.zip');
    expect(drive.findFileIDByName).toHaveBeenCalledTimes(2);
  });
});

describe('the find action', () => {
  beforeEach(() => {
    setInputs({
      'google-service-account-credentials-json': '{"client_email":"tests@example.com"}',
      'google-drive-root-folder-id': 'id-root',
      'drive-path': 'builds/main',
    });
  });

  it('signs in and sets file-id to the ID of the last path segment', async () => {
    drive.findFileIDByName.mockResolvedValueOnce('id-builds').mockResolvedValueOnce('id-main');

    await findImpl();

    expect(drive.authenticate).toHaveBeenCalledWith('{"client_email":"tests@example.com"}');
    expect(core.setOutput).toHaveBeenCalledWith('file-id', 'id-main');
  });

  it('succeeds without setting file-id when the path does not exist', async () => {
    await findImpl();

    expect(core.setOutput).not.toHaveBeenCalled();
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it('rejects when Drive returns an error, so the failure is not mistaken for a missing file', async () => {
    drive.findFileIDByName.mockRejectedValue(new Error('The caller does not have permission'));

    await expect(findImpl()).rejects.toThrow('The caller does not have permission');
    expect(core.setOutput).not.toHaveBeenCalled();
  });
});
