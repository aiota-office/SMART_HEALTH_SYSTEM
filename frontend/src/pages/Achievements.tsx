import { useQuery } from "@tanstack/react-query";
import { Award, Lock, Printer, Trophy } from "lucide-react";
import { Badge, Button, Card, Note, PageHeader, Table } from "../components/ui";
import { api } from "../services/api";
import { useAuth } from "../stores/auth";

interface BadgeRow { badge: string; name: string; how: string; earned_at: string | null }
interface Progress { xp: number; level: number; streak_days: number; activities: { activity: string; ref: string; xp: number; at: string }[] }

export default function Achievements() {
  const user = useAuth((s) => s.user);
  const badges = useQuery({ queryKey: ["achievements"], queryFn: () => api<BadgeRow[]>("/achievements") });
  const progress = useQuery({ queryKey: ["progress"], queryFn: () => api<Progress>("/learning/progress") });
  const board = useQuery({ queryKey: ["leaderboard"], queryFn: () => api<{ enabled: boolean; rows: { username: string; xp: number }[] }>("/achievements/leaderboard") });
  const xp = progress.data?.xp ?? 0;
  const level = progress.data?.level ?? 1;
  const next = 100 * level ** 2;
  const prev = 100 * (level - 1) ** 2;
  const earned = badges.data?.filter((b) => b.earned_at).length ?? 0;
  const certified = !!badges.data && earned === badges.data.length;

  return (
    <>
      <PageHeader title="Gamification and Achievements" subtitle="Points come only from verified learning activities — experiments with observations, quizzes, fault diagnoses and anatomy exploration — never from physiological readings." icon={Award} />
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card title="Level">
          <p className="text-4xl font-semibold">{level}</p>
          <div className="mt-2 h-2 rounded-full bg-white/10"><div className="h-2 rounded-full bg-accent" style={{ width: `${Math.min(100, (100 * (xp - prev)) / (next - prev))}%` }} /></div>
          <p className="mt-1 text-xs text-mute">{xp} XP · {next - xp} XP to level {level + 1}</p>
        </Card>
        <Card title="Streak"><p className="text-4xl font-semibold">{progress.data?.streak_days ?? 0}</p><p className="text-xs text-mute">consecutive days with a learning activity</p></Card>
        <Card title="Course certificate" actions={certified && <Button size="sm" icon={Printer} onClick={() => window.print()}>Print</Button>}>
          {certified ? <p className="text-sm text-emerald">All badges earned — certificate available.</p> : <p className="text-sm text-mute">Earn all {badges.data?.length ?? 5} badges to unlock ({earned} so far).</p>}
        </Card>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {badges.data?.map((b) => (
          <div key={b.badge} className={`glass rounded-2xl border p-4 text-center ${b.earned_at ? "border-accent/50" : "border-line opacity-70"}`}>
            {b.earned_at ? <Trophy className="mx-auto mb-2 size-9 text-warn" /> : <Lock className="mx-auto mb-2 size-9 text-mute" />}
            <p className="font-semibold">{b.name}</p>
            <p className="mt-1 text-xs text-mute">{b.how}</p>
            {b.earned_at && <Badge tone="success" className="mt-2">Earned {new Date(b.earned_at).toLocaleDateString()}</Badge>}
          </div>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Recent activity">
          <Table head={["Activity", "Item", "XP", "When"]}>
            {progress.data?.activities.slice(0, 15).map((a, i) => (
              <tr key={i}><td className="px-3 py-2">{a.activity}</td><td className="px-3 py-2">{a.ref}</td><td className="px-3 py-2">+{a.xp}</td><td className="px-3 py-2 text-xs">{new Date(a.at).toLocaleString()}</td></tr>
            ))}
          </Table>
        </Card>
        <Card title="Class leaderboard">
          {board.data?.enabled ? (
            <ol className="space-y-1">{board.data.rows.map((r, i) => <li key={r.username} className="flex justify-between rounded-lg px-2 py-1.5 text-sm odd:bg-white/5"><span>{i + 1}. {r.username}</span><span>{r.xp} XP</span></li>)}</ol>
          ) : <Note>The leaderboard is off. An administrator can enable it; it only ever shows your own batch.</Note>}
        </Card>
      </div>
      {certified && (
        <div className="hidden print:block">
          <h1 className="mt-10 text-center text-3xl font-bold">AIOTA Smart Health Lab</h1>
          <p className="mt-6 text-center text-xl">Certificate of course completion awarded to {user?.full_name}</p>
          <p className="mt-4 text-center">for completing all learning badges ({xp} XP, level {level}). Educational training certificate — not a professional qualification.</p>
        </div>
      )}
    </>
  );
}
