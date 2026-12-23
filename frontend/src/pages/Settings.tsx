import { useMutation } from "@tanstack/react-query";
import { Settings as SettingsIcon } from "lucide-react";
import { useState } from "react";
import { LANGUAGES } from "../app/i18n";
import { Button, Card, Input, Label, Note, PageHeader, Select, Toggle } from "../components/ui";
import { post, put } from "../services/api";
import { useAuth } from "../stores/auth";
import { usePrefs, type Quality } from "../stores/prefs";
import { toast } from "../stores/toast";

export default function Settings() {
  const prefs = usePrefs();
  const { user, setUser, clear } = useAuth();
  const [pw, setPw] = useState({ current: "", new: "", confirm: "" });
  const change = useMutation({
    mutationFn: () => post("/auth/password", { current: pw.current, new: pw.new }),
    onSuccess: () => { toast("Password changed. Please sign in again.", "success"); clear(); },
  });
  const consent = useMutation({
    mutationFn: (v: boolean) => put<{ ai_consent: boolean }>("/auth/consent", { ai_consent: v }),
    onSuccess: (r) => user && setUser({ ...user, ai_consent: r.ai_consent }),
  });

  return (
    <>
      <PageHeader title="System Settings" icon={SettingsIcon} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Display">
          <Label>Theme<Select value={prefs.theme} onChange={(e) => prefs.update({ theme: e.target.value as "dark" | "light" })}><option value="dark">Dark</option><option value="light">Light</option></Select></Label>
          <Label className="mt-3">Language<Select value={prefs.language} onChange={(e) => prefs.update({ language: e.target.value })}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</Select></Label>
          <div className="mt-3 space-y-1">
            <Toggle checked={prefs.reducedMotion} onChange={(v) => prefs.update({ reducedMotion: v })} label="Reduce motion" />
            <Toggle checked={prefs.kiosk} onChange={(v) => prefs.update({ kiosk: v })} label="Kiosk layout (compact sidebar for 1280 × 800)" />
            <Toggle checked={prefs.performance} onChange={(v) => prefs.update({ performance: v })} label="Low-power mode (no blur, 15 fps charts)" />
          </div>
          <Label className="mt-3" hint="Low is recommended on the Raspberry Pi.">3D anatomy quality<Select value={prefs.quality} onChange={(e) => prefs.update({ quality: e.target.value as Quality })}><option value="low">Low (performance)</option><option value="medium">Medium</option><option value="high">High (desktop)</option></Select></Label>
        </Card>
        <Card title="Privacy">
          <Toggle checked={!!user?.ai_consent} onChange={(v) => consent.mutate(v)} label="Allow my questions to be sent to an external AI provider" />
          <p className="text-xs text-mute">Off by default. Even when on, recording data is only sent if you choose so for an individual question.</p>
        </Card>
        <Card title="Change password">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); change.mutate(); }}>
            <Label>Current password<Input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Label>
            <Label hint="At least 10 characters">New password<Input type="password" autoComplete="new-password" value={pw.new} onChange={(e) => setPw({ ...pw, new: e.target.value })} /></Label>
            <Label error={pw.confirm && pw.confirm !== pw.new ? "Passwords do not match" : undefined}>Confirm<Input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Label>
            <Button type="submit" variant="primary" loading={change.isPending} disabled={pw.new.length < 10 || pw.new !== pw.confirm || !pw.current}>Change password</Button>
          </form>
        </Card>
        <Card title="Kiosk">
          <p className="text-sm">The Raspberry Pi starts Chromium full-screen automatically. To leave kiosk mode, an administrator connects a keyboard and presses Alt+F4, or signs in over SSH and runs <code className="font-mono">sudo systemctl stop aiota-kiosk</code>.</p>
          <div className="mt-3"><Note>Settings on this page are stored in this browser only, except the privacy choice and password.</Note></div>
        </Card>
      </div>
    </>
  );
}
