"use client";

import { useEffect } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import {
  bindChatContextAccount,
  clearChatBrowserPosition,
  refreshChatPosition,
  requestChatPositionOnEntry,
  syncChatContextPreferences,
  syncChatContextStorage,
} from "@/lib/chat-context";

export function SyncChatContext() {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  useEffect(() => {
    bindChatContextAccount(userId);
    if (!userId) return;

    let active = true;
    let permission: PermissionStatus | undefined;
    const refresh = async () => {
      if (document.visibilityState !== "visible") return;
      await syncChatContextPreferences();
      if (active) await requestChatPositionOnEntry().catch(() => {});
    };
    const onPermissionChange = () => {
      if (permission?.state === "granted") {
        if (document.visibilityState === "visible") {
          void refreshChatPosition({ ignoreCache: true }).catch(() => {});
        }
      } else {
        clearChatBrowserPosition();
      }
    };
    const onStorage = (event: StorageEvent) => syncChatContextStorage(event.key);

    void refresh();
    void navigator.permissions
      ?.query({ name: "geolocation" })
      .then((status) => {
        if (!active) return;
        permission = status;
        permission.addEventListener("change", onPermissionChange);
      })
      .catch(() => {});

    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", onStorage);
      permission?.removeEventListener("change", onPermissionChange);
      bindChatContextAccount(null);
    };
  }, [userId]);

  return null;
}
