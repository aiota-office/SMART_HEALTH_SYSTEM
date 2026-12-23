import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Gauge, History } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, Input, Label, Note, PageHeader, Select, Table, Textarea, Toggle } from "../components/ui";
import { api, post } from "../services/api";
import { can, useAuth } from "../stores/auth";
import { toast } from "../stores/toast";
import type { Calibration as Profile, Device, SensorItem } from "../types";
import { saveBlob } from "../utils/measure";

const BLANK = { offset: 0, gain: 1, baseline: 0, adc_reference_v: 5, adc_bits: 10, conversion_factor: 1, unit: "V", validated: false, reference: "", notes: "", device_uid: "" };

export default function Calibration() {
  const user = useAuth((s) => s.user);
  const manage = can(user, "calibration.manage");
  const qc = useQueryClient();
  const sensors = useQuery({ queryKey: ["sensors"], queryFn: () => api<SensorItem[]>("/sensors") });
  const devices = useQuery({ queryKey: ["devices"], queryFn: () => api<Device[]>("/devices") });
  const [sensor, setSensor] = useState("ecg-001");
  const [form, setForm] = useState(BLANK);
  const [adc, setAdc] = useState(512);
  const history = useQuery({ queryKey: ["calibration", sensor], queryFn: () => api<Profile[]>(`/calibration?sensor_uid=${sensor}`) });
  const active = history.data?.find((p) => p.active);
  const conversion = useQuery({
    queryKey: ["convert", active?.id, adc],
    enabled: !!active,
    queryFn: () => api<{ raw: number; volts: number; value: number; unit: string }>(`/calibration/${active!.id}/convert?adc=${adc}`),
    retry: false,
  });
  const save = useMutation({
    mutationFn: () => post<Profile>("/calibration", { ...form, sensor_uid: sensor }),
    onSuccess: () => { toast("Calibration profile saved and activated", "success"); void qc.invalidateQueries({ queryKey: ["calibration", sensor] }); },
  });
  const restore = useMutation({
    mutationFn: (id: number) => post<Profile>(`/calibration/${id}/activate`),
    onSuccess: () => { toast("Previous profile restored", "success"); void qc.invalidateQueries({ queryKey: ["calibration", sensor] }); },
  });
  const set = (k: keyof typeof BLANK, v: string | number | boolean) => setForm({ ...form, [k]: v });
  const num = (k: keyof typeof BLANK) => ({ type: "number", step: "any", value: form[k] as number, onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, Number(e.target.value)) });

  return (
    <>
      <PageHeader title="Calibration Center" subtitle="One profile history per physical sensor. Without a validated profile, values stay in volts or ADC counts — never a guessed physiological unit." icon={Gauge}
        actions={<Button size="sm" icon={Download} disabled={!history.data?.length} onClick={() => saveBlob(new Blob([JSON.stringify(history.data, null, 2)], { type: "application/json" }), `calibration-${sensor}.json`)}>Export</Button>} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="New profile">
          <div className="grid gap-3 sm:grid-cols-2">
            <Label>Sensor<Select value={sensor} onChange={(e) => setSensor(e.target.value)}>{sensors.data?.filter((s) => !["MCU", "DISPLAY", "GATEWAY"].includes(s.type)).map((s) => <option key={s.sensor_uid} value={s.sensor_uid}>{s.name}</option>)}</Select></Label>
            <Label>Device<Select value={form.device_uid} onChange={(e) => set("device_uid", e.target.value)}><option value="">Any device</option>{devices.data?.map((d) => <option key={d.id} value={d.device_uid}>{d.name}</option>)}</Select></Label>
            <Label>ADC reference voltage (V)<Input {...num("adc_reference_v")} /></Label>
            <Label hint="The Mega's internal ADC is 10-bit">ADC resolution (bits)<Input {...num("adc_bits")} /></Label>
            <Label>Offset (V, subtracted)<Input {...num("offset")} /></Label>
            <Label>Gain<Input {...num("gain")} /></Label>
            <Label>Conversion factor<Input {...num("conversion_factor")} /></Label>
            <Label>Baseline (subtracted after conversion)<Input {...num("baseline")} /></Label>
            <Label>Physical unit<Input value={form.unit} onChange={(e) => set("unit", e.target.value)} /></Label>
            <Label hint="Required to mark as validated">Calibration reference<Input value={form.reference} onChange={(e) => set("reference", e.target.value)} placeholder="e.g. Fluke ProSim 3, serial …" /></Label>
          </div>
          <Label className="mt-3">Notes<Textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} /></Label>
          <Toggle checked={form.validated} onChange={(v) => set("validated", v)} label="Validated against a reference (enables physical units)" />
          <p className="mb-3 font-mono text-xs text-mute">value = ((ADC × Vref / (2^bits − 1)) − offset) × gain × factor − baseline</p>
          <Button variant="primary" disabled={!manage} loading={save.isPending} onClick={() => save.mutate()}>{manage ? "Save and activate" : "Requires technician or faculty role"}</Button>
        </Card>
        <div className="space-y-4">
          <Card title="Raw and calibrated value">
            {active ? (
              <>
                <label className="block text-xs text-mute">Raw ADC reading<Input type="number" value={adc} onChange={(e) => setAdc(Number(e.target.value))} /></label>
                {conversion.data ? (
                  <p className="mt-3 font-mono text-sm">ADC {conversion.data.raw} → {conversion.data.volts.toFixed(4)} V → <span className="text-lg text-accent">{conversion.data.value.toFixed(4)} {conversion.data.unit}</span></p>
                ) : <p className="mt-3 text-sm text-danger">{(conversion.error as Error | null)?.message}</p>}
                {!active.validated && <div className="mt-2"><Note tone="warn">The active profile is not validated, so only volts are shown.</Note></div>}
              </>
            ) : <p className="text-sm text-mute">No profile for this sensor yet. Readings are shown as raw ADC counts.</p>}
          </Card>
          <Card title="History" icon={History}>
            <Table head={["#", "Created", "Gain / offset", "Unit", "State", ""]}>
              {history.data?.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2">{p.id}</td>
                  <td className="px-3 py-2 text-xs">{new Date(p.created_at).toLocaleString()}<p className="text-mute">{p.reference}</p></td>
                  <td className="px-3 py-2 font-mono text-xs">{p.gain} / {p.offset}</td>
                  <td className="px-3 py-2">{p.validated ? p.unit : "V (not validated)"}</td>
                  <td className="px-3 py-2">{p.active ? <Badge tone="success">active</Badge> : <Badge>inactive</Badge>}</td>
                  <td className="px-3 py-2">{!p.active && manage && <Button size="sm" onClick={() => restore.mutate(p.id)}>Restore</Button>}</td>
                </tr>
              ))}
            </Table>
          </Card>
        </div>
      </div>
      <div className="mt-4"><Note>Use the manufacturer's documented conversion method. For example the Grove GSR resistance formula depends on your own no-finger calibration reading.</Note></div>
    </>
  );
}
