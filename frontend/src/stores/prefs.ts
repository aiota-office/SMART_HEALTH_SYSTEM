import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Quality = "low" | "medium" | "high";

interface Prefs {
  theme: "dark" | "light";
  language: string;
  reducedMotion: boolean;
  kiosk: boolean;
  performance: boolean;
  quality: Quality;
  widgets: string[];
  hiddenWidgets: string[];
  update: (p: Partial<Omit<Prefs, "update">>) => void;
}

const isKioskScreen = typeof window !== "undefined" && window.innerWidth <= 1280 && window.innerHeight <= 800;

export const DEFAULT_WIDGETS = ["vitals", "waves", "status", "devices", "recent", "progress", "system"];

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      theme: "dark",
      language: "en",
      reducedMotion: false,
      kiosk: isKioskScreen,
      performance: isKioskScreen,
      quality: isKioskScreen ? "low" : "medium",
      widgets: DEFAULT_WIDGETS,
      hiddenWidgets: [],
      update: (p) => set(p),
    }),
    { name: "aiota-prefs" },
  ),
);
