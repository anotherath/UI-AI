"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export const COMPOSER_MODES = [
  { id: "auto", label: "Auto" },
  { id: "flash", label: "Flash" },
  { id: "search", label: "Search" },
  { id: "plan", label: "Plan" },
  { id: "retrieve", label: "Retrieve" },
  { id: "research", label: "Research" },
] as const;

export type ComposerModeId = (typeof COMPOSER_MODES)[number]["id"];

/** Catalog id (`provider:model`). Defaults to Luna until catalog syncs. */
export type ComposerModelId = string;

const DEFAULT_COMPOSER_MODEL: ComposerModelId = "vibi:gpt-6-luna";

type ComposerPrefsState = {
  mode: ComposerModeId;
  /** Main thread model. */
  model: ComposerModelId;
  /** Subsession rail model — independent from main. */
  subsessionModel: ComposerModelId;
  setMode: (mode: ComposerModeId) => void;
  setModel: (model: ComposerModelId) => void;
  setSubsessionModel: (model: ComposerModelId) => void;
};

export const useComposerPrefsStore = create<ComposerPrefsState>()(
  persist(
    (set) => ({
      mode: "auto",
      model: DEFAULT_COMPOSER_MODEL,
      subsessionModel: DEFAULT_COMPOSER_MODEL,
      setMode: (mode) => set({ mode }),
      setModel: (model) => set({ model }),
      setSubsessionModel: (model) => set({ subsessionModel: model }),
    }),
    {
      name: "ai-rag-composer-prefs",
      merge: (persisted, current) => {
        const stored = persisted as Partial<ComposerPrefsState> | undefined;
        const mode = COMPOSER_MODES.find(({ id }) => id === stored?.mode)?.id;
        return {
          ...current,
          mode: mode ?? current.mode,
          model: stored?.model ?? current.model,
          subsessionModel: stored?.subsessionModel ?? current.subsessionModel,
        };
      },
    },
  ),
);
