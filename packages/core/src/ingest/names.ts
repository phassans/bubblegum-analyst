/** "Market Rent ($)" → "market_rent". Empty when the text has no letters or digits. */
export function toSnakeCase(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** "uploads/Sales Q1.xlsx" → "Sales Q1". */
export function fileStem(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

/** SQL identifiers cannot start with a digit; prefix rather than drop information. */
export function toIdentifier(text: string, fallback: string): string {
  const snake = toSnakeCase(text) || fallback;
  return /^\d/.test(snake) ? `t_${snake}` : snake;
}
