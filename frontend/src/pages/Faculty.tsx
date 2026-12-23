import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Download, Send, Users } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Card, Empty, Input, Label, Modal, PageHeader, Select, Table, Textarea } from "../components/ui";
import { api, post } from "../services/api";
import { toast } from "../stores/toast";
import type { Device, ExperimentSummary, SessionRow, User } from "../types";
import { saveBlob, toCsv } from "../utils/measure";

interface Structure { courses: { id: number; name: string }[]; batches: { id: number; name: string; course_id: number }[] }

export default function Faculty() {
  const qc = useQueryClient();
  const sessions = useQuery({ queryKey: ["sessions", "all"], queryFn: () => api<SessionRow[]>("/sessions?all_users=true&limit=200") });
  const structure = useQuery({ queryKey: ["structure"], queryFn: () => api<Structure>("/learning/structure") });
  const experiments = useQuery({ queryKey: ["experiments"], queryFn: () => api<ExperimentSummary[]>("/experiments") });
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<User[]>("/users?limit=200") });
  const devices = useQuery({ queryKey: ["devices"], queryFn: () => api<Device[]>("/devices") });
  const [review, setReview] = useState<SessionRow | null>(null);
  const [remarks, setRemarks] = useState("");
  const [grade, setGrade] = useState("");
  const [assign, setAssign] = useState({ experiment_code: "ecg", batch_id: 0, instructions: "", due_date: "" });
  const save = useMutation({
    mutationFn: () => post(`/sessions/${review!.id}/review`, { remarks, grade: grade === "" ? null : Number(grade) }),
    onSuccess: () => { toast("Review saved", "success"); setReview(null); void qc.invalidateQueries({ queryKey: ["sessions"] }); },
  });
  const create = useMutation({
    mutationFn: () => post("/learning/assignments", assign),
    onSuccess: () => { toast("Experiment assigned", "success"); void qc.invalidateQueries({ queryKey: ["assignments"] }); },
  });
  const students = users.data?.filter((u) => u.role === "student") ?? [];

  const batchReport = () => {
    const rows: (string | number)[][] = [["Student", "Username", "Batch", "Session", "Experiment", "Mode", "Duration (s)", "Observations", "Grade", "Remarks"]];
    for (const s of sessions.data ?? []) {
      const u = students.find((x) => x.id === s.user_id);
      if (!u) continue;
      const batch = structure.data?.batches.find((b) => b.id === u.batch_id)?.name ?? "";
      rows.push([u.full_name, u.username, batch, s.id, s.experiment_code, s.mode, s.duration_s, s.observations ? "yes" : "no", s.grade ?? "", s.faculty_remarks]);
    }
    saveBlob(new Blob([toCsv(rows)], { type: "text/csv" }), "batch-report.csv");
  };

  return (
    <>
      <PageHeader title="Faculty Dashboard" subtitle="Review recorded experiments, grade observations, assign experiments to batches and check device availability." icon={Users}
        actions={<Button icon={Download} onClick={batchReport} disabled={!sessions.data}>Batch report (CSV)</Button>} />
      <div className="mb-4 grid gap-4 xl:grid-cols-[1fr_360px]">
        <Card title="Assign an experiment" icon={ClipboardList}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Label>Experiment<Select value={assign.experiment_code} onChange={(e) => setAssign({ ...assign, experiment_code: e.target.value })}>{experiments.data?.map((e) => <option key={e.code} value={e.code}>{e.title}</option>)}</Select></Label>
            <Label>Batch<Select value={assign.batch_id} onChange={(e) => setAssign({ ...assign, batch_id: Number(e.target.value) })}><option value={0}>Choose…</option>{structure.data?.batches.map((b) => <option key={b.id} value={b.id}>{structure.data?.courses.find((c) => c.id === b.course_id)?.name} — {b.name}</option>)}</Select></Label>
            <Label>Due date<Input type="date" value={assign.due_date} onChange={(e) => setAssign({ ...assign, due_date: e.target.value })} /></Label>
            <Label>Instructions<Input value={assign.instructions} onChange={(e) => setAssign({ ...assign, instructions: e.target.value })} /></Label>
          </div>
          <Button className="mt-3" variant="primary" icon={Send} disabled={!assign.batch_id} loading={create.isPending} onClick={() => create.mutate()}>Assign</Button>
          {!structure.data?.batches.length && <p className="mt-2 text-xs text-mute">No batches exist yet — an administrator creates courses and batches.</p>}
        </Card>
        <Card title="Lab device availability">
          <p className="text-3xl font-semibold">{devices.data?.filter((d) => d.online).length ?? 0} <span className="text-base font-normal text-mute">online / {devices.data?.length ?? 0} registered</span></p>
          <Link to="/twin" className="text-sm text-accent underline">Open digital twin</Link>
        </Card>
      </div>
      <Card title="Student recordings">
        {sessions.data?.length ? (
          <Table head={["Session", "Student", "Experiment", "Mode", "Observations", "Grade", ""]}>
            {sessions.data.map((s) => (
              <tr key={s.id}>
                <td className="px-3 py-2"><Link to={`/recordings?session=${s.id}`} className="hover:text-accent">#{s.id} {s.name}</Link><p className="text-xs text-mute">{new Date(s.started_at).toLocaleString()}</p></td>
                <td className="px-3 py-2">{s.owner}</td>
                <td className="px-3 py-2">{s.experiment_code || "—"}</td>
                <td className="px-3 py-2"><Badge tone={s.mode === "simulation" ? "sim" : "success"}>{s.mode}</Badge></td>
                <td className="px-3 py-2">{s.observations ? <Badge tone="success">submitted</Badge> : <Badge>none</Badge>}</td>
                <td className="px-3 py-2">{s.grade ?? "—"}</td>
                <td className="px-3 py-2"><Button size="sm" onClick={() => { setReview(s); setRemarks(s.faculty_remarks); setGrade(s.grade?.toString() ?? ""); }}>Review</Button></td>
              </tr>
            ))}
          </Table>
        ) : <Empty title="No recordings in your institution yet" />}
      </Card>
      <Modal open={!!review} onClose={() => setReview(null)} title={`Review session #${review?.id}`}>
        {review && (
          <div className="space-y-3">
            <pre className="max-h-60 overflow-auto rounded-xl bg-white/5 p-3 text-sm whitespace-pre-wrap">{review.observations || "No observations submitted."}</pre>
            <Label>Remarks<Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Label>
            <Label>Grade (0–100)<Input type="number" min={0} max={100} value={grade} onChange={(e) => setGrade(e.target.value)} /></Label>
            <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save review</Button>
          </div>
        )}
      </Modal>
    </>
  );
}
