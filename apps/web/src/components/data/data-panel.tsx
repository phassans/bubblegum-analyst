"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useUpload } from "@/hooks/use-upload";
import type { Scope } from "@/lib/scope";
import type { UploadJson } from "@/lib/types";
import { groupUploads, matchesSearch } from "@/lib/uploads";
import { FileSearch } from "./file-search";
import { FileRow } from "./file-row";
import { UploadReview } from "./upload-review";
import { UploadZone } from "./upload-zone";

interface DataPanelProps {
  uploads: UploadJson[] | undefined;
  scope: Scope;
  onScopeChange: (scope: Scope) => void;
  onDataChanged: () => void;
  /** Files just attached in the chat: marked so the user sees where they went. */
  justAttached?: string[];
}

/** Left column: the files the analyst can see, with checkboxes that focus the chat on a subset. */
export function DataPanel({ uploads, scope, onScopeChange, onDataChanged, justAttached = [] }: DataPanelProps) {
  const upload = useUpload(onDataChanged);
  const [query, setQuery] = useState("");
  const files = uploads ?? [];
  const visible = files.filter((f) => matchesSearch(f, query));
  const isChecked = (id: string) => scope === "all" || scope.includes(id);

  function toggle(id: string, checked: boolean) {
    const current = scope === "all" ? files.map((f) => f.id) : scope;
    const next = checked ? [...current, id] : current.filter((x) => x !== id);
    onScopeChange(next.length === files.length ? "all" : next);
  }

  async function remove(file: UploadJson) {
    const response = await fetch(`/api/uploads/${file.id}`, { method: "DELETE" });
    if (!response.ok) return toast.error("Could not remove file");
    if (scope !== "all") onScopeChange(scope.filter((x) => x !== file.id));
    toast.success(`Removed ${file.fileName}`);
    onDataChanged();
  }

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 px-4 pt-4 pb-2">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">Data</h2>
          {files.length > 0 && (
            <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => onScopeChange(scope === "all" ? [] : "all")}>
              {scope === "all" ? "Clear selection" : "Select all"}
            </button>
          )}
        </div>
        <UploadZone onFiles={(f) => void upload.preview(f)} uploading={upload.busy !== null} prominent={uploads !== undefined && files.length === 0} />
        {files.length > 0 && <FileSearch value={query} onChange={setQuery} />}
        {query && (
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {visible.length} of {files.length} files match
            </span>
            {visible.length > 0 && (
              <button
                type="button"
                className="font-medium text-primary hover:underline"
                onClick={() => onScopeChange(visible.length === files.length ? "all" : visible.map((f) => f.id))}
              >
                Focus chat on these
              </button>
            )}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 pt-2 pb-4">
        {groupUploads(visible).map((group) => (
          <section key={group.name}>
            <h3 className="px-2 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{group.name}</h3>
            <ul className="space-y-0.5">
              {group.files.map((file) => (
                <FileRow
                  key={file.id}
                  upload={file}
                  checked={isChecked(file.id)}
                  onCheckedChange={(checked) => toggle(file.id, checked)}
                  onRemove={() => void remove(file)}
                  justAttached={justAttached.includes(file.id)}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>

      <UploadReview pending={upload.pending} saving={upload.busy === "saving"} onSave={(names) => void upload.save(names)} onCancel={upload.cancel} />

      {files.length > 0 && (
        <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
          {files.length} files · {files.reduce((n, f) => n + f.rowCount, 0).toLocaleString()} rows
        </p>
      )}
    </div>
  );
}
