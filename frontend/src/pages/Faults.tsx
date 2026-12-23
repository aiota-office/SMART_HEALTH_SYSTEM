import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lightbulb, Shuffle, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Waveform } from "../charts/Waveform";
import { Badge, Button, Card, Note, PageHeader, Select, Tabs } from "../components/ui";
import { api, post } from "../services/api";
import { can, useAuth } from "../stores/auth";
import { live, useLive } from "../stores/live";

interface Fault { code: string; title: string; explanation: string }
interface Result { correct: boolean; score: number; xp_gained: number; actual: string; title: string; explanation: string }

export default function Faults() {
  const [tab, setTab] = useState<"explore" | "challenge">("explore");
  const faults = useQuery({ queryKey: ["faults"], queryFn: () => api<Fault[]>("/faults") });
  const active = useLive((s) => s.fault);
  const mode = useLive((s) => s.mode);
  const user = useAuth((s) => s.user);
  const qc = useQueryClient();
  const [challenge, setChallenge] = useState<number | null>(null);
  const [hints, setHints] = useState<string[]>([]);
  const [guess, setGuess] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => () => live.fault(null), []); // leaving the page clears any injected fault

  const start = useMutation({
    mutationFn: () => post<{ id: number }>("/faults/challenge"),
    onSuccess: ({ id }) => {
      if (mode !== "simulation") live.setMode("simulation");
      setChallenge(id);
      setHints([]);
      setGuess("");
      setResult(null);
      setTimeout(() => live.challenge(id), 50);
    },
  });
  const hint = useMutation({ mutationFn: () => post<{ hint: string }>(`/faults/challenge/${challenge}/hint`), onSuccess: (r) => setHints((h) => [...h, r.hint]) });
  const answer = useMutation({
    mutationFn: () => post<Result>(`/faults/challenge/${challenge}/answer`, { fault_code: guess }),
    onSuccess: (r) => { setResult(r); live.fault(null); void qc.invalidateQueries({ queryKey: ["progress"] }); },
  });

  return (
    <>
      <PageHeader title="Fault Simulation Lab" subtitle="Practise troubleshooting on simulated faults. Faults change only the simulated stream — nothing is ever sent to real hardware." icon={TriangleAlert} />
      <div className="mb-4"><Tabs value={tab} onChange={(t) => { setTab(t); live.fault(null); }} items={[{ value: "explore", label: "Explore faults" }, { value: "challenge", label: "Diagnosis challenge" }]} /></div>
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <Card title="Simulated ECG stream" actions={active.code ? <Badge tone="danger">Fault active</Badge> : <Badge tone="success">Normal</Badge>}>
          <Waveform channel="ECG" seconds={6} height={220} />
          {active.log && <p className="mt-2 font-mono text-xs text-warn">log › {active.log}</p>}
          {mode !== "simulation" && <Note tone="warn">Switch to simulation mode to see injected faults.</Note>}
        </Card>
        {tab === "explore" ? (
          <Card title="Inject a fault">
            <div className="space-y-2">
              <Button className="w-full" variant={!active.code ? "primary" : "secondary"} onClick={() => live.fault(null)}>No fault</Button>
              {faults.data?.map((f) => (
                <details key={f.code} className="rounded-xl border border-line" open={active.code === f.code}>
                  <summary className="flex min-h-11 cursor-pointer items-center justify-between px-3 text-sm">
                    {f.title}
                    <Button size="sm" variant={active.code === f.code ? "primary" : "secondary"} onClick={(e) => { e.preventDefault(); live.fault(f.code); }}>Inject</Button>
                  </summary>
                  <p className="px-3 pb-3 text-sm text-mute">{f.explanation}</p>
                </details>
              ))}
            </div>
          </Card>
        ) : (
          <Card title="Diagnose the hidden fault">
            {!can(user, "learn") ? (
              <p className="text-sm text-mute">Your role cannot take challenges.</p>
            ) : !challenge || result ? (
              <div className="space-y-3">
                {result && (
                  <Note tone={result.correct ? "info" : "warn"}>
                    <p className="font-medium">{result.correct ? `Correct! Score ${result.score}${result.xp_gained ? ` · +${result.xp_gained} XP` : ""}` : "Not quite."}</p>
                    <p className="mt-1">The fault was: {result.title}.</p>
                    <p className="mt-1 text-mute">Procedure: {result.explanation}</p>
                  </Note>
                )}
                <Button variant="primary" icon={Shuffle} loading={start.isPending} onClick={() => start.mutate()}>{result ? "Next challenge" : "Start a random challenge"}</Button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm">Observe the stream and identify the fault. Hints reduce the score.</p>
                {hints.map((h) => <Note key={h}><Lightbulb className="mr-1 inline size-4" />{h}</Note>)}
                <Button size="sm" icon={Lightbulb} disabled={hints.length >= 2} loading={hint.isPending} onClick={() => hint.mutate()}>Hint ({2 - hints.length} left)</Button>
                <Select value={guess} onChange={(e) => setGuess(e.target.value)} aria-label="Your diagnosis">
                  <option value="">Choose your diagnosis…</option>
                  {faults.data?.map((f) => <option key={f.code} value={f.code}>{f.title}</option>)}
                </Select>
                <Button variant="primary" className="w-full" disabled={!guess} loading={answer.isPending} onClick={() => answer.mutate()}>Submit diagnosis</Button>
              </div>
            )}
          </Card>
        )}
      </div>
      <div className="mt-4"><Note tone="warn">Real troubleshooting on human-connected hardware must never introduce electrical faults. Use these simulations instead.</Note></div>
    </>
  );
}
