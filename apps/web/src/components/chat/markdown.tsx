import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Assistant text: GitHub-flavoured Markdown with compact table styling. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-chat text-sm leading-relaxed">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  );
}
