import { create } from "zustand";

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "error" | "success";
}

interface ToastState {
  items: Toast[];
  push: (text: string, tone?: Toast["tone"]) => void;
  dismiss: (id: number) => void;
}

let next = 1;

export const useToast = create<ToastState>((set) => ({
  items: [],
  push: (text, tone = "info") => {
    const id = next++;
    set((s) => ({ items: [...s.items.slice(-3), { id, text, tone }] }));
    setTimeout(() => set((s) => ({ items: s.items.filter((t) => t.id !== id) })), 6000);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((t) => t.id !== id) })),
}));

export const toast = (text: string, tone?: Toast["tone"]) => useToast.getState().push(text, tone);
