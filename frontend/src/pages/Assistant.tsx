import { useMutation, useQuery } from "@tanstack/react-query";
import { Bot, Send, ShieldAlert, User as UserIcon } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, Input, Note, PageHeader, Select, Toggle } from "../components/ui";
import { api, post } from "../services/api";
import type { ExperimentSummary, SessionRow } from "../types";

interface Answer { answer: string; provider: "local" | "external" | "safety"; note?: string | null; sources: { n: number; title: string; source: string }[] }
interface Message { role: "user" | "assistant"; text: string; meta?: Answer }

const SUGGESTIONS = ["How does the GSR sensor work?", "Why use a 50 Hz notch filter on ECG?", "What does the QRS complex represent?", "Why can't the MAX30102 meet the 22-bit requirement?"];

export default function Assistant() {
  const status = useQuery({ queryKey: ["assistant-status"], queryFn: () => api<{ external_available: boolean; consent: boolean; model: string | null }>("/assistant/status") });
  const experiments = useQuery({ queryKey: ["experiments"], queryFn: () => api<ExperimentSummary[]>("/experiments") });
  const sessions = useQuery({ queryKey: ["sessions", ""], queryFn: () => api<SessionRow[]>("/sessions?limit=50") });
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [experiment, setExperiment] = useState("");
  const [session, setSession] = useState<number | null>(null);
  const [external, setExternal] = useState(false);
  const [share, setShare] = useState(false);
  const ask = useMutation({
    mutationFn: (question: string) => post<Answer>("/assistant/ask", { question, experiment_code: experiment, session_id: session, use_external: external, share_recording: share && external }),
    onSuccess: (r) => setMessages((m) => [...m, { role: "assistant", text: r.answer, meta: r }]),
  });
  const send = (q: string) => {
    if (q.trim().length < 3) return;
    setMessages((m) => [...m, { role: "user", text: q }]);
    setText("");
    ask.mutate(q);
  };

  return (
    <>
      <PageHeader title="AI Lab Assistant" subtitle="Answers come from the lab's own documentation with numbered sources. Works offline using local search." icon={Bot} />
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card className="flex min-h-[60vh] flex-col">
          <div className="flex-1 space-y-3 overflow-y-auto" aria-live="polite">
            {!messages.length && (
              <div className="space-y-2">
                <p className="text-sm text-mute">Try a question:</p>
                {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} className="block min-h-10 rounded-xl border border-line px-3 text-left text-sm hover:border-accent/60">{s}</button>)}
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`flex gap-2 ${m.role === "user" ? "justify-end" : ""}`}>
                {m.role === "assistant" && <Bot className="mt-1 size-5 shrink-0 text-accent" />}
                <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${m.role === "user" ? "bg-accent/15" : "bg-white/5"}`}>
                  <p className="whitespace-pre-wrap">{m.text}</p>
                  {m.meta && (
                    <div className="mt-2 space-y-1 border-t border-line pt-2 text-xs text-mute">
                      <Badge tone={m.meta.provider === "external" ? "accent" : m.meta.provider === "safety" ? "warn" : "neutral"}>{m.meta.provider === "external" ? `AI (${status.data?.model})` : m.meta.provider === "safety" ? "safety response" : "local search"}</Badge>
                      {m.meta.note && <p>{m.meta.note}</p>}
                      {m.meta.sources.map((s) => <p key={s.n}>[{s.n}] {s.title} — {s.source}</p>)}
                    </div>
                  )}
                </div>
                {m.role === "user" && <UserIcon className="mt-1 size-5 shrink-0 text-mute" />}
              </div>
            ))}
            {ask.isPending && <p className="text-sm text-mute">Searching the knowledge base…</p>}
          </div>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="Ask about sensors, signals, filters or procedures" aria-label="Question" />
            <Button type="submit" variant="primary" icon={Send} disabled={ask.isPending || text.trim().length < 3}>Ask</Button>
          </form>
        </Card>
        <div className="space-y-4">
          <Card title="Context">
            <label className="block text-xs text-mute">Experiment<Select value={experiment} onChange={(e) => setExperiment(e.target.value)}><option value="">None</option>{experiments.data?.map((e) => <option key={e.code} value={e.code}>{e.title}</option>)}</Select></label>
            <label className="mt-2 block text-xs text-mute">Recording<Select value={session ?? ""} onChange={(e) => setSession(Number(e.target.value) || null)}><option value="">None</option>{sessions.data?.map((s) => <option key={s.id} value={s.id}>#{s.id} {s.name}</option>)}</Select></label>
          </Card>
          <Card title="External AI provider">
            {status.data?.external_available ? (
              <>
                <Toggle checked={external} onChange={setExternal} disabled={!status.data.consent} label={`Use ${status.data.model}`} />
                {!status.data.consent && <p className="text-xs text-warn">Allow external AI use in Settings first.</p>}
                {external && session && <Toggle checked={share} onChange={setShare} label="Send this recording's summary statistics" />}
                <p className="text-xs text-mute">Questions are sent to an external service. Recording data is sent only if you switch it on above.</p>
              </>
            ) : <p className="text-sm text-mute">Not configured — the assistant uses local knowledge search only.</p>}
          </Card>
          <Note tone="warn"><ShieldAlert className="mr-1 inline size-4" />The assistant does not diagnose, recommend treatment or interpret readings clinically.</Note>
        </div>
      </div>
    </>
  );
}
