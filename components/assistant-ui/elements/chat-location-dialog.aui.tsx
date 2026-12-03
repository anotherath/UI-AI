"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  setChatLocationEnabled,
  syncChatContextPreferences,
  useChatContext,
} from "@/lib/chat-context";
import { useChatSessionsStore } from "@/lib/chat-sessions-store";
import { useContextRailStore } from "@/lib/context-rail-store";
import { useSubsessionsStore } from "@/lib/subsessions-store";

type ChatLocationDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function ChatLocationSummary({ sessionId }: { sessionId: string | null }) {
  const location = useChatContext((state) =>
    state.locationEnabled === true && sessionId ? state.locations[sessionId] : undefined,
  );
  const place = location?.city ?? location?.region;
  if (!location || !place) return null;

  return (
    <div className="mr-2 flex max-w-[45vw] items-center gap-1.5 text-[11px] text-zinc-400">
      <span className="truncate" title={place}>
        {place}
      </span>
      {location.source === "ip" ? (
        <a
          className="shrink-0 underline underline-offset-2"
          href="https://db-ip.com/"
          target="_blank"
          rel="noreferrer"
          aria-label="IP Geolocation by DB-IP"
        >
          DB-IP estimate
        </a>
      ) : null}
      {location.source === "browser" ? (
        <a
          className="shrink-0 underline underline-offset-2"
          href="https://www.geonames.org/"
          target="_blank"
          rel="noreferrer"
          aria-label="Nearest place from GeoNames"
        >
          GeoNames
        </a>
      ) : null}
    </div>
  );
}

export function ChatLocationDialog(props: ChatLocationDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open ? <ChatLocationSettings /> : null}
    </Dialog>
  );
}

function ChatLocationSettings() {
  const enabled = useChatContext((state) => state.locationEnabled);
  const error = useChatContext((state) => state.preferenceError);
  const saving = useChatContext((state) => state.saving);
  const mainSession = useChatSessionsStore((state) => state.activeSessionId);
  const isSubsession = useContextRailStore((state) => state.panel === "subsession-chat");
  const subSession = useSubsessionsStore((state) => state.activeId);
  const sessionId = isSubsession ? (subSession ?? mainSession) : mainSession;
  const location = useChatContext((state) => (sessionId ? state.locations[sessionId] : undefined));

  const locationLabel = location
    ? [...new Set([location.city, location.region, location.country_code].filter(Boolean))].join(
        ", ",
      )
    : null;

  return (
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
      <DialogHeader className="pr-7">
        <DialogTitle>Chat location</DialogTitle>
        <DialogDescription>
          Chat requests browser location when you enter the app. If browser location is unavailable,
          chat can estimate your area from your IP address.
        </DialogDescription>
      </DialogHeader>

      <label className="flex items-center justify-between gap-3">
        <span>Use location in chat</span>
        <input
          type="checkbox"
          className="size-4 accent-white"
          checked={enabled === true}
          disabled={enabled === null || saving}
          onChange={(event) => void setChatLocationEnabled(event.target.checked)}
        />
      </label>
      {saving ? (
        <p role="status" className="text-muted-foreground">
          Saving settings…
        </p>
      ) : null}
      {error ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-red-300">
            {error}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void syncChatContextPreferences()}
          >
            Retry sync
          </Button>
        </div>
      ) : null}

      {enabled === true ? (
        <div aria-live="polite" className="rounded-lg border border-white/10 px-3 py-2">
          <p className="font-medium">{locationLabel ?? "No location used in this chat yet"}</p>
          {location?.source === "ip" ? (
            <p className="text-muted-foreground">
              IP estimate ·{" "}
              <a className="underline" href="https://db-ip.com/" target="_blank" rel="noreferrer">
                IP Geolocation by DB-IP
              </a>
            </p>
          ) : null}
          {location?.source === "browser" ? (
            <p className="text-muted-foreground">
              Nearest place ·{" "}
              <a
                className="underline"
                href="https://www.geonames.org/"
                target="_blank"
                rel="noreferrer"
              >
                GeoNames
              </a>
            </p>
          ) : null}
        </div>
      ) : null}
    </DialogContent>
  );
}
