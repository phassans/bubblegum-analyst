import type { UIMessage } from "ai";
import { Sparkles } from "lucide-react";
import { Markdown } from "./markdown";
import { ToolPart, type ToolPartLike } from "./tool-part";

export function MessageView({ message }: { message: UIMessage }) {
  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    return (
      <div className="flex justify-end">
        <p className="max-w-[80%] rounded-2xl rounded-br-md bg-foreground px-4 py-2.5 text-sm whitespace-pre-wrap text-background">{text}</p>
      </div>
    );
  }

  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Sparkles className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1 space-y-2.5">
        {message.parts.map((part, i) => {
          if (part.type === "text") return <Markdown key={i}>{part.text}</Markdown>;
          if (part.type.startsWith("tool-")) return <ToolPart key={i} part={part as ToolPartLike} />;
          return null;
        })}
      </div>
    </div>
  );
}
