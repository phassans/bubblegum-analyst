"use client";

import { Building2, FileSpreadsheet, Receipt, Trash2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { describeUpload } from "@/lib/uploads";
import type { UploadJson } from "@/lib/types";

const FORMAT_ICON = {
  yardi_rent_roll: Building2,
  grouped_rent_roll: Building2,
  t12: Receipt,
  generic: FileSpreadsheet,
} as const;

interface FileRowProps {
  upload: UploadJson;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  onRemove: () => void;
  justAttached?: boolean;
}

export function FileRow({ upload, checked, onCheckedChange, onRemove, justAttached }: FileRowProps) {
  const Icon = FORMAT_ICON[upload.format];
  const { label, detail } = describeUpload(upload);
  return (
    <li className={cn("group flex items-start gap-2.5 rounded-md px-2 py-2 hover:bg-muted/60", justAttached && "bg-primary/5 ring-1 ring-primary/20")}>
      <Checkbox checked={checked} onCheckedChange={(v) => onCheckedChange(v === true)} className="mt-0.5" aria-label={`Use ${upload.fileName}`} />
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1" title={upload.fileName}>
        <p className="flex items-center gap-1.5 text-[13px] leading-tight font-medium">
          <span className="truncate">{label}</span>
          {justAttached && <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-px text-[10px] font-normal text-primary">Just attached</span>}
        </p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{detail}</p>
      </div>
      <button
        type="button"
        onClick={onRemove}
        className="rounded p-1 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-background hover:text-destructive"
        aria-label={`Remove ${upload.fileName}`}
      >
        <Trash2 className="size-3.5" />
      </button>
    </li>
  );
}
