"use client";

import { ChevronDown, History, MessageSquare, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { deleteChat, type ChatSummaryJson } from "@/lib/chats";
import { timeAgo } from "@/lib/format";

interface ChatHistoryProps {
  chats: ChatSummaryJson[] | undefined;
  currentId: string;
  currentTitle: string;
  onOpen: (id: string) => void;
  onDeleted: (id: string) => void;
}

/** Header control: the open chat's title, and a menu of saved chats. */
export function ChatHistory({ chats, currentId, currentTitle, onOpen, onDeleted }: ChatHistoryProps) {
  async function remove(id: string) {
    try {
      await deleteChat(id);
      onDeleted(id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Delete failed");
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="max-w-[45%] min-w-0 gap-1.5 px-2 font-medium">
          <History className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{currentTitle}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-96 w-80 overflow-y-auto">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Recent chats</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {chats?.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">No saved chats yet.</p>}
        {chats?.map((chat) => (
          <DropdownMenuItem key={chat.id} onSelect={() => onOpen(chat.id)} className="group gap-2" data-current={chat.id === currentId}>
            <MessageSquare className="size-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className={`truncate text-[13px] ${chat.id === currentId ? "font-semibold" : ""}`}>{chat.title}</p>
              <p className="text-[11px] text-muted-foreground">{timeAgo(chat.updatedAt)}</p>
            </div>
            <button
              type="button"
              aria-label={`Delete ${chat.title}`}
              className="rounded p-1 opacity-0 group-hover:opacity-100 hover:text-destructive"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void remove(chat.id);
              }}
            >
              <Trash2 className="size-3.5" />
            </button>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
