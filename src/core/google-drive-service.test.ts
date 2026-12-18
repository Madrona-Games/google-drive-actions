import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auth, drive as createDriveClient } from '@googleapis/drive';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { GoogleDriveService } from './google-drive-service';

// Every other test file gets a stand-in for this class. Here the real class runs against a fake Google API client.
vi.unmock('./google-drive-service');
vi.mock('@googleapis/drive', () => ({ drive: vi.fn(), auth: { GoogleAuth: vi.fn(), JWT: vi.fn() } }));

const credentialsJson =
  '{"type":"service_account","client_email":"tests@example.com","private_key":"test-private-key"}';
const files = { create: vi.fn(), get: vi.fn(), list: vi.fn(), update: vi.fn() };
const sharedDriveFlags = { includeItemsFromAllDrives: true, supportsAllDrives: true, corpora: 'allDrives' };

let scratch: string;

async function signedInService(): Promise<GoogleDriveService> {
  const service = new GoogleDriveService();
  await service.authenticate(credentialsJson);

  return service;
}

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'drive-service-test-'));
  vi.mocked(createDriveClient).mockReturnValue({ files } as never);
});

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
});

describe('authenticate', () => {
  it('signs in as the service account and asks for Drive access only', async () => {
    await signedInService();

    expect(auth.JWT).toHaveBeenCalledExactlyOnceWith({
      email: 'tests@example.com',
      key: 'test-private-key',
      scopes: ['https://www.googleapis.com/auth/drive'],
    });
    expect(auth.GoogleAuth).not.toHaveBeenCalled();
    expect(createDriveClient).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ version: 'v3', auth: vi.mocked(auth.JWT).mock.instances[0] }),
    );
  });

  it('rejects credentials that are not JSON', async () => {
    await expect(new GoogleDriveService().authenticate('not-json')).rejects.toThrow(SyntaxError);
  });

  it.each([
    { description: 'without a private key', json: '{"type":"service_account","client_email":"tests@example.com"}' },
    { description: 'without an email', json: '{"type":"service_account","private_key":"test-private-key"}' },
    {
      description: 'of another type',
      json: '{"type":"external_account","client_email":"tests@example.com","private_key":"test-private-key"}',
    },
    { description: 'that are not an object', json: '"tests@example.com"' },
  ])('rejects credentials $description, without signing in', async ({ json }) => {
    await expect(new GoogleDriveService().authenticate(json)).rejects.toThrow(
      'google-service-account-credentials-json must be a service account key',
    );
    expect(auth.JWT).not.toHaveBeenCalled();
    expect(createDriveClient).not.toHaveBeenCalled();
  });
});

describe('findFileIDByName', () => {
  it('searches the parent folder, shared drives included, and returns the first match', async () => {
    files.list.mockResolvedValue({ data: { files: [{ id: 'id-first' }, { id: 'id-second' }] } });
    const service = await signedInService();

    expect(await service.findFileIDByName('id-parent', 'builds')).toBe('id-first');
    expect(files.list).toHaveBeenCalledExactlyOnceWith({
      q: "'id-parent' in parents and name='builds' and trashed = false",
      fields: 'files(id)',
      ...sharedDriveFlags,
    });
  });

  it('returns nothing when no file has that name', async () => {
    files.list.mockResolvedValue({ data: { files: [] } });
    const service = await signedInService();

    expect(await service.findFileIDByName('id-parent', 'builds')).toBeUndefined();
  });

  it.each([
    { name: "Bob's builds", escaped: String.raw`Bob\'s builds` },
    { name: String.raw`release\candidate`, escaped: String.raw`release\\candidate` },
  ])('escapes the name $name in the search', async ({ name, escaped }) => {
    files.list.mockResolvedValue({ data: { files: [] } });
    const service = await signedInService();

    await service.findFileIDByName('id-parent', name);

    expect(files.list).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ q: `'id-parent' in parents and name='${escaped}' and trashed = false` }),
    );
  });
});

describe('getFilesInFolder', () => {
  it('lists the files, not folders, modified before the cutoff, newest first', async () => {
    files.list.mockResolvedValue({ data: { files: [{ id: 'id-1', name: 'Library-Linux-abc.tzst' }] } });
    const service = await signedInService();

    const result = await service.getFilesInFolder('id-folder', new Date('2026-01-08T00:00:00Z'));

    expect(result).toEqual([{ id: 'id-1', name: 'Library-Linux-abc.tzst' }]);
    expect(files.list).toHaveBeenCalledExactlyOnceWith({
      q:
        "'id-folder' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false" +
        " and modifiedTime < '2026-01-08T00:00:00.000Z'",
      fields: 'files(id, name)',
      orderBy: 'modifiedTime desc',
      ...sharedDriveFlags,
    });
  });

  it('returns an empty list when the folder holds no files', async () => {
    files.list.mockResolvedValue({ data: {} });
    const service = await signedInService();

    expect(await service.getFilesInFolder('id-folder')).toEqual([]);
  });
});

describe('uploadFile', () => {
  it('uploads the file into the folder under its base name and returns the new ID', async () => {
    const filePath = path.join(scratch, 'build.zip');
    fs.writeFileSync(filePath, 'zip');
    files.create.mockResolvedValue({ data: { id: 'id-new' } });
    const service = await signedInService();

    expect(await service.uploadFile('id-folder', filePath)).toBe('id-new');

    const request = files.create.mock.calls[0][0];
    await new Promise((resolve) => request.media.body.close(resolve));
    expect(request).toMatchObject({
      requestBody: { parents: ['id-folder'], name: 'build.zip' },
      supportsAllDrives: true,
    });
  });
});

describe('deleteFile', () => {
  it('moves the file to the trash instead of deleting it for good', async () => {
    const service = await signedInService();

    await service.deleteFile('id-file');

    expect(files.update).toHaveBeenCalledExactlyOnceWith({
      fileId: 'id-file',
      requestBody: { trashed: true },
      supportsAllDrives: true,
    });
  });
});

describe('createFolder', () => {
  it('creates a folder inside the parent and returns its ID', async () => {
    files.create.mockResolvedValue({ data: { id: 'id-new-folder' } });
    const service = await signedInService();

    expect(await service.createFolder('main', 'id-parent')).toBe('id-new-folder');
    expect(files.create).toHaveBeenCalledExactlyOnceWith({
      requestBody: { parents: ['id-parent'], name: 'main', mimeType: 'application/vnd.google-apps.folder' },
      supportsAllDrives: true,
    });
  });
});

describe('downloadFile', () => {
  it('has written the whole file by the time it resolves', async () => {
    const destination = path.join(scratch, 'download.bin');
    files.get.mockResolvedValue({ data: Readable.from([Buffer.from('hello '), Buffer.from('drive')]) });
    const service = await signedInService();

    await service.downloadFile('id-file', destination);

    expect(fs.readFileSync(destination, 'utf8')).toBe('hello drive');
    expect(files.get).toHaveBeenCalledExactlyOnceWith(
      { fileId: 'id-file', alt: 'media', supportsAllDrives: true },
      { responseType: 'stream' },
    );
  });

  it('rejects when Drive returns an error', async () => {
    files.get.mockRejectedValue(new Error('File not found: id-file.'));
    const service = await signedInService();

    await expect(service.downloadFile('id-file', path.join(scratch, 'download.bin'))).rejects.toThrow(
      'File not found: id-file.',
    );
  });

  it('rejects when the download breaks part-way', async () => {
    const broken = new Readable({
      read() {
        this.push('partial');
        this.destroy(new Error('socket hang up'));
      },
    });
    files.get.mockResolvedValue({ data: broken });
    const service = await signedInService();

    await expect(service.downloadFile('id-file', path.join(scratch, 'download.bin'))).rejects.toThrow('socket hang up');
  });

  it('rejects when the destination cannot be written', async () => {
    files.get.mockResolvedValue({ data: Readable.from([Buffer.from('data')]) });
    const service = await signedInService();

    await expect(service.downloadFile('id-file', path.join(scratch, 'missing-folder', 'download.bin'))).rejects.toThrow(
      'ENOENT',
    );
  });
});
