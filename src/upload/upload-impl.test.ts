import { beforeEach, describe, expect, it } from 'vitest';
import * as core from '@actions/core';
import { uploadImpl } from './upload-impl';
import { useFakeDrive, type FakeDrive } from '../test-support/fake-drive';
import { setInputs } from '../test-support/inputs';

const credentials = '{"client_email":"tests@example.com"}';
const required = { 'google-service-account-credentials-json': credentials, 'file-path': 'out/build.zip' };

let drive: FakeDrive;

beforeEach(() => {
  drive = useFakeDrive();
  drive.uploadFile.mockResolvedValue('id-uploaded');
});

describe('the upload action', () => {
  it('uploads the file to the folder given by ID and sets file-id', async () => {
    setInputs({ ...required, 'destination-folder-id': 'id-folder' });

    await uploadImpl();

    expect(drive.authenticate).toHaveBeenCalledWith(credentials);
    expect(drive.findFileIDByName).not.toHaveBeenCalled();
    expect(drive.uploadFile).toHaveBeenCalledExactlyOnceWith('id-folder', 'out/build.zip');
    expect(core.setOutput).toHaveBeenCalledWith('file-id', 'id-uploaded');
  });

  it('looks up the destination folder by path when no folder ID is given', async () => {
    setInputs({ ...required, 'destination-folder-path': 'builds/main', 'google-drive-root-folder-id': 'id-root' });
    drive.findFileIDByName.mockResolvedValueOnce('id-builds').mockResolvedValueOnce('id-main');

    await uploadImpl();

    expect(drive.uploadFile).toHaveBeenCalledExactlyOnceWith('id-main', 'out/build.zip');
  });

  it.each<{ description: string; destination: Record<string, string> }>([
    { description: 'no destination', destination: {} },
    { description: 'a folder path without a root folder ID', destination: { 'destination-folder-path': 'builds' } },
    {
      description: 'a root folder ID without a folder path',
      destination: { 'google-drive-root-folder-id': 'id-root' },
    },
  ])('rejects $description and uploads nothing', async ({ destination }) => {
    setInputs({ ...required, ...destination });

    await expect(uploadImpl()).rejects.toThrow('file ID or drive path and root folder id is required');
    expect(drive.uploadFile).not.toHaveBeenCalled();
  });

  it('rejects when the destination folder path does not exist', async () => {
    setInputs({ ...required, 'destination-folder-path': 'builds/main', 'google-drive-root-folder-id': 'id-root' });

    await expect(uploadImpl()).rejects.toThrow('File not found: builds/main');
    expect(drive.uploadFile).not.toHaveBeenCalled();
  });

  it('rejects when the upload fails, without setting file-id', async () => {
    setInputs({ ...required, 'destination-folder-id': 'id-folder' });
    drive.uploadFile.mockRejectedValue(new Error('The user does not have sufficient permissions for this file.'));

    await expect(uploadImpl()).rejects.toThrow('The user does not have sufficient permissions for this file.');
    expect(core.setOutput).not.toHaveBeenCalled();
  });
});
