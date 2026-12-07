import { desc, eq, inArray } from "drizzle-orm";
import { db, tablePartitions, uploads, type TablePartitionRow, type Upload } from "../db";
import type { ColumnSpec, IngestResult, SourceFile } from "../ingest/types";
import { rowsToParquet, withSealedDatabase, type SealedDatabase, type TableSource } from "../query";
import { fileStore } from "../storage";
import { ALL_DATA, tablesReferencedBy, type DataScope } from "./scope";

export interface TableInfo {
  name: string;
  description: string;
  columns: ColumnSpec[];
  rowCount: number;
  partitions: string[];
}

/** An upload plus what it still contributes (a newer upload of the same slice replaces it). */
export interface UploadInfo extends Upload {
  tables: string[];
  /** e.g. "Maple Court|2026-11-30": lets the UI group files by property and date. */
  partitionKeys: string[];
  rowCount: number;
}

export interface DatabaseOptions {
  scope?: DataScope;
  /** Load only the tables this SQL names (faster); omit to load every table in scope. */
  forSql?: string;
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

  /** Uploads that still provide data, newest first. Fully superseded uploads are hidden. */
  async listUploads(): Promise<UploadInfo[]> {
    const [allUploads, partitions] = await Promise.all([
      db().select().from(uploads).orderBy(desc(uploads.createdAt)),
      db().select().from(tablePartitions),
    ]);
    return allUploads.flatMap((upload) => {
      const own = partitions.filter((p) => p.uploadId === upload.id);
      if (own.length === 0) return [];
      return [
        {
          ...upload,
          tables: [...new Set(own.map((p) => p.tableName))],
          partitionKeys: own.map((p) => p.partitionKey),
          rowCount: sum(own.map((p) => p.rowCount)),
        },
      ];
    });
  },

  async listTables(scope: DataScope = ALL_DATA): Promise<TableInfo[]> {
    const byName = new Map<string, TableInfo>();
    for (const row of await partitionsIn(scope)) {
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
    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  },

  /** Remove an upload and the table slices it provided (cascade). */
  async removeUpload(id: string): Promise<void> {
    await db().delete(uploads).where(eq(uploads.id, id));
  },

  /** Open a sealed, in-memory database over the tables in scope and always close it. */
  async withDatabase<T>(fn: (database: SealedDatabase) => Promise<T>, options: DatabaseOptions = {}): Promise<T> {
    let partitions = await partitionsIn(options.scope ?? ALL_DATA);
    if (options.forSql) {
      const needed = new Set(tablesReferencedBy(options.forSql, [...new Set(partitions.map((p) => p.tableName))]));
      partitions = partitions.filter((p) => needed.has(p.tableName));
    }
    return withSealedDatabase(await loadTableSources(partitions), fn);
  },
};

async function partitionsIn(scope: DataScope): Promise<TablePartitionRow[]> {
  const query = db().select().from(tablePartitions);
  if (!scope.uploadIds) return query;
  if (scope.uploadIds.length === 0) return [];
  return query.where(inArray(tablePartitions.uploadId, scope.uploadIds));
}

/** Parquet keys are immutable (they embed the upload id), so caching bytes per process is safe. */
const parquetCache = new Map<string, Uint8Array>();

async function loadTableSources(partitions: TablePartitionRow[]): Promise<TableSource[]> {
  const store = fileStore();
  const grouped = new Map<string, Uint8Array[]>();
  await Promise.all(
    partitions.map(async (row) => {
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

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function safeName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120);
}

