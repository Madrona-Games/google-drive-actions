import { vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleDriveService } from '../core/google-drive-service';

interface DriveItem {
  id: string;
  name: string;
  parentId: string;
  isFolder: boolean;
  trashed: boolean;
  content: Buffer;
  description?: string;
}

/**
 * A working model of a Google Drive folder tree. Unlike the stand-in from fake-drive.ts, it keeps the folders and
 * files the code under test creates, so a test can check the resulting tree with `paths()`.
 *
 * Like Drive, it allows two items with the same name in one folder. A search by name returns the first one created.
 * Moving a folder to the trash hides everything inside it.
 */
export class InMemoryDrive implements Pick<GoogleDriveService, keyof GoogleDriveService> {
  private readonly items: DriveItem[] = [];
  private nextId = 1;

  constructor(readonly rootFolderId = 'id-root') {}

  async authenticate(): Promise<void> {
    // There is nothing to sign in to.
  }

  async findFileIDByName(folderId: string, name: string): Promise<string | undefined> {
    return this.children(folderId).find((item) => item.name === name)?.id;
  }

  async createFolder(name: string, parent: string): Promise<string> {
    return this.add({ name, parentId: parent, isFolder: true }).id;
  }

  async uploadFile(folderId: string, filePath: string): Promise<string | undefined> {
    return this.add({
      name: path.basename(filePath),
      parentId: folderId,
      isFolder: false,
      content: fs.readFileSync(filePath),
    }).id;
  }

  async downloadFile(fileId: string, filePath: string): Promise<void> {
    fs.writeFileSync(filePath, this.item(fileId).content);
  }

  async getNameFromID(fileId: string): Promise<string> {
    return this.item(fileId).name;
  }

  async deleteFile(fileId: string): Promise<void> {
    this.item(fileId).trashed = true;
  }

  async updateDescription(fileId: string, description: string): Promise<void> {
    this.item(fileId).description = description;
  }

  async getFilesInFolder(folderId: string): Promise<Array<{ id: string; name: string }>> {
    return this.children(folderId)
      .filter((item) => !item.isFolder)
      .toReversed()
      .map(({ id, name }) => ({ id, name }));
  }

  /**
   * Adds a folder (a path ending in "/") or a file with the given content, creating any folders missing on the way.
   * Returns its ID. It uses none of the code under test, so tests can set up a tree with it.
   */
  create(itemPath: string, content = ''): string {
    const names = itemPath.split('/').filter((name) => name !== '');
    const fileName = itemPath.endsWith('/') ? undefined : names.pop();

    let folderId = this.rootFolderId;
    for (const name of names) {
      const existing = this.children(folderId).find((item) => item.isFolder && item.name === name);
      folderId = existing?.id ?? this.add({ name, parentId: folderId, isFolder: true }).id;
    }

    if (fileName === undefined) {
      return folderId;
    }

    return this.add({ name: fileName, parentId: folderId, isFolder: false, content: Buffer.from(content) }).id;
  }

  /**
   * The ID of the folder or file at a path. Fails unless exactly one item matches each step of the path.
   */
  idOf(itemPath: string): string {
    let id = this.rootFolderId;
    for (const name of itemPath.split('/').filter((segment) => segment !== '')) {
      const matches = this.children(id).filter((item) => item.name === name);
      if (matches.length !== 1) {
        throw new Error(`Expected one item named "${name}" on the way to ${itemPath}, found ${matches.length}`);
      }
      id = matches[0].id;
    }

    return id;
  }

  /**
   * Every folder and file that is not in the trash, as sorted paths from the root folder. Folder paths end in "/".
   * An item that exists twice is listed twice.
   */
  paths(): string[] {
    const result: string[] = [];
    const visit = (folderId: string, prefix: string): void => {
      for (const item of this.children(folderId)) {
        const itemPath = `${prefix}${item.name}${item.isFolder ? '/' : ''}`;
        result.push(itemPath);
        if (item.isFolder) {
          visit(item.id, itemPath);
        }
      }
    };
    visit(this.rootFolderId, '');

    return result.toSorted();
  }

  private children(folderId: string): DriveItem[] {
    return this.items.filter((item) => item.parentId === folderId && !this.isTrashed(item));
  }

  private isTrashed(item: DriveItem): boolean {
    let current: DriveItem | undefined = item;
    while (current) {
      if (current.trashed) {
        return true;
      }
      const parentId: string = current.parentId;
      current = this.items.find((candidate) => candidate.id === parentId);
    }

    return false;
  }

  private item(id: string): DriveItem {
    const found = this.items.find((candidate) => candidate.id === id && !this.isTrashed(candidate));
    if (!found) {
      throw new Error(`File not found: ${id}.`);
    }

    return found;
  }

  private add(fields: { name: string; parentId: string; isFolder: boolean; content?: Buffer }): DriveItem {
    if (fields.parentId !== this.rootFolderId && !this.item(fields.parentId).isFolder) {
      throw new Error(`Not a folder: ${fields.parentId}.`);
    }

    const item: DriveItem = { content: Buffer.alloc(0), ...fields, id: `id-${this.nextId++}`, trashed: false };
    this.items.push(item);

    return item;
  }
}

/**
 * Makes every `new GoogleDriveService()` in the code under test use one in-memory Drive, and returns it.
 */
export function useInMemoryDrive(rootFolderId?: string): InMemoryDrive {
  const drive = new InMemoryDrive(rootFolderId);
  vi.mocked(GoogleDriveService).mockImplementation(function () {
    return drive as unknown as GoogleDriveService;
  });

  return drive;
}
