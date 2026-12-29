import { FRAMES, type FrameModel, PANELS } from "./spec";

/**
 * Status headers the offline firmware sends with every image request
 * (see docs/device.md). All are optional; older firmware sends fewer.
 */
export interface Telemetry {
  receivedAt: string;
  batteryMv?: number;
  usb?: boolean;
  charging?: boolean;
  firmware?: string;
  display?: string; // "epd7" | "epd13"
  wakeup?: string; // "timer" | "button" | "motion" | "reset"
  rssi?: number;
  orientation?: number; // 0-3
  /** Which password it used. Only while FRAME_NEW_PASSWORD is set. */
  password?: "current" | "new";
}

export function parseTelemetry(headers: Headers, now: Date): Telemetry | undefined {
  const h = (name: string) => headers.get(`X-OpenPaper-${name}`) ?? undefined;
  const num = (v: string | undefined) => (v === undefined || v === "" || Number.isNaN(Number(v)) ? undefined : Number(v));
  const bool = (v: string | undefined) => (v === undefined ? undefined : v === "1");
  const t: Telemetry = {
    receivedAt: now.toISOString(),
    batteryMv: num(h("Battery-Millivolts")),
    usb: bool(h("USB-Connected")),
    charging: bool(h("Charging")),
    firmware: h("Firmware-Version"),
    display: h("Display"),
    wakeup: h("Wakeup"),
    rssi: num(h("WiFi-RSSI")),
    orientation: num(h("Orientation")),
  };
  const present = Object.entries(t).some(([k, v]) => k !== "receivedAt" && v !== undefined);
  return present ? t : undefined;
}

/** Which frame it is. Older firmware does not say, and ran on the L. */
export const frameOf = (t: Telemetry | undefined): FrameModel => FRAMES.find((f) => PANELS[f].display === t?.display) ?? "L";
