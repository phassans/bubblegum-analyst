"use client";

import { AlertTriangle, CheckCircle2, ChevronRight, FileWarning, RefreshCw } from "lucide-react";
import { useState } from "react";
import { ResultTable } from "@/components/chat/result-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { PendingUpload } from "@/hooks/use-upload";
import { isFileError, type PreviewResult } from "@/lib/types";
import type { UploadPreview } from "@bubblegum/core/catalog";

interface UploadReviewProps {
  pending: PendingUpload | null;
  saving: boolean;
  onSave: (fileNames: string[]) => void;
  onCancel: () => void;
}

/** Shows what each file was understood as, before anything is stored. */
export function UploadReview({ pending, saving, onSave, onCancel }: UploadReviewProps) {
  return (
    <Dialog open={pending !== null} onOpenChange={(open) => !open && !saving && onCancel()}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 p-0 sm:max-w-3xl">
        {pending && <ReviewBody key={pending.files.map((f) => f.name).join("|")} pending={pending} saving={saving} onSave={onSave} onCancel={onCancel} />}
      </DialogContent>
    </Dialog>
  );
}

function ReviewBody({ pending, saving, onSave, onCancel }: UploadReviewProps & { pending: PendingUpload }) {
  const valid = pending.previews.filter((p): p is UploadPreview => !isFileError(p));
  const [selected, setSelected] = useState<Set<string>>(() => new Set(valid.map((p) => p.fileName)));

  function toggle(name: string, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(name);
      else next.delete(name);
      return next;
    });
  }

  return (
    <>
      <DialogHeader className="border-b px-6 py-4">
        <DialogTitle>Review {pending.previews.length === 1 ? "upload" : `${pending.previews.length} files`}</DialogTitle>
        <DialogDescription>Check how each file was read. Nothing is saved until you confirm.</DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-4">
        {pending.previews.map((preview, i) => (
          <FileReview
            key={preview.fileName}
            preview={preview}
            defaultOpen={i === 0}
            checked={selected.has(preview.fileName)}
            onCheckedChange={(on) => toggle(preview.fileName, on)}
          />
        ))}
      </div>

      <DialogFooter className="m-0 rounded-b-xl border-t bg-background px-6 py-4">
        <Button variant="ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={() => onSave([...selected])} disabled={saving || selected.size === 0}>
          {saving ? "Saving…" : `Save ${selected.size} ${selected.size === 1 ? "file" : "files"}`}
        </Button>
      </DialogFooter>
    </>
  );
}

interface FileReviewProps {
  preview: PreviewResult;
  defaultOpen: boolean;
  checked: boolean;
  onCheckedChange: (on: boolean) => void;
}

function FileReview({ preview, defaultOpen, checked, onCheckedChange }: FileReviewProps) {
  if (isFileError(preview)) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
        <FileWarning className="mt-0.5 size-4 shrink-0 text-destructive" />
        <div className="min-w-0 text-sm">
          <p className="font-medium">{preview.fileName}</p>
          <p className="text-muted-foreground">{preview.error}</p>
        </div>
      </div>
    );
  }

  const replaced = preview.tables.filter((t) => t.replacesExisting);
  return (
    <Collapsible defaultOpen={defaultOpen} className="rounded-lg border">
      <div className="flex items-start gap-3 p-3">
        <Checkbox checked={checked} onCheckedChange={(v) => onCheckedChange(v === true)} className="mt-1" aria-label={`Save ${preview.fileName}`} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="truncate text-xs text-muted-foreground">{preview.fileName}</p>
          <p className="text-sm font-medium">{preview.summary}</p>
          <div className="flex flex-wrap gap-1.5">
            {preview.checksPassed > 0 && (
              <Badge variant="secondary" className="gap-1 font-normal text-emerald-700">
                <CheckCircle2 className="size-3" />
                {preview.checksPassed} {preview.checksPassed === 1 ? "total" : "totals"} reconciled
              </Badge>
            )}
            {preview.checksFailed.length > 0 && (
              <Badge variant="destructive" className="gap-1 font-normal">
                <AlertTriangle className="size-3" />
                {preview.checksFailed.length} totals don’t match
              </Badge>
            )}
            {replaced.length > 0 && (
              <Badge variant="outline" className="gap-1 border-amber-300 bg-amber-50 font-normal text-amber-800">
                <RefreshCw className="size-3" />
                Replaces existing {replaced.map((t) => t.partitionKey.replace("|", " · ")).join(", ")}
              </Badge>
            )}
          </div>
          {(preview.notes.length > 0 || preview.checksFailed.length > 0) && (
            <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
              {preview.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
              {preview.checksFailed.map((c) => (
                <li key={c} className="text-destructive">
                  {c}
                </li>
              ))}
            </ul>
          )}
        </div>
        <CollapsibleTrigger className="group flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted">
          Preview
          <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="space-y-3 border-t bg-muted/30 p-3">
        {preview.tables.map((t) => (
          <div key={`${t.table}-${t.partitionKey}`} className="space-y-1.5">
            <p className="text-xs">
              <span className="font-mono font-medium">{t.table}</span>
              <span className="text-muted-foreground">
                {" "}
                · {t.rowCount.toLocaleString()} rows · first {Math.min(t.sampleRows.length, t.rowCount)} shown
              </span>
            </p>
            <ResultTable columns={t.columns.map((c) => c.name)} rows={t.sampleRows} />
          </div>
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}
