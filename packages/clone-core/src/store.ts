const DB_NAME = "demonian-clone";
const DB_VERSION = 1;
const STORE = "blobs";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("byPath", "path", { unique: false });
        store.createIndex("byCrawl", "crawlId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB tx failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB tx aborted"));
  });
}

export type BlobRow = {
  id: string;
  crawlId: string;
  url: string;
  path: string;
  contentType: string;
  blob: Blob;
};

export class BlobStore {
  constructor(private readonly crawlId: string) {}

  key(url: string): string {
    return `${this.crawlId}::${url}`;
  }

  async put(row: Omit<BlobRow, "id" | "crawlId">): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({
      ...row,
      id: this.key(row.url),
      crawlId: this.crawlId,
    } satisfies BlobRow);
    await txDone(tx);
    db.close();
  }

  async get(url: string): Promise<BlobRow | undefined> {
    const db = await openDb();
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(this.key(url));
    const row = await new Promise<BlobRow | undefined>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result as BlobRow | undefined);
      req.onerror = () => reject(req.error);
    });
    await txDone(tx);
    db.close();
    return row;
  }

  async list(): Promise<BlobRow[]> {
    const db = await openDb();
    const tx = db.transaction(STORE, "readonly");
    const index = tx.objectStore(STORE).index("byCrawl");
    const req = index.getAll(this.crawlId);
    const rows = await new Promise<BlobRow[]>((resolve, reject) => {
      req.onsuccess = () => resolve((req.result as BlobRow[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    await txDone(tx);
    db.close();
    return rows;
  }

  async clear(): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const index = store.index("byCrawl");
    const req = index.openKeyCursor(this.crawlId);
    await new Promise<void>((resolve, reject) => {
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        store.delete(cursor.primaryKey);
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
    await txDone(tx);
    db.close();
  }
}
