"use client";

import { BellIcon, CheckCheckIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { relativeTime } from "@/lib/format";
import { markAllRead, markRead } from "@/server/actions/notifications";

type Item = { id: string; type: string; text: string; href: string; read: boolean; createdAt: number };
type Payload = { unreadCount: number; items: Item[] };

const POLL_MS = 30_000;

export function NotificationBell() {
  const [data, setData] = useState<Payload>({ unreadCount: 0, items: [] });
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const signedOut = useRef(false);

  const load = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (res.status === 401) {
        signedOut.current = true; // signed out: stop polling, including on focus
        return false;
      }
      if (!res.ok) throw new Error();
      setData(await res.json());
      setFailed(false);
    } catch {
      setFailed(true);
    }
    return true;
  }, []);

  useEffect(() => {
    const timer = setInterval(() => tick(), POLL_MS);
    const tick = () => {
      if (signedOut.current || document.visibilityState === "hidden") return;
      void load().then((ok) => !ok && clearInterval(timer));
    };
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  function onItem(n: Item) {
    setOpen(false);
    if (n.read) return;
    setData((d) => ({
      unreadCount: Math.max(0, d.unreadCount - 1),
      items: d.items.map((i) => (i.id === n.id ? { ...i, read: true } : i)),
    }));
    void markRead({ notificationId: n.id });
  }

  function onAll() {
    setData((d) => ({ unreadCount: 0, items: d.items.map((i) => ({ ...i, read: true })) }));
    void markAllRead({});
  }

  const unread = data.unreadCount;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          />
        }
      >
        <BellIcon />
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground tabular-nums"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-0 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <h2 className="text-sm font-semibold">Notifications</h2>
          <Button variant="ghost" size="xs" disabled={unread === 0} onClick={onAll}>
            <CheckCheckIcon /> Mark all as read
          </Button>
        </div>
        {failed && <p className="px-3 py-2 text-xs text-destructive">Could not refresh. Showing the last known list.</p>}
        {data.items.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">You are all caught up.</p>
        ) : (
          <ul className="max-h-96 overflow-y-auto">
            {data.items.map((n) => (
              <li key={n.id}>
                <Link
                  href={n.href}
                  onClick={() => onItem(n)}
                  className="flex gap-2.5 px-3 py-2.5 outline-none hover:bg-muted focus-visible:bg-muted"
                >
                  <span
                    aria-hidden
                    className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-primary"}`}
                  />
                  <span className="min-w-0">
                    <span className={`block text-sm ${n.read ? "text-muted-foreground" : "font-medium"}`}>
                      {n.read ? "" : <span className="sr-only">Unread: </span>}
                      {n.text}
                    </span>
                    <span className="block text-xs text-muted-foreground">{relativeTime(n.createdAt)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
