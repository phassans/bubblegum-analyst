import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCell } from "@/lib/format";

interface ResultTableProps {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount?: number;
}

export function ResultTable({ columns, rows, rowCount }: ResultTableProps) {
  if (rows.length === 0) return <p className="text-muted-foreground text-xs">No rows.</p>;
  return (
    <div className="max-h-72 overflow-auto rounded-md border bg-background">
      <Table className="text-xs">
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead key={c} className="h-8 font-mono">{c}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, i) => (
            <TableRow key={i}>
              {columns.map((c) => (
                <TableCell key={c} className={typeof row[c] === "number" ? "text-right tabular-nums" : ""}>
                  {formatCell(row[c])}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rowCount !== undefined && rowCount > rows.length && (
        <p className="text-muted-foreground border-t px-3 py-1.5 text-xs">Showing {rows.length} of {rowCount} rows</p>
      )}
    </div>
  );
}
