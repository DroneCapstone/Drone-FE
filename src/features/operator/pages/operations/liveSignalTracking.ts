import type { LiveTrackingDrone, MissionTelemetryPoint, OperatorIncident } from '../../api/missionApi';

type GpsFix = { latitude: number; longitude: number; recordedAt?: string };
export type SignalGap = { before?: GpsFix; after?: GpsFix; startAt?: number; endAt?: number; incidentAt?: number; disconnectedAt?: number };
type SignalState = { lastFix?: GpsFix; gaps: SignalGap[]; lost: boolean };
export type LiveSignalMemory = Map<string, SignalState>;
const time = (value?: string) => {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? parsed : undefined;
};
function fix(latitude?: number, longitude?: number, recordedAt?: string): GpsFix | undefined {
  if (typeof latitude !== 'number' || typeof longitude !== 'number' || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || (latitude === 0 && longitude === 0)) return undefined;
  return { latitude, longitude, recordedAt };
}
const statusOf = (drone: LiveTrackingDrone) => drone.failsafeStatus?.trim().toUpperCase();
export const isSignalDisconnected = (drone: LiveTrackingDrone) => statusOf(drone) === 'DISCONNECTED';

function lastBefore(history: MissionTelemetryPoint[], incidentAt?: number): GpsFix | undefined {
  if (incidentAt === undefined) return undefined;
  let best: GpsFix | undefined;
  let bestAt = -Infinity;
  for (const point of history) {
    const at = time(point.recordedAt);
    if (at === undefined || at >= incidentAt || at < bestAt) continue;
    const valid = fix(point.latitude, point.longitude, point.recordedAt);
    if (valid) { best = valid; bestAt = at; }
  }
  return best;
}

/** Presentation only. Never expose simulator-only positions as received GPS while the link is lost. */
export function projectLiveSignal(
  previous: LiveSignalMemory,
  drones: LiveTrackingDrone[],
  histories: Record<string, MissionTelemetryPoint[]>,
  incidents: ReadonlyMap<string, OperatorIncident | undefined>,
) {
  const memory: LiveSignalMemory = new Map();
  const gaps: Record<string, SignalGap[]> = {};
  const projected = drones.map(drone => {
    const id = drone.missionId || drone.id;
    const prior = previous.get(id);
    const entry: SignalState = { lastFix: prior?.lastFix, gaps: [...(prior?.gaps ?? [])], lost: prior?.lost ?? false };
    const incoming = fix(drone.latitude, drone.longitude, drone.lastUpdated);
    const incomingAt = time(incoming?.recordedAt);
    const mode = statusOf(drone);
    const disconnected = isSignalDisconnected(drone);
    if (disconnected || entry.lost) {
      const incident = drone.incidentId ? incidents.get(drone.incidentId) : undefined;
      const incidentAt = time(incident?.detectedAt ?? drone.detectedAt);
      if (!entry.lost) {
        const before = entry.lastFix ?? lastBefore([...(histories[id] ?? []), ...(drone.trail ?? [])], incidentAt);
        entry.gaps.push({ before, startAt: time(before?.recordedAt), incidentAt, disconnectedAt: incomingAt });
        entry.lost = true;
      }
      const gap = { ...entry.gaps[entry.gaps.length - 1] };
      // A page opened mid-incident may receive incident metadata/history later.
      gap.incidentAt ??= incidentAt;
      if (!gap.before) {
        gap.before = lastBefore([...(histories[id] ?? []), ...(drone.trail ?? [])], gap.incidentAt);
        gap.startAt = time(gap.before?.recordedAt);
      }
      entry.gaps[entry.gaps.length - 1] = gap;
      // A changing GPS timestamp alone is insufficient: BE can still simulate
      // the recovery flight. Require a connected state and a fresh valid fix.
      const connected = !disconnected && drone.signal !== 0 &&
        (mode === 'SAFE' || mode === 'WARNING' || (typeof drone.signal === 'number' && drone.signal > 0));
      const baseline = gap.startAt ?? gap.incidentAt ?? gap.disconnectedAt;
      if (connected && incoming && incomingAt !== undefined && (baseline === undefined || incomingAt > baseline)) {
        gap.after = incoming;
        gap.endAt = incomingAt;
        entry.lastFix = incoming;
        entry.lost = false;
      } else {
        entry.lastFix = gap.before;
        memory.set(id, entry);
        gaps[id] = entry.gaps;
        return { ...drone, health: 'Critical' as const, failsafeStatus: 'DISCONNECTED',
          latitude: gap.before?.latitude, longitude: gap.before?.longitude, lastUpdated: gap.before?.recordedAt,
          altitudeM: undefined, speedKmh: undefined, battery: undefined, batteryVoltage: undefined,
          signal: undefined, trail: undefined };
      }
    } else if (incoming) {
      const previousAt = time(entry.lastFix?.recordedAt);
      if (previousAt === undefined || incomingAt === undefined || incomingAt >= previousAt) entry.lastFix = incoming;
    }
    memory.set(id, entry);
    if (entry.gaps.length) gaps[id] = entry.gaps;
    return drone;
  });
  return { memory, drones: projected, gaps };
}

/** Remove all in-gap samples and split the line at reconnection, even if the
 * server logged simulator GPS throughout the disconnection. No interpolation. */
export function confirmedGpsSegments(history: MissionTelemetryPoint[], gaps: SignalGap[] = []): MissionTelemetryPoint[][] {
  if (!gaps.length) return [history];
  const points = [...history].sort((a, b) => (time(a.recordedAt) ?? 0) - (time(b.recordedAt) ?? 0));
  const segments: MissionTelemetryPoint[][] = [];
  let segment: MissionTelemetryPoint[] = [];
  let previousAt: number | undefined;
  for (const point of points) {
    const at = time(point.recordedAt);
    if (at === undefined || gaps.some(gap =>
      (gap.startAt === undefined || at > gap.startAt) && (gap.endAt === undefined || at < gap.endAt))) continue;
    if (previousAt !== undefined && gaps.some(gap => gap.endAt !== undefined && previousAt < gap.endAt && at >= gap.endAt)) {
      if (segment.length) segments.push(segment);
      segment = [];
    }
    segment.push(point);
    previousAt = at;
  }
  if (segment.length) segments.push(segment);
  return segments;
}
