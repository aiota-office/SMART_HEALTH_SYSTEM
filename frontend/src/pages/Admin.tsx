import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Badge, Button, Card, Input, Label, Modal, Note, PageHeader, Select, Table, Tabs, Toggle } from "../components/ui";
import { api, patch, post, put } from "../services/api";
import { can, useAuth } from "../stores/auth";
import { toast } from "../stores/toast";
import type { Role, User } from "../types";

const ROLES: Role[] = ["system_admin", "institution_admin", "faculty", "technician", "student", "viewer"];
const userSchema = z.object({
  username: z.string().regex(/^[a-zA-Z0-9_.-]{3,40}$/, "3-40 letters, digits, dot, dash or underscore"),
  full_name: z.string().min(1, "Required"),
  password: z.string().min(10, "At least 10 characters"),
  role: z.enum(ROLES),
  batch_id: z.string(),
  roll_number: z.string().max(60),
});
type UserForm = z.infer<typeof userSchema>;
interface Structure { institutions: { id: number; name: string }[]; courses: { id: number; name: string; institution_id: number }[]; batches: { id: number; name: string; course_id: number }[] }

function NewUser({ structure, onDone }: { structure?: Structure; onDone: () => void }) {
  const qc = useQueryClient();
  const me = useAuth((s) => s.user);
  const { register, handleSubmit, formState } = useForm<UserForm>({ resolver: zodResolver(userSchema), defaultValues: { role: "student", batch_id: "", roll_number: "" } });
  const save = useMutation({
    mutationFn: (f: UserForm) => post("/users", { ...f, batch_id: f.batch_id ? Number(f.batch_id) : null }),
    onSuccess: () => { toast("User created", "success"); void qc.invalidateQueries({ queryKey: ["users"] }); onDone(); },
  });
  return (
    <form className="space-y-3" onSubmit={handleSubmit((f) => save.mutate(f))}>
      <Label error={formState.errors.username?.message}>Username<Input {...register("username")} /></Label>
      <Label error={formState.errors.full_name?.message}>Full name<Input {...register("full_name")} /></Label>
      <Label error={formState.errors.password?.message} hint="Give it to the user privately; they can change it in Settings.">Initial password<Input type="password" autoComplete="new-password" {...register("password")} /></Label>
      <Label>Role<Select {...register("role")}>{ROLES.filter((r) => r !== "system_admin" || me?.role === "system_admin").map((r) => <option key={r} value={r}>{r.replace("_", " ")}</option>)}</Select></Label>
      <Label>Batch<Select {...register("batch_id")}><option value="">None</option>{structure?.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Label>
      <Label>Roll number<Input {...register("roll_number")} /></Label>
      <Button type="submit" variant="primary" loading={save.isPending}>Create user</Button>
    </form>
  );
}

export default function Admin() {
  const me = useAuth((s) => s.user);
  const qc = useQueryClient();
  const [tab, setTab] = useState<"users" | "courses" | "audit" | "system">(can(me, "users.manage") ? "users" : "audit");
  const [creating, setCreating] = useState(false);
  const [names, setNames] = useState({ institution: "", course: "", batch: "", course_id: 0, institution_id: 0 });
  const users = useQuery({ queryKey: ["users"], enabled: can(me, "students.review"), queryFn: () => api<User[]>("/users?limit=200") });
  const structure = useQuery({ queryKey: ["structure"], queryFn: () => api<Structure>("/learning/structure") });
  const audit = useQuery({ queryKey: ["audit"], enabled: tab === "audit", queryFn: () => api<{ at: string; user: string | null; action: string; detail: string }[]>("/system/audit?limit=200") });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api<Record<string, { enabled?: boolean }>>("/settings") });
  const assistant = useQuery({ queryKey: ["assistant-status"], queryFn: () => api<{ external_available: boolean; model: string | null }>("/assistant/status") });
  const refreshStructure = () => qc.invalidateQueries({ queryKey: ["structure"] });
  const update = useMutation({ mutationFn: ({ id, body }: { id: number; body: object }) => patch(`/users/${id}`, body), onSuccess: () => void qc.invalidateQueries({ queryKey: ["users"] }) });
  const add = useMutation({ mutationFn: ({ path, body }: { path: string; body: object }) => post(path, body), onSuccess: () => { toast("Saved", "success"); void refreshStructure(); } });
  const leaderboard = useMutation({ mutationFn: (enabled: boolean) => put("/settings/leaderboard", { enabled }), onSuccess: () => void qc.invalidateQueries({ queryKey: ["settings"] }) });

  return (
    <>
      <PageHeader title="Administration" subtitle="Users and roles are enforced by the server; hiding a button here is never the only protection." icon={ShieldCheck} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} items={[...(can(me, "users.manage") ? [{ value: "users" as const, label: "Users" }, { value: "courses" as const, label: "Institutions and courses" }] : []), { value: "audit", label: "Audit log" }, { value: "system", label: "System" }]} /></div>
      {tab === "users" && (
        <Card title={`Users (${users.data?.length ?? 0})`} actions={<Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>Add user</Button>}>
          <Table head={["User", "Role", "Batch", "Status", ""]}>
            {users.data?.map((u) => (
              <tr key={u.id}>
                <td className="px-3 py-2">{u.full_name}<p className="font-mono text-xs text-mute">{u.username}</p></td>
                <td className="px-3 py-2">
                  <Select className="min-h-9 max-w-44" value={u.role} disabled={u.id === me?.id || (u.role === "system_admin" && me?.role !== "system_admin")} onChange={(e) => update.mutate({ id: u.id, body: { role: e.target.value } })} aria-label={`Role of ${u.username}`}>
                    {ROLES.map((r) => <option key={r} value={r} disabled={r === "system_admin" && me?.role !== "system_admin"}>{r.replace("_", " ")}</option>)}
                  </Select>
                </td>
                <td className="px-3 py-2">
                  <Select className="min-h-9 max-w-40" value={u.batch_id ?? ""} onChange={(e) => update.mutate({ id: u.id, body: { batch_id: e.target.value ? Number(e.target.value) : null } })} aria-label={`Batch of ${u.username}`}>
                    <option value="">None</option>{structure.data?.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </Select>
                </td>
                <td className="px-3 py-2">{u.active ? <Badge tone="success">active</Badge> : <Badge tone="danger">disabled</Badge>}</td>
                <td className="px-3 py-2">{u.id !== me?.id && <Button size="sm" onClick={() => update.mutate({ id: u.id, body: { active: !u.active } })}>{u.active ? "Disable" : "Enable"}</Button>}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {tab === "courses" && (
        <div className="grid gap-4 lg:grid-cols-3">
          {me?.role === "system_admin" && (
            <Card title="Institutions">
              <ul className="mb-3 space-y-1 text-sm">{structure.data?.institutions.map((i) => <li key={i.id}>{i.name}</li>)}</ul>
              <div className="flex gap-2"><Input placeholder="New institution" value={names.institution} onChange={(e) => setNames({ ...names, institution: e.target.value })} /><Button disabled={!names.institution} onClick={() => add.mutate({ path: "/learning/institutions", body: { name: names.institution } })}>Add</Button></div>
            </Card>
          )}
          <Card title="Courses">
            <ul className="mb-3 space-y-1 text-sm">{structure.data?.courses.map((c) => <li key={c.id}>{c.name}</li>)}</ul>
            {me?.role === "system_admin" && <Select className="mb-2" value={names.institution_id} onChange={(e) => setNames({ ...names, institution_id: Number(e.target.value) })} aria-label="Institution"><option value={0}>My institution</option>{structure.data?.institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select>}
            <div className="flex gap-2"><Input placeholder="New course" value={names.course} onChange={(e) => setNames({ ...names, course: e.target.value })} /><Button disabled={!names.course} onClick={() => add.mutate({ path: "/learning/courses", body: { name: names.course, parent_id: names.institution_id || null } })}>Add</Button></div>
          </Card>
          <Card title="Batches">
            <ul className="mb-3 space-y-1 text-sm">{structure.data?.batches.map((b) => <li key={b.id}>{b.name} <span className="text-mute">({structure.data?.courses.find((c) => c.id === b.course_id)?.name})</span></li>)}</ul>
            <Select className="mb-2" value={names.course_id} onChange={(e) => setNames({ ...names, course_id: Number(e.target.value) })} aria-label="Course"><option value={0}>Choose course…</option>{structure.data?.courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
            <div className="flex gap-2"><Input placeholder="New batch" value={names.batch} onChange={(e) => setNames({ ...names, batch: e.target.value })} /><Button disabled={!names.batch || !names.course_id} onClick={() => add.mutate({ path: "/learning/batches", body: { name: names.batch, parent_id: names.course_id } })}>Add</Button></div>
          </Card>
        </div>
      )}
      {tab === "audit" && (
        <Card title="Audit log (latest 200)">
          <Table head={["Time", "User", "Action", "Detail"]}>
            {audit.data?.map((a, i) => <tr key={i}><td className="px-3 py-1.5 text-xs">{new Date(a.at).toLocaleString()}</td><td className="px-3 py-1.5">{a.user ?? "—"}</td><td className="px-3 py-1.5 font-mono text-xs">{a.action}</td><td className="px-3 py-1.5 text-xs text-mute">{a.detail}</td></tr>)}
          </Table>
        </Card>
      )}
      {tab === "system" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Application settings">
            <Toggle checked={!!settings.data?.leaderboard?.enabled} disabled={!can(me, "users.manage")} onChange={(v) => leaderboard.mutate(v)} label="Class leaderboard (shows only the viewer's own batch)" />
          </Card>
          <Card title="AI services">
            <p className="text-sm">External provider: {assistant.data?.external_available ? <Badge tone="success">configured ({assistant.data.model})</Badge> : <Badge>not configured</Badge>}</p>
            <p className="mt-2 text-xs text-mute">API keys are server-side only. Set AIOTA_AI_API_KEY, AIOTA_AI_MODEL, AIOTA_AI_BASE_URL and AIOTA_AI_DAILY_REQUESTS_PER_USER in the .env file and restart.</p>
          </Card>
          <Card title="Backup and recovery">
            <p className="text-sm">Run <code className="font-mono">scripts/backup/backup.sh</code> on the Raspberry Pi (online SQLite backup plus secrets) and <code className="font-mono">restore.sh</code> to recover. A systemd timer for nightly backups is in infrastructure/systemd.</p>
          </Card>
          <Card title="Data retention">
            <p className="text-sm">Recording length and total waveform storage are limited by AIOTA_MAX_RECORDING_SECONDS and AIOTA_MAX_STORAGE_MB. Authorised users delete sessions from Recording and Playback; deletions are audit-logged.</p>
          </Card>
          <Note tone="warn">Resource monitoring is on the Dashboard (System health).</Note>
        </div>
      )}
      <Modal open={creating} onClose={() => setCreating(false)} title="Add user"><NewUser structure={structure.data} onDone={() => setCreating(false)} /></Modal>
    </>
  );
}
