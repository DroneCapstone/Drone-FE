import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import * as maplibregl from 'maplibre-gl';

type GpsPoint = { recordedAt: string; latitude?: number; longitude?: number };
export type ReplayIncident = { id: string; reportedAt: string; message: string };
export type ReplayIncidentPoint = ReplayIncident & { time: number; coord?: [number, number]; sampleAt?: number };

function readText(raw: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const v = raw[key];
    if ((typeof v === 'string' || typeof v === 'number') && String(v).trim()) return String(v).trim();
  }
  return '';
}

export function replayIncidentFromRecord(raw: Record<string, unknown>): ReplayIncident {
  return { id: readText(raw, 'id', 'incident_id', 'incidentId'),
    reportedAt: readText(raw, 'reported_at', 'reportedAt'),
    message: readText(raw, 'description', 'detail', 'message', 'title') || 'Recorded incident' };
}

/** Only associate a GPS fix within the recorded interval and 30s tolerance.
 * A nearest fix is not an exact incident coordinate or an incident duration. */
export function locateReplayIncidents(incidents: ReplayIncident[], points: GpsPoint[]): ReplayIncidentPoint[] {
  const valid = points.flatMap(p => {
    const time = Date.parse(p.recordedAt);
    return Number.isFinite(time) && typeof p.latitude === 'number' && Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90 &&
      typeof p.longitude === 'number' && Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180
      ? [{ time, coord: [p.longitude, p.latitude] as [number, number] }] : [];
  }).sort((a, b) => a.time - b.time);
  const unique = new Map<string, ReplayIncident>();
  incidents.forEach((e, i) => unique.set(e.id || `record-${i}`, e));
  return [...unique.values()].map(event => {
    const time = Date.parse(event.reportedAt);
    const result: ReplayIncidentPoint = { ...event, time };
    if (!valid.length || !Number.isFinite(time) || time < valid[0].time || time > valid[valid.length - 1].time) return result;
    let lo = 0, hi = valid.length - 1;
    while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (valid[mid].time < time) lo = mid + 1; else hi = mid; }
    const after = valid[lo], before = valid[Math.max(0, lo - 1)];
    const nearest = Math.abs(before.time - time) <= Math.abs(after.time - time) ? before : after;
    return Math.abs(nearest.time - time) <= 30_000 ? { ...result, coord: nearest.coord, sampleAt: nearest.time } : result;
  }).sort((a, b) => (Number.isFinite(a.time) ? a.time : Infinity) - (Number.isFinite(b.time) ? b.time : Infinity));
}

/** Separate event pins from the moving aircraft. Do not paint an inferred incident interval. */
export function useReplayIncidentMarkers(mapRef: RefObject<maplibregl.Map | null>, aircraftRef: RefObject<maplibregl.Marker | null>, events: ReplayIncidentPoint[], points: readonly GpsPoint[], cursor: number, currentFixAt?: number) {
  const markers = useRef<{ event: ReplayIncidentPoint; marker: maplibregl.Marker }[]>([]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const next: typeof markers.current = [];
    for (const event of events) {
      if (!event.coord) continue;
      const el = document.createElement('div');
      el.className = 'fh-replay-incident-pin';
      el.textContent = '!';
      el.title = `Incident ${event.id || ''} · ${formatIncidentTime(event.reportedAt)} · Approximate GPS location · ${event.message}`;
      el.setAttribute('aria-label', el.title);
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(event.coord).addTo(map);
      next.push({ event, marker });
    }
    markers.current = next;
    return () => { next.forEach(({ marker }) => marker.remove()); markers.current = []; };
  }, [mapRef, events, points]);
  useEffect(() => {
    for (const { event, marker } of markers.current) marker.getElement().classList.toggle('is-reached', cursor >= event.time);
    // Red aircraft is an event highlight at the matched sample, not evidence
    // of a continuous incident state. The pin remains visible after the event.
    const near = events.some(e => e.coord && cursor >= e.time && (Math.abs(cursor - e.time) <= 2000 || currentFixAt === e.sampleAt));
    aircraftRef.current?.getElement().classList.toggle('fh-replay-marker-incident', near);
  }, [events, points, cursor, currentFixAt, aircraftRef]);
}

function formatIncidentTime(value: string) {
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : 'Time unavailable';
}

export function ReplayIncidentEvents({ events, firstMs, duration, onSeek, unavailable }: { events: ReplayIncidentPoint[]; firstMs: number; duration: number; onSeek: (offset: number) => void; unavailable?: boolean }) {
  if (unavailable) return <div className="fh-warning" role="status">Incident records unavailable. Recorded GPS playback is still available.</div>;
  if (!events.length) return null;
  return <section className="fh-replay-incidents" aria-label="Recorded incidents">
    <strong>Recorded incidents</strong>
    {events.map((e, i) => <div className="fh-replay-incident-event" key={e.id || i}>
      <span className="fh-replay-incident-dot" aria-hidden="true">!</span>
      <div><strong>{e.id ? `Incident #${e.id}` : 'Incident'}</strong><small>{formatIncidentTime(e.reportedAt)} · {e.coord ? 'Approximate GPS location' : 'No matching GPS location'}</small><span>{e.message}</span></div>
      {Number.isFinite(e.time) && e.time >= firstMs && e.time <= firstMs + duration && <button type="button" className="fh-button" onClick={() => onSeek(e.time - firstMs)}>Go to event</button>}
    </div>)}
  </section>;
}
