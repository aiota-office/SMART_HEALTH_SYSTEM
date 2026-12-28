/**
 * Signal trace colours come from the theme (--ch-* in index.css), so traces stay readable on the light
 * design and on the dark one. Values are CSS `var(...)` strings: usable in style props as they are, and
 * resolved to concrete colours with `resolveColor` for canvas charts (uPlot, ECharts).
 */
const KNOWN = new Set(["ECG", "EEG", "EMG", "EOG", "PPG", "RESP", "PCG", "GSR", "NIBP", "BIOZ", "TEMP", "DUST"]);
const ALIASES: Record<string, string> = { EMG_RMS: "EMG" };

export function channelColor(channel: string): string | undefined {
  const id = ALIASES[channel] ?? channel.toUpperCase();
  return KNOWN.has(id) ? `var(--ch-${id.toLowerCase()})` : undefined;
}

export function cssVar(name: string, fallback = "#5a6a80"): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** Turns "var(--name)" into the current theme's colour; other colour strings are returned unchanged. */
export function resolveColor(color: string): string {
  const m = /^var\((--[\w-]+)\)$/.exec(color.trim());
  return m ? cssVar(m[1]) : color;
}
