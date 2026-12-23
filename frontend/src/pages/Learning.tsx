import { useQuery } from "@tanstack/react-query";
import { BookOpen, CheckCircle2, Circle, GraduationCap, MessageSquare } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge, Card, Empty, PageHeader } from "../components/ui";
import { api } from "../services/api";
import { useAuth } from "../stores/auth";
import type { ExperimentSummary, SessionRow } from "../types";

interface Assignment { id: number; experiment_code: string; title: string; batch: string; instructions: string; due_date: string; completed: boolean }
interface Progress { xp: number; level: number; streak_days: number; activities: { activity: string; ref: string; xp: number; at: string }[] }

export default function Learning() {
  const user = useAuth((s) => s.user);
  const assignments = useQuery({ queryKey: ["assignments"], queryFn: () => api<Assignment[]>("/learning/assignments") });
  const progress = useQuery({ queryKey: ["progress"], queryFn: () => api<Progress>("/learning/progress") });
  const experiments = useQuery({ queryKey: ["experiments"], queryFn: () => api<ExperimentSummary[]>("/experiments") });
  const sessions = useQuery({ queryKey: ["sessions", ""], queryFn: () => api<SessionRow[]>("/sessions?limit=100") });
  const done = new Set(progress.data?.activities.filter((a) => a.activity === "experiment").map((a) => a.ref));
  const feedback = sessions.data?.filter((s) => s.faculty_remarks) ?? [];
  const total = experiments.data?.length ?? 14;

  return (
    <>
      <PageHeader title="Student Learning Portal" subtitle={`Welcome, ${user?.full_name}. Complete an experiment by recording it and saving your observations.`} icon={GraduationCap} />
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Card><p className="text-xs text-mute">Level</p><p className="text-3xl font-semibold">{progress.data?.level ?? "–"}</p></Card>
        <Card><p className="text-xs text-mute">Experience</p><p className="text-3xl font-semibold">{progress.data?.xp ?? 0} XP</p></Card>
        <Card><p className="text-xs text-mute">Learning streak</p><p className="text-3xl font-semibold">{progress.data?.streak_days ?? 0} days</p></Card>
        <Card>
          <p className="text-xs text-mute">Experiments completed</p>
          <p className="text-3xl font-semibold">{done.size} / {total}</p>
          <div className="mt-2 h-2 rounded-full bg-white/10"><div className="h-2 rounded-full bg-emerald" style={{ width: `${(100 * done.size) / total}%` }} /></div>
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Assigned experiments" icon={BookOpen}>
          {assignments.data?.length ? (
            <ul className="divide-y divide-line">
              {assignments.data.map((a) => (
                <li key={a.id} className="flex items-start gap-3 py-2.5">
                  {a.completed ? <CheckCircle2 className="mt-0.5 size-5 text-emerald" /> : <Circle className="mt-0.5 size-5 text-mute" />}
                  <div className="flex-1">
                    <Link to={`/experiments/${a.experiment_code}`} className="font-medium hover:text-accent">{a.title}</Link>
                    <p className="text-xs text-mute">{a.batch}{a.due_date && ` · due ${a.due_date}`}</p>
                    {a.instructions && <p className="mt-1 text-sm">{a.instructions}</p>}
                  </div>
                </li>
              ))}
            </ul>
          ) : <Empty title="No assignments">{user?.batch_id ? "Your faculty has not assigned experiments to your batch yet." : "You are not in a batch. Ask an administrator to add you to one."}</Empty>}
        </Card>
        <Card title="Faculty feedback" icon={MessageSquare}>
          {feedback.length ? (
            <ul className="space-y-2">{feedback.map((s) => (
              <li key={s.id} className="rounded-xl border border-line p-3 text-sm">
                <Link to={`/recordings?session=${s.id}`} className="font-medium hover:text-accent">#{s.id} {s.name}</Link>
                {s.grade !== null && <Badge tone="accent" className="ml-2">Grade {s.grade}</Badge>}
                <p className="mt-1 text-mute">{s.faculty_remarks}</p>
              </li>
            ))}</ul>
          ) : <p className="text-sm text-mute">No feedback yet.</p>}
        </Card>
        <Card title="Learning modules" className="xl:col-span-2">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {experiments.data?.map((e) => (
              <Link key={e.code} to={`/experiments/${e.code}`} className="flex items-center justify-between rounded-xl border border-line px-3 py-2.5 text-sm hover:border-accent/60">
                <span>{e.title}</span>
                {done.has(e.code) ? <Badge tone="success">done</Badge> : <Badge>{e.availability === "available" ? "hardware + sim" : "sim"}</Badge>}
              </Link>
            ))}
          </div>
          <p className="mt-3 text-sm text-mute">Also explore the <Link to="/anatomy" className="text-accent underline">3D anatomy</Link>, the <Link to="/simulation" className="text-accent underline">simulation lab</Link> and the <Link to="/quizzes" className="text-accent underline">quizzes</Link>.</p>
        </Card>
      </div>
    </>
  );
}
