import type { UIMessage } from "ai";
import { cn } from "@/lib/utils";
import { Markdown } from "./markdown";
import { ToolPart, type ToolPartLike } from "./tool-part";

export function MessageView({ message }: { message: UIMessage }) {
  const isUser = message.role === "user";
  return (
    <div className={cn("flex", isUser ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] space-y-2",
          isUser && "rounded-2xl rounded-br-sm bg-primary px-4 py-2 text-primary-foreground",
        )}
      >
        {message.parts.map((part, i) => {
          if (part.type === "text") return isUser ? <p key={i} className="whitespace-pre-wrap text-sm">{part.text}</p> : <Markdown key={i}>{part.text}</Markdown>;
          if (part.type.startsWith("tool-")) return <ToolPart key={i} part={part as ToolPartLike} />;
          return null;
        })}
      </div>
    </div>
  );
}
