import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { del, get, put } from "@vercel/blob";
import { env } from "../config";

/** Durable bytes by key. Uploaded sources and Parquet partitions live here. */
export interface FileStore {
  put(key: string, bytes: Uint8Array, contentType?: string): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  /** Missing keys are ignored. */
  delete(keys: string[]): Promise<void>;
}

/** Private Vercel Blob store: spreadsheets are client data, never public URLs. */
class BlobFileStore implements FileStore {
  async put(key: string, bytes: Uint8Array, contentType = "application/octet-stream") {
    await put(key, Buffer.from(bytes), {
      access: "private",
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  }

  async get(key: string) {
    const result = await get(key, { access: "private" });
    if (!result || result.statusCode !== 200) throw new Error(`Blob not found: ${key}`);
    return new Uint8Array(await new Response(result.stream).arrayBuffer());
  }

  async delete(keys: string[]) {
    if (keys.length > 0) await del(keys);
  }
}

/** Local development store under LOCAL_DATA_DIR. */
class LocalFileStore implements FileStore {
  constructor(private readonly root: string) {}

  async put(key: string, bytes: Uint8Array) {
    const file = this.resolve(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }

  async get(key: string) {
    return new Uint8Array(await readFile(this.resolve(key)));
  }

  async delete(keys: string[]) {
    await Promise.all(keys.map((key) => rm(this.resolve(key), { force: true })));
  }

  private resolve(key: string) {
    const file = path.resolve(this.root, key);
    if (!file.startsWith(path.resolve(this.root))) throw new Error(`Invalid storage key: ${key}`);
    return file;
  }
}

let store: FileStore | undefined;

export function fileStore(): FileStore {
  store ??= env().BLOB_READ_WRITE_TOKEN
    ? new BlobFileStore()
    : new LocalFileStore(path.resolve(env().LOCAL_DATA_DIR));
  return store;
}
