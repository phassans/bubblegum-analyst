import { Table2 } from "lucide-react";
import type { TableJson } from "@/lib/types";

export function TablesList({ tables }: { tables: TableJson[] | undefined }) {
  if (!tables) return null;
  if (tables.length === 0) return <p className="text-xs text-muted-foreground">No data yet.</p>;
  return (
    <ul className="space-y-2">
      {tables.map((t) => (
        <li key={t.name} className="text-xs">
          <div className="flex items-center gap-1.5 font-mono font-medium">
            <Table2 className="size-3.5 text-muted-foreground" />
            {t.name}
            <span className="ml-auto font-sans font-normal text-muted-foreground">{t.rowCount.toLocaleString()} rows</span>
          </div>
          <p className="mt-0.5 line-clamp-2 pl-5 text-muted-foreground">{t.partitions.map((p) => p.replace("|", " · ")).join(", ")}</p>
        </li>
      ))}
    </ul>
  );
}
