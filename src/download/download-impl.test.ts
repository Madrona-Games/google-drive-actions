import { beforeEach, describe, expect, it } from 'vitest';
import path from 'node:path';
import { downloadImpl } from './download-impl';
import { useFakeDrive, type FakeDrive } from '../test-support/fake-drive';
import { setInputs } from '../test-support/inputs';

const required = {
  'google-service-account-credentials-json': '{"client_email":"tests@example.com"}',
  'destination-path': 'downloads',
};
const byPath = { 'drive-path': 'builds/Windows.zip', 'google-drive-root-folder-id': 'id-root' };

let drive: FakeDrive;

beforeEach(() => {
  drive = useFakeDrive();
});

describe('the download action', () => {
  it('downloads a file found by path and saves it under download-name', async () => {
    setInputs({ ...required, ...byPath, 'download-name': 'StandaloneWindows64.zip' });
    drive.findFileIDByName.mockResolvedValueOnce('id-builds').mockResolvedValueOnce('id-file');

    await downloadImpl();

    expect(drive.downloadFile).toHaveBeenCalledExactlyOnceWith(
      'id-file',
      path.join('downloads', 'StandaloneWindows64.zip'),
    );
  });

  it('names the file after the last path segment when download-name is not given', async () => {
    setInputs({ ...required, ...byPath });
    drive.findFileIDByName.mockResolvedValueOnce('id-builds').mockResolvedValueOnce('id-file');

    await downloadImpl();

    expect(drive.downloadFile).toHaveBeenCalledExactlyOnceWith('id-file', path.join('downloads', 'Windows.zip'));
  });

  it('downloads by file ID and uses the name the file has in Drive', async () => {
    setInputs({ ...required, 'file-id': 'id-file' });
    drive.getNameFromID.mockResolvedValue('report.pdf');

    await downloadImpl();

    expect(drive.findFileIDByName).not.toHaveBeenCalled();
    expect(drive.getNameFromID).toHaveBeenCalledWith('id-file');
    expect(drive.downloadFile).toHaveBeenCalledExactlyOnceWith('id-file', path.join('downloads', 'report.pdf'));
  });

  it('names a file chosen by file ID after its name in Drive, even when drive-path is also given', async () => {
    setInputs({ ...required, ...byPath, 'file-id': 'id-file' });
    drive.getNameFromID.mockResolvedValue('report.pdf');

    await downloadImpl();

    expect(drive.findFileIDByName).not.toHaveBeenCalled();
    expect(drive.downloadFile).toHaveBeenCalledExactlyOnceWith('id-file', path.join('downloads', 'report.pdf'));
  });

  it.each<{ description: string; source: Record<string, string> }>([
    { description: 'no file ID and no path', source: {} },
    { description: 'a path without a root folder ID', source: { 'drive-path': 'builds/Windows.zip' } },
    { description: 'a root folder ID without a path', source: { 'google-drive-root-folder-id': 'id-root' } },
  ])('rejects $description and downloads nothing', async ({ source }) => {
    setInputs({ ...required, ...source });

    await expect(downloadImpl()).rejects.toThrow('file ID or drive path and root folder id is required');
    expect(drive.downloadFile).not.toHaveBeenCalled();
  });

  it('rejects when the path does not exist', async () => {
    setInputs({ ...required, ...byPath });

    await expect(downloadImpl()).rejects.toThrow('File not found: builds/Windows.zip');
    expect(drive.downloadFile).not.toHaveBeenCalled();
  });
});
