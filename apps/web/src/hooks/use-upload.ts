"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { UploadResult } from "@/lib/types";

/** Upload spreadsheets and report each file's cleaning summary as a toast. */
export function useUpload(onUploaded: () => void) {
  const [uploading, setUploading] = useState(false);

  async function upload(files: FileList | File[] | null) {
    const list = files ? Array.from(files) : [];
    if (list.length === 0) return;
    setUploading(true);
    const form = new FormData();
    for (const file of list) form.append("files", file);
    try {
      const response = await fetch("/api/uploads", { method: "POST", body: form });
      const body = (await response.json()) as { results?: UploadResult[]; error?: string };
      if (!response.ok || !body.results) throw new Error(body.error ?? response.statusText);
      for (const result of body.results) {
        if (result.error) toast.error(result.fileName, { description: result.error });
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
      toast.error("Upload failed", { description: error instanceof Error ? error.message : String(error) });
    } finally {
      setUploading(false);
    }
  }

  return { upload, uploading };
}
