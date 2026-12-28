/**
 * The single live-data connection. Waveform samples go into module-level ring buffers that
 * charts read on animation frames, so high-rate data never triggers React re-renders.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { Ring } from "../utils/ring";
import { toast } from "./toast";

export type Mode = "simulation" | "hardware";

export interface Scalar {
  value: number | null;
  unit: string;
  quality: string;
  source?: string;
  /** Mode reported by the data source itself (a test device may be simulated). */
  mode: Mode;
  at: number;
}

export interface RecordingState {
  active: boolean;
  paused: boolean;
  session_id: number | null;
  name?: string;
  experiment?: string;
}

export interface HardwareStatus {
  state: "connected" | "reconnecting" | "disconnected";
  transport: "usb" | "mqtt";
  link?: "usb" | "bluetooth" | "wifi" | "mock" | null;
  wifi_address?: string | null;
  /** The board's last {"type":"wifi_status"} report (Wi-Fi network stored in its NVS). */
  wifi_status?: { configured: boolean; ssid: string; connected: boolean; ip: string | null; port: number; token_required: boolean } | null;
  port: string | null;
  baud: number | null;
  device_uid: string | null;
  sensor: string | null;
  mode: Mode | null;
  stale: boolean;
  seconds_since_reading: number | null;
  error: string | null;
  lines: number;
  readings: number;
  frames: number;
  text_lines: number;
  errors: number;
  reconnects: number;
  last_received_at: string | null;
  last_reading_at: string | null;
  connected_at: string | null;
  remote_device_id?: string | null;
  device_running?: boolean | null;
  device_message?: Record<string, string | boolean> | null;
  commands?: string[];
  device_messages?: number;
  commands_sent?: number;
}

export interface SensorReading {
  sensor: string;
  mode: Mode;
  device_id: string;
  received_at?: string;
  data: Record<string, number | boolean | string>;
  at: number;
}

interface LiveState {
  status: "idle" | "connecting" | "open" | "closed";
  mode: Mode;
  paused: boolean;
  params: Record<string, number | boolean>;
  scalars: Record<string, Scalar>;
  lastDataAt: number | null;
  latencyMs: number | null;
  lostPackets: number;
  recording: RecordingState;
  fault: { code: string | null; log: string | null };
  lastSessionId: number | null;
  deviceEvents: { device_id: string; level: string; message: string; at: number }[];
  hardware: HardwareStatus | null;
  sensors: Record<string, SensorReading>;
}

export const useLive = create<LiveState>(() => ({
  status: "idle",
  mode: "simulation",
  paused: false,
  params: {},
  scalars: {},
  lastDataAt: null,
  latencyMs: null,
  lostPackets: 0,
  recording: { active: false, paused: false, session_id: null },
  fault: { code: null, log: null },
  lastSessionId: null,
  deviceEvents: [],
  hardware: null,
  sensors: {},
}));

export const buffers = new Map<string, Ring>();
const needs = new Map<string, number>();
let socket: WebSocket | null = null;
let token: string | null = null;
let retry = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let pulse: ReturnType<typeof setInterval> | undefined;
let lastData = 0;
let subscribed = "";
let pendingParams: Record<string, number | boolean> = {};

function send(message: Record<string, unknown>): boolean {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(message));
  return true;
}

function syncChannels(): void {
  const channels = [...needs.entries()].filter(([, n]) => n > 0).map(([c]) => c).sort();
  const key = channels.join(",");
  if (key !== subscribed && send({ action: "subscribe", channels })) subscribed = key;
}

/** Components declare which channels they display; the server streams only those. */
export function useChannels(channels: string[]): void {
  const key = channels.join(",");
  useEffect(() => {
    const list = key ? key.split(",") : [];
    list.forEach((c) => needs.set(c, (needs.get(c) ?? 0) + 1));
    syncChannels();
    return () => {
      list.forEach((c) => needs.set(c, (needs.get(c) ?? 1) - 1));
      queueMicrotask(syncChannels);
    };
  }, [key]);
}

function resetData(): void {
  buffers.clear();
  lastData = 0;
  useLive.setState({ scalars: {}, sensors: {}, lastDataAt: null });
}

interface Incoming {
  type: string;
  [key: string]: unknown;
}

function handle(m: Incoming): void {
  switch (m.type) {
    case "ready":
      retry = 0;
      subscribed = "";
      useLive.setState({ status: "open", params: { ...(m.params as object), ...pendingParams } });
      syncChannels();
      if (Object.keys(pendingParams).length) send({ action: "params", params: pendingParams });
      if (useLive.getState().mode !== "simulation") send({ action: "mode", mode: useLive.getState().mode });
      if (useLive.getState().paused) send({ action: "pause", paused: true });
      break;
    case "waveform": {
      const channel = m.channel as string;
      const fs = m.fs as number;
      const unit = m.unit as string;
      let ring = buffers.get(channel);
      if (!ring || ring.fs !== fs || ring.unit !== unit) {
        ring = new Ring(fs, unit, 30);
        buffers.set(channel, ring);
      }
      ring.mode = m.mode === "hardware" ? "hardware" : "simulation";
      ring.push(m.samples as number[]);
      lastData = Date.now();
      break;
    }
    case "scalars": {
      const now = Date.now();
      const values = m.values as Record<string, Omit<Scalar, "at" | "mode">>;
      const merged = { ...useLive.getState().scalars };
      const source: Mode = m.mode === "hardware" ? "hardware" : "simulation";
      for (const [k, v] of Object.entries(values)) merged[k] = { ...v, mode: source, at: now };
      lastData = now;
      useLive.setState({ scalars: merged, lostPackets: (m.lost_packets as number) ?? useLive.getState().lostPackets });
      break;
    }
    case "mode":
      resetData();
      useLive.setState({ mode: m.mode as Mode });
      break;
    case "params":
      useLive.setState({ params: m.params as Record<string, number | boolean> });
      break;
    case "recording": {
      const prev = useLive.getState().recording;
      useLive.setState({
        recording: {
          ...prev,
          active: m.active as boolean,
          paused: m.paused as boolean,
          session_id: m.session_id as number | null,
        },
      });
      break;
    }
    case "fault":
      useLive.setState({ fault: { code: m.code as string | null, log: m.log as string | null } });
      break;
    case "notice":
      toast(m.message as string, "success");
      if (m.session_id) useLive.setState({ lastSessionId: m.session_id as number });
      break;
    case "error":
      toast(m.message as string, "error");
      break;
    case "sensor_reading": {
      const r = { sensor: m.sensor as string, mode: (m.mode as Mode) ?? "simulation", device_id: m.device_id as string,
        received_at: m.received_at as string | undefined, data: m.data as SensorReading["data"], at: Date.now() };
      useLive.setState((st) => ({ sensors: { ...st.sensors, [r.sensor]: r } }));
      lastData = r.at;
      break;
    }
    case "hardware_status":
      useLive.setState({ hardware: m.status as HardwareStatus });
      break;
    case "pong":
      useLive.setState({ latencyMs: Math.max(0, Math.round(performance.now() - (m.t as number))) });
      break;
    case "device_event":
      useLive.setState((s) => ({
        deviceEvents: [
          { device_id: m.device_id as string, level: m.level as string, message: m.message as string, at: Date.now() },
          ...s.deviceEvents,
        ].slice(0, 50),
      }));
      break;
  }
}

function open(): void {
  if (!token) return;
  useLive.setState({ status: "connecting" });
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/v1/ws/live`);
  socket = ws;
  ws.onopen = () => ws.send(JSON.stringify({ action: "auth", token }));
  ws.onmessage = (e) => {
    try {
      handle(JSON.parse(e.data as string) as Incoming);
    } catch {
      /* ignore malformed message */
    }
  };
  ws.onclose = (e) => {
    if (socket !== ws) return;
    socket = null;
    useLive.setState({ status: "closed", recording: { active: false, paused: false, session_id: null } });
    if (e.code === 4401 || !token) return;
    retry = Math.min(retry + 1, 6);
    retryTimer = setTimeout(open, 500 * 2 ** retry); // reconnect with backoff, up to ~32 s
  };
}

export function connectLive(newToken: string): void {
  if (token === newToken && socket) return;
  disconnectLive();
  token = newToken;
  open();
  pulse = setInterval(() => {
    send({ action: "ping", t: performance.now() });
    if (lastData && lastData !== useLive.getState().lastDataAt) useLive.setState({ lastDataAt: lastData });
  }, 1000);
}

export function disconnectLive(): void {
  token = null;
  clearTimeout(retryTimer);
  clearInterval(pulse);
  const ws = socket;
  socket = null;
  ws?.close();
  resetData();
  useLive.setState({ status: "idle" });
}

export const live = {
  setMode(mode: Mode) {
    useLive.setState({ mode });
    send({ action: "mode", mode });
  },
  setPaused(paused: boolean) {
    useLive.setState({ paused });
    send({ action: "pause", paused });
  },
  setParams(params: Record<string, number | boolean>) {
    pendingParams = { ...pendingParams, ...params };
    useLive.setState((s) => ({ params: { ...s.params, ...params } }));
    send({ action: "params", params });
  },
  restart() {
    buffers.clear();
    send({ action: "restart" });
  },
  fault(code: string | null) {
    send({ action: "fault", code });
  },
  challenge(id: number) {
    send({ action: "challenge", id });
  },
  startRecording(name: string, experiment = "") {
    useLive.setState((s) => ({ recording: { ...s.recording, name, experiment } }));
    if (!send({ action: "record_start", name, experiment })) toast("Not connected to the live server", "error");
  },
  pauseRecording(paused: boolean) {
    send({ action: paused ? "record_pause" : "record_resume" });
  },
  stopRecording() {
    send({ action: "record_stop" });
  },
};

export const STALE_MS = 3000;
export const SCALAR_STALE_MS = 10000;
