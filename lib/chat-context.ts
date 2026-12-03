"use client";

import { create } from "zustand";
import { requestChatContextPreferences } from "@/lib/chat-api";

type BrowserLocation = {
  source: "browser";
  latitude: number;
  longitude: number;
  accuracy_m: number;
};

type ContextChanges = {
  timezone?: string | null;
  location?: BrowserLocation | null;
  location_enabled?: false;
};

type ContextUpdate = ContextChanges & { update_id: string };

export type ChatContextRequest = {
  browser_context_id: string;
  context_update?: ContextUpdate;
};

export type ResolvedChatLocation = {
  source: "browser" | "ip";
  city: string | null;
  region?: string | null;
  country_code?: string | null;
};

type ContextState = {
  locationEnabled: boolean | null;
  locations: Record<string, ResolvedChatLocation | null>;
  saving: boolean;
  preferenceError: string | null;
};

const initialState: ContextState = {
  locationEnabled: null,
  locations: {},
  saving: false,
  preferenceError: null,
};

export const useChatContext = create<ContextState>(() => initialState);

const BROWSER_ID_KEY = "ui-ai-browser-context";
const LOCATION_MAX_AGE_MS = 5 * 60_000;
// Refresh the backend's 15-minute browser location record before it expires.
const LOCATION_RESYNC_MS = 10 * 60_000;
const LOCATION_WAIT_MS = 1_000;
const MAX_LOCATION_ACCURACY_M = 10_000;
const MIN_LOCATION_CHANGE_M = 1_000;

const acknowledged = new Map<string, ContextChanges>();
const locationSyncedAt = new Map<string, number>();
const pending = new Map<string, ContextUpdate>();

let accountId: string | null = null;
let accountVersion = 0;
let preferenceVersion = 0;
let needsDisable = false;
let requestedPositionOnEntry = false;
let memoryBrowserId: string | undefined;
let location: BrowserLocation | null | undefined;
let checkedAt = 0;
let locationVersion = 0;
let locationRequest: Promise<void> | undefined;

function storageRead(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageWrite(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Private or restricted browser storage can fall back to this tab's memory.
  }
}

function uuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();

  // getRandomValues is available even when an insecure origin disables randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return [hex.slice(0, 4), hex.slice(4, 6), hex.slice(6, 8), hex.slice(8, 10), hex.slice(10)]
    .map((part) => part.join(""))
    .join("-");
}

function browserId() {
  if (memoryBrowserId) return memoryBrowserId;
  const stored = storageRead(BROWSER_ID_KEY);
  const valid = stored && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(stored);
  memoryBrowserId = valid ? stored : uuid();
  if (!valid) storageWrite(BROWSER_ID_KEY, memoryBrowserId);
  return memoryBrowserId;
}

function disableKey(id: string) {
  return `ui-ai-chat-location-disabled:${id}`;
}

function clearPosition() {
  ++locationVersion;
  location = undefined;
  checkedAt = 0;
  locationRequest = undefined;
}

function hideLocations() {
  clearPosition();
  // Keep the knowledge that location was sent, but release exact coordinates.
  for (const [key, context] of acknowledged) {
    if (context.location !== undefined) acknowledged.set(key, { ...context, location: null });
  }
  locationSyncedAt.clear();
  pending.clear();
  useChatContext.setState({ locationEnabled: false, locations: {} });
}

export function bindChatContextAccount(id: string | null) {
  if (accountId === id) return;
  accountId = id;
  ++accountVersion;
  ++preferenceVersion;
  acknowledged.clear();
  locationSyncedAt.clear();
  pending.clear();
  clearPosition();
  requestedPositionOnEntry = false;
  needsDisable = id !== null && storageRead(disableKey(id)) === "1";
  useChatContext.setState({
    ...initialState,
    locationEnabled: needsDisable ? false : null,
  });
}

export async function syncChatContextPreferences(): Promise<void> {
  if (!accountId || useChatContext.getState().saving) return;
  if (needsDisable) {
    await setChatLocationEnabled(false);
    return;
  }

  const version = ++preferenceVersion;
  try {
    const enabled = await requestChatContextPreferences(undefined, AbortSignal.timeout(5_000));
    if (version !== preferenceVersion) return;
    if (!enabled) hideLocations();
    useChatContext.setState({ locationEnabled: enabled, preferenceError: null });
  } catch {
    if (version === preferenceVersion) {
      useChatContext.setState({ preferenceError: "Could not load chat location settings." });
    }
  }
}

export async function setChatLocationEnabled(enabled: boolean): Promise<void> {
  const id = accountId;
  if (!id || useChatContext.getState().saving) return;

  const version = ++preferenceVersion;
  if (!enabled) {
    needsDisable = true;
    storageWrite(disableKey(id), "1");
    hideLocations();
  }
  useChatContext.setState({ saving: true, preferenceError: null });
  try {
    const saved = await requestChatContextPreferences(enabled, AbortSignal.timeout(5_000));
    if (version !== preferenceVersion) return;
    if (saved !== enabled) throw new Error("Location preference was not saved.");
    needsDisable = false;
    storageWrite(disableKey(id), null);
    useChatContext.setState({ locationEnabled: saved });
    if (saved) void requestChatPositionOnEntry().catch(() => {});
  } catch {
    if (version === preferenceVersion) {
      useChatContext.setState({ preferenceError: "Could not save chat location settings." });
    }
  } finally {
    if (version === preferenceVersion) useChatContext.setState({ saving: false });
  }
}

export function syncChatContextStorage(key: string | null) {
  if (!accountId || key !== disableKey(accountId)) return;
  needsDisable = storageRead(key) === "1";
  if (needsDisable) {
    ++preferenceVersion;
    hideLocations();
    useChatContext.setState({ saving: false });
  } else {
    void syncChatContextPreferences();
  }
}

export function clearChatBrowserPosition() {
  clearPosition();
  location = null;
}

export async function requestChatPositionOnEntry(): Promise<void> {
  if (!accountId || useChatContext.getState().locationEnabled !== true) return;
  const version = accountVersion;
  const shouldAsk = !requestedPositionOnEntry;
  requestedPositionOnEntry = true;
  // A send may already be checking permission silently while the app opens.
  if (shouldAsk && locationRequest) await locationRequest;
  if (version === accountVersion)
    await refreshChatPosition({ allowPrompt: shouldAsk && !location });
}

export async function refreshChatPosition({
  allowPrompt = false,
  ignoreCache = false,
}: { allowPrompt?: boolean; ignoreCache?: boolean } = {}): Promise<void> {
  if (
    useChatContext.getState().locationEnabled !== true ||
    window.isSecureContext === false ||
    !navigator.geolocation
  )
    return;
  if (locationRequest) return locationRequest;
  if (!allowPrompt && !ignoreCache && Date.now() - checkedAt < LOCATION_MAX_AGE_MS) return;

  const version = locationVersion;
  const stillActive = () =>
    version === locationVersion && useChatContext.getState().locationEnabled === true;

  const request = (async () => {
    let permission: PermissionState | undefined;
    try {
      permission = (await navigator.permissions?.query({ name: "geolocation" }))?.state;
    } catch {
      // Older browsers can still show their permission prompt on entry.
    }
    if (permission === "denied" || (!allowPrompt && permission !== "granted")) {
      if (stillActive()) location = null;
      return;
    }
    if (!stillActive()) return;

    await new Promise<void>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (stillActive()) {
            location =
              coords.accuracy <= MAX_LOCATION_ACCURACY_M
                ? {
                    source: "browser",
                    latitude: coords.latitude,
                    longitude: coords.longitude,
                    accuracy_m: coords.accuracy,
                  }
                : null;
          }
          resolve();
        },
        () => {
          if (stillActive()) location = null;
          resolve();
        },
        { maximumAge: 0, timeout: 10_000 },
      );
    });
  })();

  locationRequest = request;
  try {
    await request;
  } finally {
    if (locationRequest === request) {
      locationRequest = undefined;
      checkedAt = Date.now();
    }
  }
}

function sameLocation(
  previous: BrowserLocation | null | undefined,
  next: BrowserLocation | null,
): boolean {
  if (!previous || !next) return previous === next;

  const radians = Math.PI / 180;
  const lat = Math.sin(((next.latitude - previous.latitude) * radians) / 2);
  const lon = Math.sin(((next.longitude - previous.longitude) * radians) / 2);
  const haversine =
    lat ** 2 + Math.cos(previous.latitude * radians) * Math.cos(next.latitude * radians) * lon ** 2;
  const distance = 12_742_000 * Math.asin(Math.min(1, Math.sqrt(haversine)));
  return distance < Math.max(MIN_LOCATION_CHANGE_M, previous.accuracy_m, next.accuracy_m);
}

async function waitForPosition(signal?: AbortSignal) {
  if (signal?.aborted) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopWaiting: (() => void) | undefined;
  try {
    await Promise.race([
      refreshChatPosition().catch(() => {}),
      new Promise<void>((resolve) => {
        stopWaiting = resolve;
        timer = setTimeout(resolve, LOCATION_WAIT_MS);
        signal?.addEventListener("abort", resolveAbort, { once: true });
      }),
    ]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", resolveAbort);
  }

  function resolveAbort() {
    stopWaiting?.();
  }
}

export async function prepareChatContext(
  key: string,
  options: { regenerate?: boolean; signal?: AbortSignal; waitForLocation?: boolean } = {},
): Promise<ChatContextRequest> {
  const version = accountVersion;
  const request: ChatContextRequest = { browser_context_id: browserId() };
  if (
    !options.regenerate &&
    options.waitForLocation !== false &&
    useChatContext.getState().locationEnabled === true
  ) {
    await waitForPosition(options.signal);
  }
  options.signal?.throwIfAborted();
  if (version !== accountVersion) throw new Error("The signed-in account changed.");

  const changes: ContextChanges = {};
  if (needsDisable) changes.location_enabled = false;

  if (!options.regenerate) {
    const previous = acknowledged.get(key);
    const queued = pending.get(key);
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
    const { locationEnabled } = useChatContext.getState();
    const desiredLocation = location;
    const refreshLocation =
      desiredLocation?.source === "browser" &&
      Date.now() - (locationSyncedAt.get(key) ?? 0) >= LOCATION_RESYNC_MS;

    if (
      timezone !== previous?.timezone ||
      (queued?.timezone !== undefined && queued.timezone !== timezone)
    ) {
      changes.timezone = timezone;
    }
    if (
      locationEnabled === true &&
      desiredLocation !== undefined &&
      (refreshLocation ||
        !sameLocation(previous?.location, desiredLocation) ||
        (queued?.location !== undefined && !sameLocation(queued.location, desiredLocation)))
    ) {
      changes.location =
        queued?.location !== undefined && sameLocation(queued.location, desiredLocation)
          ? queued.location
          : desiredLocation;
    }
  }

  if (Object.keys(changes).length > 0) {
    const existing = pending.get(key);
    const { update_id: existingId, ...existingChanges } = existing ?? {};
    const sameUpdate = JSON.stringify(changes) === JSON.stringify(existingChanges);
    request.context_update = {
      ...changes,
      update_id: sameUpdate && existingId ? existingId : uuid(),
    };
    pending.set(key, request.context_update);
  }
  return request;
}

export function remapChatContext(previousKey: string, sessionId: string) {
  const update = pending.get(previousKey);
  if (update) {
    pending.delete(previousKey);
    pending.set(sessionId, update);
  }
}

export function captureChatContextScope() {
  const version = accountVersion;
  return (sessionId: string, event: Record<string, unknown>) => {
    if (version === accountVersion) receiveChatContext(sessionId, event);
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : undefined;
}

function readLocation(value: unknown): ResolvedChatLocation | null {
  const data = asRecord(value);
  if (data?.source !== "browser" && data?.source !== "ip") return null;
  const city = typeof data.city === "string" ? data.city : null;
  const region = typeof data.region === "string" ? data.region : null;
  if (!city && !region) return null;
  return {
    source: data.source,
    city,
    region,
    country_code: typeof data.country_code === "string" ? data.country_code : null,
  };
}

function receiveChatContext(sessionId: string, event: Record<string, unknown>) {
  if (!accountId || (event.browser_context_id && event.browser_context_id !== browserId())) return;
  const ack = asRecord(event.context_ack);
  const update = pending.get(sessionId);

  if (ack && update && update.update_id === ack.update_id) {
    const { update_id: _id, location_enabled: disabled, ...changes } = update;
    acknowledged.set(sessionId, { ...acknowledged.get(sessionId), ...changes });
    if (changes.location?.source === "browser") locationSyncedAt.set(sessionId, Date.now());
    else if (changes.location !== undefined) locationSyncedAt.delete(sessionId);
    pending.delete(sessionId);
    if (disabled === false && ack.location_enabled === false && needsDisable) {
      needsDisable = false;
      storageWrite(disableKey(accountId), null);
    }
  }

  const resolved = asRecord(event.chat_context) ?? ack;
  if (resolved && "location" in resolved && useChatContext.getState().locationEnabled === true) {
    useChatContext.setState((state) => ({
      locations: { ...state.locations, [sessionId]: readLocation(resolved.location) },
    }));
  }
}
