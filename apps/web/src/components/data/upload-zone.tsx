"use client";

import { Loader2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface UploadZoneProps {
  onFiles: (files: FileList) => void;
  uploading: boolean;
  /** Large call-to-action when there is no data yet; a slim bar otherwise. */
  prominent?: boolean;
}

export function UploadZone({ onFiles, uploading, prominent }: UploadZoneProps) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <button
      type="button"
      disabled={uploading}
      onClick={() => input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        onFiles(e.dataTransfer.files);
      }}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg border border-dashed text-left text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/5",
        prominent ? "flex-col justify-center px-4 py-8 text-center" : "px-3 py-2.5",
        dragging && "border-primary bg-primary/5",
      )}
    >
      {uploading ? <Loader2 className="size-4 animate-spin text-primary" /> : <Upload className="size-4" />}
      <span>
        <span className="font-medium text-foreground">{uploading ? "Reading files…" : "Upload spreadsheets"}</span>
        {prominent && (
          <span className="mt-1 block">Drop any spreadsheet here (Excel, CSV or OpenDocument). Rent rolls and T12s are recognised automatically</span>
        )}
        {!prominent && !uploading && <span> · or drop files</span>}
      </span>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept=".xlsx,.xlsm,.xls,.ods,.csv,.tsv"
        onChange={(e) => {
          if (e.target.files) onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </button>
  );
}
