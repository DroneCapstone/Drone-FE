import { adminFetch } from './adminHttp';

export type IotBattery = {
  voltage_v: number | null;
  current_a: number | null;
  remaining_pct: number | null;
  consumed_mah: number | null;
  cell_voltages_v: number[] | null;
  temperature_c: number | null;
};

export type IotGps = {
  fix_type: number | null;
  satellites: number | null;
  hdop: number | null;
  latitude: number | null;
  longitude: number | null;
  altitude_msl_m: number | null;
  relative_altitude_m: number | null;
  ground_speed_ms: number | null;
  heading_deg: number | null;
};

export type IotAutopilot = {
  armed: boolean | null;
  system_status: number | null;
  flight_mode: number | null;
  sysid: number | null;
  heartbeat_age_s: number | null;
};

export type IotDrone = {
  drone_id: string;
  drone_name: string | null;
  drone_model: string | null;
  serial_number: string | null;
  drone_status: string | null;
  current_hub_id: number | null;
  online: boolean;
  last_seen_s: number | null;
  telemetry: null | {
    device_id: string;
    received_at: string;
    sent_at: string | null;
    battery: IotBattery;
    gps: IotGps;
    autopilot: IotAutopilot;
  };
};

export type IotHistoryPoint = {
  received_at: string;
  battery_voltage_v: number | null;
  battery_current_a: number | null;
  battery_remaining_pct: number | null;
  gps_fix_type: number | null;
  gps_satellites: number | null;
  latitude: number | null;
  longitude: number | null;
  relative_altitude_m: number | null;
};

/** Live data: pass an AbortSignal so adminFetch skips its read cache. */
async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await adminFetch(path, { headers: { Accept: 'application/json' }, signal });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try { const body = await response.json(); if (body?.detail) detail = String(body.detail); } catch { /* keep status text */ }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export const adminIotApi = {
  drones: (signal: AbortSignal) => getJson<{ items: IotDrone[] }>('/admin/iot/drones', signal).then((r) => r.items),
  drone: (droneId: string, signal: AbortSignal) =>
    getJson<IotDrone>(`/admin/iot/drones/${encodeURIComponent(droneId)}`, signal),
  history: (droneId: string, minutes: number, signal: AbortSignal) =>
    getJson<{ items: IotHistoryPoint[] }>(
      `/admin/iot/drones/${encodeURIComponent(droneId)}/history?minutes=${minutes}`,
      signal,
    ).then((r) => r.items),
};
