// eslint-disable-next-line camelcase
import { drive, drive_v3, auth } from '@googleapis/drive';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import * as core from '@actions/core';
import path from 'node:path';

interface ServiceAccountKey {
  type?: string;
  client_email: string;
  private_key: string;
}

function isServiceAccountKey(value: unknown): value is ServiceAccountKey {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const key = value as Record<string, unknown>;

  return (
    (key['type'] === undefined || key['type'] === 'service_account') &&
    typeof key['client_email'] === 'string' &&
    key['client_email'] !== '' &&
    typeof key['private_key'] === 'string' &&
    key['private_key'] !== ''
  );
}

// Escapes a value for use between single quotes in a Drive search query.
function escapeQueryValue(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll("'", String.raw`\'`);
}

export class GoogleDriveService {
  // eslint-disable-next-line camelcase
  private drive?: drive_v3.Drive;

  async authenticate(credentialJson: string): Promise<void> {
    const key: unknown = JSON.parse(credentialJson);
    if (!isServiceAccountKey(key)) {
      throw new Error(
        'google-service-account-credentials-json must be a service account key, with client_email and private_key',
      );
    }

    // Signs in as the service account directly. Passing the key to GoogleAuth as `credentials` is deprecated: it would
    // also accept other kinds of credential configuration.
    const serviceAuth = new auth.JWT({
      email: key.client_email,
      key: key.private_key,
      scopes: ['https://www.googleapis.com/auth/drive'],
    });

    this.drive = drive({ version: 'v3', auth: serviceAuth });
  }

  async uploadFile(folderId: string, filePath: string): Promise<string | undefined> {
    if (!this.drive) {
      core.debug('Drive is not initialized');

      return undefined;
    }
    core.debug(`Uploading ${filePath}`);

    const safeFilePath = filePath.replaceAll(new RegExp(`\\${path.sep}`, 'g'), '/');
    const response = await this.drive.files.create({
      requestBody: {
        parents: [folderId],
        name: safeFilePath.slice(safeFilePath.lastIndexOf('/') + 1),
      },
      media: {
        body: createReadStream(filePath),
      },
      supportsAllDrives: true,
    });

    return response.data.id ?? undefined;
  }

  async downloadFile(fileId: string, filePath: string): Promise<void> {
    if (!this.drive) {
      core.debug('Drive is not initialized');

      return;
    }

    core.debug(`Downloading cache to ${filePath}`);

    const response = await this.drive.files.get(
      { fileId, alt: 'media', supportsAllDrives: true },
      { responseType: 'stream' },
    );

    // Finishes only once the whole file is on disk, and fails if either the download or the write fails.
    await pipeline(response.data, createWriteStream(filePath));
    core.debug('Done downloading cache.');
  }

  /**
   * Returns a list of files in the folder
   *
   * @param folderId FolderID of the folder to search in
   * @param beforeDate The cutoff date for the last modified field of the files.
   *                   Defaults to a time 2 days in the future to return all files
   *                   in the folder
   * @returns List of files in the folder
   */
  async getFilesInFolder(
    folderId: string,
    beforeDate: Date = new Date(Date.now() + 3600 * 1000 * 24 * 2),
  ): Promise<Array<{ id: string; name: string }>> {
    if (!this.drive) {
      core.debug('Drive is not initialized');

      return [];
    }

    const response = await this.drive.files.list({
      q: `'${folderId}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false and modifiedTime < '${beforeDate.toISOString()}'`,
      fields: 'files(id, name)',
      orderBy: 'modifiedTime desc',
      includeItemsFromAllDrives: true,
      supportsAllDrives: true,
      corpora: 'allDrives',
    });

    if (!response?.data.files) {
      core.debug('No files found');

      return [];
    }

    return response.data.files.map((file) => ({ id: file.id ?? '', name: file.name ?? '' }));
  }

  async findFileIDByName(folderId: string, name: string): Promise<string | null | undefined> {
    if (!this.drive) {
      core.debug('Drive is not initialized');

      return;
    }
    core.debug(`Searching for ${name}`);

    const response = await this.drive.files.list({
      q: `'${folderId}' in parents and name='${escapeQueryValue(name)}' and trashed = false`,
      fields: 'files(id)',
      includeItemsFromAllDrives: true,
      supportsAllDrives: true,
      corpora: 'allDrives',
    });

    if (!response.data.files || response.data.files.length === 0) {
      core.debug('No files found');

      return undefined;
    }

    return response.data.files[0].id;
  }

  async getNameFromID(fileId: string): Promise<string> {
    if (!this.drive) {
      core.debug('Drive is not initialized');

      return '';
    }
    core.debug(`Getting name for file with id: ${fileId}`);

    const response = await this.drive.files.get({
      fileId,
      fields: 'name',
      supportsAllDrives: true,
    });

    return response.data.name ?? '';
  }

  async deleteFile(fileId: string): Promise<void> {
    if (!this.drive) {
      core.debug('Drive is not initialized');

      return;
    }
    core.debug(`Trashing file with id: ${fileId}`);

    await this.drive.files.update({
      fileId,
      requestBody: { trashed: true },
      supportsAllDrives: true,
    });
  }

  async updateDescription(fileId: string, description: string): Promise<void> {
    if (!this.drive) {
      core.debug('Drive is not initialized');

      return;
    }
    core.debug(`Updating description for file with id: ${fileId}`);

    await this.drive.files.update({
      fileId,
      requestBody: { description },
      supportsAllDrives: true,
    });
  }

  async createFolder(name: string, parent: string): Promise<string> {
    if (!this.drive) {
      core.debug('Drive is not initialized');

      return '';
    }
    core.debug(`Creating folder with name: ${name}`);

    const response = await this.drive.files.create({
      requestBody: {
        parents: [parent],
        name,
        mimeType: 'application/vnd.google-apps.folder',
      },
      supportsAllDrives: true,
    });

    return response.data.id ?? '';
  }
}
