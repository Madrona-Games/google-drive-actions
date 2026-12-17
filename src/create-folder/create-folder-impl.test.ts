import { beforeEach, describe, expect, it } from 'vitest';
import * as core from '@actions/core';
import { createFolderImpl } from './create-folder-impl';
import { useFakeDrive, type FakeDrive } from '../test-support/fake-drive';
import { setInputs } from '../test-support/inputs';

let drive: FakeDrive;

/**
 * Makes the fake Drive behave as if it held the given folders, keyed by "parent ID/name".
 */
function driveContains(folders: Record<string, string>): void {
  drive.findFileIDByName.mockImplementation(async (parentID, name) => folders[`${parentID}/${name}`]);
}

beforeEach(() => {
  drive = useFakeDrive();
  drive.createFolder.mockImplementation(async (name) => `new-${name}`);
  setInputs({
    'google-service-account-credentials-json': '{"client_email":"tests@example.com"}',
    'google-drive-root-folder-id': 'id-root',
    'folder-path': 'builds/main',
  });
});

describe('the create-folder action', () => {
  it('reuses folders that already exist and sets folder-id to the last one', async () => {
    driveContains({ 'id-root/builds': 'id-builds', 'id-builds/main': 'id-main' });

    await createFolderImpl();

    expect(drive.createFolder).not.toHaveBeenCalled();
    expect(core.setOutput).toHaveBeenCalledWith('folder-id', 'id-main');
  });

  it('creates each missing folder inside the one before it', async () => {
    driveContains({});

    await createFolderImpl();

    expect(drive.createFolder).toHaveBeenNthCalledWith(1, 'builds', 'id-root');
    expect(drive.createFolder).toHaveBeenNthCalledWith(2, 'main', 'new-builds');
    expect(core.setOutput).toHaveBeenCalledWith('folder-id', 'new-main');
  });

  it('creates only the folders that are missing', async () => {
    driveContains({ 'id-root/builds': 'id-builds' });

    await createFolderImpl();

    expect(drive.createFolder).toHaveBeenCalledExactlyOnceWith('main', 'id-builds');
    expect(core.setOutput).toHaveBeenCalledWith('folder-id', 'new-main');
  });

  it('does not treat a Drive error as a missing folder', async () => {
    drive.findFileIDByName.mockRejectedValue(new Error('The caller does not have permission'));

    await expect(createFolderImpl()).rejects.toThrow('The caller does not have permission');
    expect(drive.createFolder).not.toHaveBeenCalled();
    expect(core.setOutput).not.toHaveBeenCalled();
  });
});
