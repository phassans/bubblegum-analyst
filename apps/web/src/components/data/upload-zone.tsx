"use client";

import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { UploadResult } from "@/lib/types";

/** Drag-and-drop or click to upload; each file's cleaning summary is shown as a toast. */
export function UploadZone({ onUploaded }: { onUploaded: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    const form = new FormData();
    for (const file of Array.from(files)) form.append("files", file);
    try {
      const response = await fetch("/api/uploads", { method: "POST", body: form });
      const body = (await response.json()) as { results?: UploadResult[]; error?: string };
      if (!response.ok || !body.results) throw new Error(body.error ?? response.statusText);
      for (const result of body.results) {
        if (result.error) toast.error(`${result.fileName}: ${result.error}`);
        else
          toast.success(result.summary, {
            description: [
              ...(result.notes ?? []),
              `${result.checksPassed} reconciliation checks passed${result.checksFailed?.length ? `, ${result.checksFailed.length} failed` : ""}`,
            ].join(" · "),
          });
      }
      onUploaded();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <button
      type="button"
      onClick={() => input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void upload(e.dataTransfer.files);
      }}
      className={cn(
        "flex w-full flex-col items-center gap-1 rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground transition-colors hover:bg-muted/60",
        dragging && "border-primary bg-primary/5",
      )}
      disabled={busy}
    >
      <Upload className={cn("size-4", busy && "animate-bounce")} />
      <span className="font-medium text-foreground">{busy ? "Cleaning and loading…" : "Upload spreadsheets"}</span>
      <span>.xlsx or .csv · rent rolls, T12s, anything</span>
      <input ref={input} type="file" multiple accept=".xlsx,.xls,.csv,.tsv" hidden onChange={(e) => void upload(e.target.files)} />
    </button>
  );
}
