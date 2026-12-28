import { useQuery } from "@tanstack/react-query";
import { Terminal } from "lucide-react";
import { useState } from "react";
import { api } from "../services/api";
import { Card, Toggle } from "./ui";

interface RawLine { at: string; kind: "reading" | "frame" | "text" | "invalid" | "message" | "command"; text: string; detail: string }

const COLOR: Record<RawLine["kind"], string> = {
  reading: "text-emerald", frame: "text-accent", text: "text-mute", invalid: "text-danger", message: "text-teal", command: "text-warn",
};

/** The last serial lines received (and commands sent), newest first. */
export function RawSerialViewer({ height = "h-56" }: { height?: string }) {
  const [paused, setPaused] = useState(false);
  const raw = useQuery({ queryKey: ["hardware-raw"], queryFn: () => api<RawLine[]>("/hardware/raw?limit=80"), refetchInterval: paused ? false : 1500 });
  return (
    <Card title="Raw serial messages" icon={Terminal} actions={<Toggle checked={paused} onChange={setPaused} label="Pause" />}>
      <div className={`${height} overflow-y-auto rounded-xl border border-line bg-code p-2 font-mono text-[11px] leading-5`} aria-live="off">
        {raw.data?.length ? raw.data.map((l, i) => (
          <div key={`${l.at}-${i}`} className={`${COLOR[l.kind]} break-all`}>
            <span className="text-mute">{new Date(l.at).toLocaleTimeString()} [{l.kind === "command" ? "sent" : l.kind}]</span> {l.text.length > 220 ? `${l.text.slice(0, 220)}…` : l.text}
            {l.detail && <span className="text-warn"> ← {l.detail}</span>}
          </div>
        )) : <p className="text-mute">No serial lines received yet.</p>}
      </div>
      <p className="mt-1 text-xs text-mute">Green: reading · blue: device message · amber: command sent · grey: text · red: rejected, with the reason.</p>
    </Card>
  );
}
