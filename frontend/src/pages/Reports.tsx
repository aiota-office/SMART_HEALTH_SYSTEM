import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, FileText } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, Empty, Loading, Note, PageHeader, Table } from "../components/ui";
import { api, download } from "../services/api";
import { can, useAuth } from "../stores/auth";
import type { SessionRow } from "../types";

const FORMATS = [
  { fmt: "pdf", label: "PDF" },
  { fmt: "csv", label: "CSV" },
  { fmt: "xlsx", label: "Excel" },
  { fmt: "json", label: "JSON" },
];

export default function Reports() {
  const user = useAuth((s) => s.user);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState("");
  const sessions = useQuery({ queryKey: ["sessions", "reports", all], queryFn: () => api<SessionRow[]>(`/sessions?limit=200&all_users=${all}`) });
  const get = async (id: number, fmt: string) => {
    setBusy(`${id}.${fmt}`);
    try {
      await download(`/reports/${id}.${fmt}`, `aiota-session-${id}.${fmt}`);
    } finally {
      setBusy("");
    }
  };
  return (
    <>
      <PageHeader title="Experiment Reports" subtitle="AIOTA-branded educational reports with waveforms, measurements, observations, faculty remarks and the acquisition mode." icon={FileText}
        actions={can(user, "students.review") && <Button variant={all ? "primary" : "secondary"} onClick={() => setAll(!all)}>{all ? "Showing all students" : "Show all students"}</Button>} />
      <div className="mb-4"><Note tone="sim">Reports from simulated sessions are marked “SIMULATED DATA” on every page and in every exported row.</Note></div>
      <Card>
        {sessions.isLoading ? <Loading /> : sessions.data?.length ? (
          <Table head={["Session", "Owner", "Experiment", "Mode", "Duration", "Download"]}>
            {sessions.data.map((s) => (
              <tr key={s.id}>
                <td className="px-3 py-2">#{s.id} {s.name}<p className="text-xs text-mute">{new Date(s.started_at).toLocaleString()}</p></td>
                <td className="px-3 py-2">{s.owner}</td>
                <td className="px-3 py-2">{s.experiment_code || "—"}</td>
                <td className="px-3 py-2"><Badge tone={s.mode === "simulation" ? "sim" : "success"}>{s.mode}</Badge></td>
                <td className="px-3 py-2">{s.duration_s.toFixed(0)} s</td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1">
                    {FORMATS.map((f) => (
                      <Button key={f.fmt} size="sm" icon={f.fmt === "xlsx" ? FileSpreadsheet : undefined} loading={busy === `${s.id}.${f.fmt}`} onClick={() => get(s.id, f.fmt)}>{f.label}</Button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty icon={FileText} title="No sessions to report">Record a session from an experiment page first.</Empty>}
      </Card>
    </>
  );
}
