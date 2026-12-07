import { and, desc, eq } from "drizzle-orm";
import { db, tablePartitions, uploads, type Upload } from "../db";
import type { ColumnSpec, IngestResult, SourceFile } from "../ingest/types";
import { rowsToParquet, withSealedDatabase, type SealedDatabase, type TableSource } from "../query";
import { fileStore } from "../storage";

export interface TableInfo {
  name: string;
  description: string;
  columns: ColumnSpec[];
  rowCount: number;
  partitions: string[];
}

/**
 * The catalog owns "what data do we have": it persists ingested partitions as
 * Parquet, records them in Postgres, and hands sealed databases to the query layer.
 */
export const catalog = {
  /** Persist an ingested file. Same table + partition key replaces the older slice. */
  async save(source: SourceFile, result: IngestResult): Promise<Upload> {
    const store = fileStore();
    const [upload] = await db()
      .insert(uploads)
      .values({
        fileName: result.fileName,
        format: result.format,
        summary: result.summary,
        notes: result.notes,
        reconciliation: result.reconciliation,
        sourceKey: "pending",
      })
      .returning();
    if (!upload) throw new Error("Failed to record upload");

    const sourceKey = `uploads/${upload.id}/${safeName(source.fileName)}`;
    await store.put(sourceKey, source.bytes);
    await db().update(uploads).set({ sourceKey }).where(eq(uploads.id, upload.id));

    for (const partition of result.partitions) {
      const storageKey = `tables/${partition.table.name}/${upload.id}-${safeName(partition.partitionKey)}.parquet`;
      await store.put(storageKey, await rowsToParquet(partition.table, partition.rows));
      const values = {
        tableName: partition.table.name,
        tableDescription: partition.table.description,
        columns: [...partition.table.columns],
        partitionKey: partition.partitionKey,
        storageKey,
        rowCount: partition.rows.length,
        uploadId: upload.id,
        updatedAt: new Date(),
      };
      await db()
        .insert(tablePartitions)
        .values(values)
        .onConflictDoUpdate({ target: [tablePartitions.tableName, tablePartitions.partitionKey], set: values });
    }
    return { ...upload, sourceKey };
  },

  async listUploads(): Promise<Upload[]> {
    return db().select().from(uploads).orderBy(desc(uploads.createdAt));
  },

  async listTables(): Promise<TableInfo[]> {
    const rows = await db().select().from(tablePartitions).orderBy(tablePartitions.tableName);
    const byName = new Map<string, TableInfo>();
    for (const row of rows) {
      const info = byName.get(row.tableName) ?? {
        name: row.tableName,
        description: row.tableDescription,
        columns: row.columns,
        rowCount: 0,
        partitions: [],
      };
      info.rowCount += row.rowCount;
      info.partitions.push(row.partitionKey);
      byName.set(row.tableName, info);
    }
    return [...byName.values()];
  },

  async removeTable(name: string): Promise<void> {
    await db().delete(tablePartitions).where(and(eq(tablePartitions.tableName, name)));
  },

  /** Open a sealed, in-memory database over every table in the catalog. */
  async withDatabase<T>(fn: (database: SealedDatabase) => Promise<T>): Promise<T> {
    return withSealedDatabase(await loadTableSources(), fn);
  },
};

/** Parquet keys are immutable (they embed the upload id), so caching bytes per process is safe. */
const parquetCache = new Map<string, Uint8Array>();

async function loadTableSources(): Promise<TableSource[]> {
  const rows = await db().select().from(tablePartitions);
  const store = fileStore();
  const grouped = new Map<string, Uint8Array[]>();
  await Promise.all(
    rows.map(async (row) => {
      let bytes = parquetCache.get(row.storageKey);
      if (!bytes) {
        bytes = await store.get(row.storageKey);
        parquetCache.set(row.storageKey, bytes);
      }
      const list = grouped.get(row.tableName) ?? [];
      list.push(bytes);
      grouped.set(row.tableName, list);
    }),
  );
  return [...grouped].map(([name, parquetFiles]) => ({ name, parquetFiles }));
}

function safeName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120);
}
