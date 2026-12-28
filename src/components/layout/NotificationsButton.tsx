import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatWhen } from "@/lib/format";
import { notificationsQuery } from "@/services/queries";

export function NotificationsButton() {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(false);
  const { data = [] } = useQuery(notificationsQuery());
  const unseen = !seen && data.length > 0;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setSeen(true);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative text-ink"
          aria-label={unseen ? `Notifications, ${data.length} new` : "Notifications"}
        >
          <Bell className="size-5!" aria-hidden="true" />
          {unseen ? <span className="absolute top-2 right-2 size-2.5 rounded-full bg-primary ring-2 ring-background" aria-hidden="true" /> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-2">
        <p className="px-2 py-1.5 font-display font-bold text-ink">Notifications</p>
        {data.length === 0 ? (
          <p className="px-2 py-4 text-sm text-muted-foreground">You're all caught up.</p>
        ) : (
          <ul>
            {data.map((n) => (
              <li key={n.id}>
                <Link
                  to="/app/conversations/$id"
                  params={{ id: n.conversationId ?? "" }}
                  disabled={!n.conversationId}
                  onClick={() => setOpen(false)}
                  className="block rounded-lg px-2 py-2.5 hover:bg-secondary"
                >
                  <span className="block text-sm font-semibold text-ink">{n.title}</span>
                  <span className="block text-sm text-muted-foreground">{n.body}</span>
                  <span className="block text-xs text-meta">{formatWhen(n.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
