import { beforeEach, describe, expect, it } from 'vitest';
import { deleteImpl } from './delete-impl';
import { useFakeDrive, type FakeDrive } from '../test-support/fake-drive';
import { setInputs } from '../test-support/inputs';

const required = { 'google-service-account-credentials-json': '{"client_email":"tests@example.com"}' };

let drive: FakeDrive;

beforeEach(() => {
  drive = useFakeDrive();
});

describe('the delete action', () => {
  it('trashes the file given by ID', async () => {
    setInputs({ ...required, 'file-id': 'id-file' });

    await deleteImpl();

    expect(drive.findFileIDByName).not.toHaveBeenCalled();
    expect(drive.deleteFile).toHaveBeenCalledExactlyOnceWith('id-file');
  });

  it('looks the file up by path when no file ID is given', async () => {
    setInputs({ ...required, 'drive-file-path': 'builds/old-branch', 'google-drive-root-folder-id': 'id-root' });
    drive.findFileIDByName.mockResolvedValueOnce('id-builds').mockResolvedValueOnce('id-old-branch');

    await deleteImpl();

    expect(drive.deleteFile).toHaveBeenCalledExactlyOnceWith('id-old-branch');
  });

  it.each<{ description: string; target: Record<string, string> }>([
    { description: 'no file ID and no path', target: {} },
    { description: 'a path without a root folder ID', target: { 'drive-file-path': 'builds/old-branch' } },
    { description: 'a root folder ID without a path', target: { 'google-drive-root-folder-id': 'id-root' } },
  ])('rejects $description and deletes nothing', async ({ target }) => {
    setInputs({ ...required, ...target });

    await expect(deleteImpl()).rejects.toThrow('file ID or drive file path and root folder id is required');
    expect(drive.deleteFile).not.toHaveBeenCalled();
  });

  it('rejects when the path does not exist, and deletes nothing', async () => {
    setInputs({ ...required, 'drive-file-path': 'builds/old-branch', 'google-drive-root-folder-id': 'id-root' });

    await expect(deleteImpl()).rejects.toThrow('File not found: builds/old-branch');
    expect(drive.deleteFile).not.toHaveBeenCalled();
  });
});
