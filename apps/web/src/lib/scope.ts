/** Which uploads the chat may use: every file, or an explicit selection. */
export type Scope = "all" | string[];

export function scopeLabel(scope: Scope, total: number): string {
  if (scope === "all") return `All data · ${total} ${total === 1 ? "file" : "files"}`;
  if (scope.length === 0) return "No files selected";
  return `Focused on ${scope.length} of ${total} files`;
}

/** Request payload: omit uploadIds for "all" so new uploads are included automatically. */
export function scopeToRequest(scope: Scope): { uploadIds?: string[] } {
  return scope === "all" ? {} : { uploadIds: scope };
}
