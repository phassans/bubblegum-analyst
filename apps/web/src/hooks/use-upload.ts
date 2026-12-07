"use client";

import { useState } from "react";
import { toast } from "sonner";
import { isFileError, type PreviewResult, type UploadResult } from "@/lib/types";

export interface PendingUpload {
  files: File[];
  previews: PreviewResult[];
}

async function postFiles<T>(url: string, files: File[]): Promise<T[]> {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  const response = await fetch(url, { method: "POST", body: form });
  const body = (await response.json()) as { results?: T[]; error?: string };
  if (!response.ok || !body.results) throw new Error(body.error ?? response.statusText);
  return body.results;
}

/**
 * Two-step upload: preview (server cleans, stores nothing) then save the files the
 * user kept. The browser still holds the File objects, so no server-side staging is needed.
 */
export function useUpload(onUploaded: () => void) {
  const [busy, setBusy] = useState<"previewing" | "saving" | null>(null);
  const [pending, setPending] = useState<PendingUpload | null>(null);

  async function preview(fileList: FileList | File[] | null) {
    const files = fileList ? Array.from(fileList) : [];
    if (files.length === 0) return;
    setBusy("previewing");
    try {
      setPending({ files, previews: await postFiles<PreviewResult>("/api/uploads/preview", files) });
    } catch (error) {
      toast.error("Could not read the files", { description: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(null);
    }
  }

  async function save(fileNames: string[]) {
    if (!pending) return;
    const files = pending.files.filter((f) => fileNames.includes(f.name));
    setBusy("saving");
    try {
      const results = await postFiles<UploadResult>("/api/uploads", files);
      const failed = results.filter(isFileError);
      for (const f of failed) toast.error(f.fileName, { description: f.error });
      const saved = results.length - failed.length;
      if (saved > 0) toast.success(`Saved ${saved} ${saved === 1 ? "file" : "files"}`, { description: "Ready to ask about in chat." });
      setPending(null);
      onUploaded();
    } catch (error) {
      toast.error("Upload failed", { description: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(null);
    }
  }

  return { preview, save, cancel: () => setPending(null), pending, busy };
}
