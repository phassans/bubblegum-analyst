import type { UploadJson } from "./types";

export interface FileGroup {
  /** Property name, or "Other files" for generic sheets. */
  name: string;
  files: UploadJson[];
}

const OTHER = "Other files";
const shortMonth = (iso: string) => {
  const d = new Date(`${iso}-01T00:00:00Z`);
  return `${d.toLocaleString("en-US", { month: "short", timeZone: "UTC" })} ’${String(d.getUTCFullYear()).slice(2)}`;
};
const fullDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Partition keys look like "Maple Court|2026-11-30" (rent roll) or "Maple Court|t12". */
function propertyOf(upload: UploadJson): string {
  if (upload.format === "generic") return OTHER;
  return upload.partitionKeys[0]?.split("|")[0] ?? OTHER;
}

/** Group files by property (alphabetical), rent rolls newest first, then T12s; generic sheets last. */
export function groupUploads(uploads: UploadJson[]): FileGroup[] {
  const groups = new Map<string, UploadJson[]>();
  for (const upload of uploads) groups.set(propertyOf(upload), [...(groups.get(propertyOf(upload)) ?? []), upload]);
  return [...groups]
    .sort(([a], [b]) => (a === OTHER ? 1 : b === OTHER ? -1 : a.localeCompare(b)))
    .map(([name, files]) => ({ name, files: files.sort((a, b) => sortKey(b).localeCompare(sortKey(a))) }));
}

function sortKey(upload: UploadJson): string {
  return upload.format === "t12" ? "0" : (asOfDate(upload) ?? upload.createdAt);
}

/** The rent roll's as-of date: the partition key shaped "Property|YYYY-MM-DD" (a workbook may also hold generic sheets). */
function asOfDate(upload: UploadJson): string | undefined {
  return upload.partitionKeys.map((key) => key.split("|")[1]).find((part) => part !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(part));
}

/** Short label and detail line for a file row. */
export function describeUpload(upload: UploadJson): { label: string; detail: string } {
  const detail =
    upload.summary
      .split(":")
      .slice(1)
      .join(":")
      .replace(/, 0 pre-leased/, "")
      .trim() || `${upload.rowCount.toLocaleString()} rows`;
  switch (upload.format) {
    case "yardi_rent_roll":
    case "grouped_rent_roll": {
      const asOf = asOfDate(upload);
      return { label: asOf ? `Rent roll · ${fullDate.format(new Date(asOf))}` : "Rent roll", detail };
    }
    case "t12": {
      const range = upload.summary.match(/(\d{4}-\d{2}) to (\d{4}-\d{2})/);
      const label = range?.[1] && range[2] ? `T12 · ${shortMonth(range[1])} – ${shortMonth(range[2])}` : "T12";
      return { label, detail };
    }
    case "generic":
      return { label: upload.fileName, detail: `${upload.tables.join(", ")} · ${upload.rowCount.toLocaleString()} rows` };
  }
}

/** Case-insensitive match on property, file name, summary and label: "maple", "t12", "2026-11", "PineTerrace_RentRoll". */
export function matchesSearch(upload: UploadJson, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [propertyOf(upload), upload.fileName, upload.summary, describeUpload(upload).label, ...upload.tables]
    .join(" ")
    .toLowerCase();
  return q.split(/\s+/).every((term) => haystack.includes(term));
}
