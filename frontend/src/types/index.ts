export type Role = "system_admin" | "institution_admin" | "faculty" | "technician" | "student" | "viewer";

export interface User {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  permissions: string[];
  batch_id: number | null;
  institution_id: number | null;
  active: boolean;
  ai_consent: boolean;
}

export interface ExperimentSummary {
  code: string;
  title: string;
  channel: string;
  availability: "available" | "pending";
  objective: string;
  organs: string[];
}

export interface Connection {
  from: string;
  to: string;
  note: string;
}

export interface Experiment extends ExperimentSummary {
  theory: string;
  principle: string;
  components: string[];
  sensor: string;
  controller: string;
  connections: Connection[];
  setup: string[];
  procedure: string[];
  calibration: string;
  analysis: string;
  expected: string;
  observations: string[];
  outcomes: string[];
  viva: { q: string; a: string }[];
  troubleshooting: string[];
  safety: string[];
  firmware_file: { name: string; code: string } | null;
  sample_rate: number;
  unit: string;
}

export interface Device {
  id: number;
  device_uid: string;
  name: string;
  group_name: string;
  controller: string;
  connection: string;
  capabilities: string[];
  firmware_version: string;
  hardware_revision: string;
  ip_address: string;
  rssi: number | null;
  battery: number | null;
  uptime_s: number | null;
  packets_received: number;
  packets_lost: number;
  config: Record<string, unknown>;
  online: boolean;
  last_heartbeat: string | null;
  mqtt_topic: string;
}

export interface SensorItem {
  id: number;
  sensor_uid: string;
  name: string;
  sku: string;
  type: string;
  quantity: number;
  device_id: number | null;
  status: "connected" | "not_connected";
}

export interface SessionRow {
  id: number;
  name: string;
  experiment_code: string;
  mode: "simulation" | "hardware";
  user_id: number;
  owner: string;
  started_at: string;
  ended_at: string | null;
  duration_s: number;
  channels: Record<string, { fs: number; unit: string; samples: number }>;
  summary: { scalars?: Record<string, { unit: string; mean: number; min: number; max: number }> };
  notes: string;
  observations: string;
  faculty_remarks: string;
  grade: number | null;
  device_uid: string;
}

export interface ComplianceItem {
  requirement: string;
  status: "meets" | "partial" | "does_not_meet" | "pending" | "clarification" | "upgrade";
  provided: string;
  action: string;
}

export interface Calibration {
  id: number;
  sensor_uid: string;
  device_uid: string;
  offset: number;
  gain: number;
  baseline: number;
  adc_reference_v: number;
  adc_bits: number;
  conversion_factor: number;
  unit: string;
  validated: boolean;
  reference: string;
  notes: string;
  active: boolean;
  created_at: string;
}

export interface Analysis {
  filtered: number[];
  raw?: number[];
  sample_rate?: number;
  unit?: string;
  stats: Record<string, number | null>;
  quality: { status: string; issues: string[] };
  noise_sigma: number;
  spectrum: { f: number[]; amplitude: number[] };
  psd: { f: number[]; p: number[] };
  specific?: Record<string, unknown>;
  envelope?: number[];
}
