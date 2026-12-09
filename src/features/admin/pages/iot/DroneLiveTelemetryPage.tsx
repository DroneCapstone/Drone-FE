import { useEffect, useMemo, useRef, useState } from 'react';
import { Battery, Gauge, Radio, Satellite } from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap, Marker } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import './DroneLiveTelemetryPage.css';

import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { OperatorPanel } from '../../../operator/components/OperatorPanel';
import { OperatorLoadingState } from '../../../operator/components/OperatorLoadingState';
import { AdminPageShell } from '../../components/AdminPageShell';
import { AdminSelect } from '../../components/AdminSelect';
import { AdminSummaryCard } from '../../components/AdminSummaryCard';
import { adminIotApi, type IotDrone, type IotHistoryPoint } from '../../api/adminIotApi';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

const MAPTILER_KEY = (import.meta.env.VITE_MAPTILER_API_KEY ?? '').trim();
const MAP_STYLE = `https://api.maptiler.com/maps/streets-v4/style.json?key=${encodeURIComponent(MAPTILER_KEY)}`;
const LIVE_POLL_MS = 2000;
const HISTORY_POLL_MS = 15000;
const HISTORY_MINUTES = 30;
const DEFAULT_CENTER: [number, number] = [106.6983, 10.7721]; // TP.HCM

const GPS_FIX: Record<number, string> = {
  0: 'No GPS', 1: 'No fix', 2: '2D fix', 3: '3D fix', 4: 'DGPS', 5: 'RTK float', 6: 'RTK fixed', 7: 'Static', 8: 'PPP',
};
const MAV_STATE: Record<number, string> = {
  0: 'Uninit', 1: 'Booting', 2: 'Calibrating', 3: 'Standby', 4: 'Active', 5: 'Critical', 6: 'Emergency', 7: 'Power off', 8: 'Terminated',
};
// ArduCopter custom_mode
const COPTER_MODE: Record<number, string> = {
  0: 'Stabilize', 1: 'Acro', 2: 'AltHold', 3: 'Auto', 4: 'Guided', 5: 'Loiter', 6: 'RTL', 7: 'Circle', 9: 'Land',
  11: 'Drift', 13: 'Sport', 14: 'Flip', 15: 'AutoTune', 16: 'PosHold', 17: 'Brake', 18: 'Throw', 21: 'SmartRTL',
};

const fmt = (value: number | null | undefined, digits = 1, unit = '') =>
  value == null || Number.isNaN(value) ? '—' : `${value.toFixed(digits)}${unit}`;

function batteryColor(pct: number | null | undefined) {
  if (pct == null) return 'var(--admin-muted)';
  if (pct <= 20) return 'var(--admin-red, #ef4444)';
  if (pct <= 40) return 'var(--admin-orange, #f97316)';
  return 'var(--admin-green, #22c55e)';
}

function Sparkline({ points, color, unit, digits }: { points: number[]; color: string; unit: string; digits: number }) {
  if (points.length < 2) return <p className="iot-live-meta">Chưa đủ dữ liệu lịch sử.</p>;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const d = points
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${((i / (points.length - 1)) * 300).toFixed(1)},${(110 - ((v - min) / span) * 100).toFixed(1)}`)
    .join(' ');
  return <>
    <svg className="iot-live-chart" viewBox="0 0 300 120" preserveAspectRatio="none" aria-hidden="true">
      <path d={d} stroke={color} vectorEffect="non-scaling-stroke" />
    </svg>
    <div className="iot-live-chart-caption"><span>min {min.toFixed(digits)}{unit}</span><span>max {max.toFixed(digits)}{unit}</span></div>
  </>;
}

function LiveMap({ lat, lon, heading, track }: { lat: number | null; lon: number | null; heading: number | null; track: [number, number][] }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const centeredRef = useRef(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!hostRef.current || mapRef.current || !MAPTILER_KEY) return;
    const map = new maplibregl.Map({ container: hostRef.current, style: MAP_STYLE, center: DEFAULT_CENTER, zoom: 12, attributionControl: false });
    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
    map.on('load', () => {
      map.addSource('iot-track', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [] } } });
      map.addLayer({ id: 'iot-track', type: 'line', source: 'iot-track', paint: { 'line-color': '#f97316', 'line-width': 3, 'line-opacity': 0.8 } });
      setReady(true);
    });
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; markerRef.current = null; centeredRef.current = false; };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const source = map.getSource('iot-track') as GeoJSONSource | undefined;
    source?.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: track } });
  }, [track, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (lat == null || lon == null) { markerRef.current?.remove(); markerRef.current = null; return; }
    if (!markerRef.current) {
      const el = document.createElement('div');
      el.className = 'iot-live-marker';
      markerRef.current = new maplibregl.Marker({ element: el, rotationAlignment: 'map' }).setLngLat([lon, lat]).addTo(map);
    } else {
      markerRef.current.setLngLat([lon, lat]);
    }
    if (heading != null) markerRef.current.setRotation(heading);
    if (!centeredRef.current) { map.jumpTo({ center: [lon, lat], zoom: 17 }); centeredRef.current = true; }
  }, [lat, lon, heading]);

  return <div className="iot-live-map">
    <div ref={hostRef} className="iot-live-map-host" />
    {!MAPTILER_KEY && <div className="iot-live-map-empty"><strong>Chưa cấu hình bản đồ</strong>Thiếu VITE_MAPTILER_API_KEY.</div>}
    {MAPTILER_KEY && (lat == null || lon == null) && <div className="iot-live-map-empty"><strong>Chưa có GPS fix</strong>Vị trí sẽ hiện khi Pixhawk bắt được ít nhất 2D fix.</div>}
  </div>;
}

/** Live battery + GPS telemetry pushed by the drone's Raspberry Pi (read from Pixhawk via MAVLink). */
export function DroneLiveTelemetryPage() {
  const [drones, setDrones] = useState<IotDrone[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [live, setLive] = useState<IotDrone | null>(null);
  const [history, setHistory] = useState<IotHistoryPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const ctrl = new AbortController();
    adminIotApi.drones(ctrl.signal)
      .then((items) => { setDrones(items); setSelectedId((cur) => cur || items[0]?.drone_id || ''); setError(''); })
      .catch((cause) => { if (!ctrl.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)); })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const ctrl = new AbortController();
    let inFlight = false;
    // Never abort an in-flight request from the next tick: slow responses (proxy) would never complete.
    // Skip the tick instead, and only abort on unmount / drone change.
    const tick = () => {
      if (inFlight || ctrl.signal.aborted) return;
      inFlight = true;
      adminIotApi.drone(selectedId, ctrl.signal)
        .then((d) => { if (!ctrl.signal.aborted) { setLive(d); setError(''); } })
        .catch((cause) => { if (!ctrl.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)); })
        .finally(() => { inFlight = false; });
    };
    tick();
    const timer = window.setInterval(tick, LIVE_POLL_MS);
    return () => { window.clearInterval(timer); ctrl.abort(); };
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const ctrl = new AbortController();
    let inFlight = false;
    const tick = () => {
      if (inFlight || ctrl.signal.aborted) return;
      inFlight = true;
      adminIotApi.history(selectedId, HISTORY_MINUTES, ctrl.signal)
        .then((items) => { if (!ctrl.signal.aborted) setHistory(items); })
        .catch(() => { /* live panel shows errors */ })
        .finally(() => { inFlight = false; });
    };
    tick();
    const timer = window.setInterval(tick, HISTORY_POLL_MS);
    return () => { window.clearInterval(timer); ctrl.abort(); };
  }, [selectedId]);

  const t = live?.telemetry ?? null;
  const b = t?.battery;
  const g = t?.gps;
  const ap = t?.autopilot;
  const hasFix = (g?.fix_type ?? 0) >= 2 && g?.latitude != null && g?.longitude != null;

  const track = useMemo<[number, number][]>(
    () => history.filter((p) => p.latitude != null && p.longitude != null).map((p) => [p.longitude as number, p.latitude as number]),
    [history],
  );
  const voltages = useMemo(() => history.map((p) => p.battery_voltage_v).filter((v): v is number => v != null), [history]);

  return <AdminPageShell
    title="Live Drone Telemetry"
    actions={<div className="iot-live-toolbar">
      {drones.length > 0 && <AdminSelect value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
        {drones.map((d) => <option key={d.drone_id} value={d.drone_id}>{d.drone_name ?? d.drone_id} · {d.drone_id}</option>)}
      </AdminSelect>}
      {live && <StatusBadge tone={live.online ? 'success' : 'danger'}>{live.online ? 'Online' : 'Offline'}</StatusBadge>}
    </div>}
  >
    {error && <p role="alert" className="mb-3 text-sm text-red-500">{error}</p>}
    {loading && <OperatorLoadingState label="Loading IoT drones…" />}
    {!loading && drones.length === 0 && !error && <OperatorPanel><p className="iot-live-meta">Chưa có drone nào được gắn thiết bị IoT.</p></OperatorPanel>}

    {live && <>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <AdminSummaryCard label="Battery" value={b?.remaining_pct != null ? `${b.remaining_pct}%` : '—'} icon={Battery} />
        <AdminSummaryCard label="Voltage" value={fmt(b?.voltage_v, 2, ' V')} icon={Gauge} />
        <AdminSummaryCard label="GPS" value={g?.fix_type != null ? `${GPS_FIX[g.fix_type] ?? g.fix_type} · ${g.satellites ?? 0} sats` : '—'} icon={Satellite} />
        <AdminSummaryCard label="Last update" value={live.last_seen_s != null ? `${live.last_seen_s.toFixed(0)} s ago` : 'Never'} icon={Radio} />
      </div>

      <div className="iot-live-grid">
        <OperatorPanel title="Position" eyebrow={`${live.drone_name ?? ''} · ${live.drone_model ?? ''}`}>
          <LiveMap lat={hasFix ? g!.latitude : null} lon={hasFix ? g!.longitude : null} heading={g?.heading_deg ?? null} track={track} />
        </OperatorPanel>

        <OperatorPanel title="Details" eyebrow={t ? `Device ${t.device_id}` : 'No telemetry yet'}>
          <div className="iot-live-section">
            <h3>Battery</h3>
            <div className="iot-live-battery-bar"><span style={{ width: `${b?.remaining_pct ?? 0}%`, background: batteryColor(b?.remaining_pct) }} /></div>
            <dl className="iot-live-kv">
              <dt>Remaining</dt><dd>{b?.remaining_pct != null ? `${b.remaining_pct}%` : '—'}</dd>
              <dt>Voltage</dt><dd>{fmt(b?.voltage_v, 2, ' V')}</dd>
              <dt>Current</dt><dd>{fmt(b?.current_a, 2, ' A')}</dd>
              <dt>Consumed</dt><dd>{fmt(b?.consumed_mah, 0, ' mAh')}</dd>
              {b?.cell_voltages_v && b.cell_voltages_v.length > 1 && <><dt>Cells</dt><dd>{b.cell_voltages_v.map((v) => v.toFixed(2)).join(' / ')} V</dd></>}
              {b?.temperature_c != null && <><dt>Temperature</dt><dd>{fmt(b.temperature_c, 1, ' °C')}</dd></>}
            </dl>
          </div>
          <div className="iot-live-section">
            <h3>GPS</h3>
            <dl className="iot-live-kv">
              <dt>Fix</dt><dd>{g?.fix_type != null ? GPS_FIX[g.fix_type] ?? String(g.fix_type) : '—'}</dd>
              <dt>Satellites</dt><dd>{g?.satellites ?? '—'}</dd>
              <dt>HDOP</dt><dd>{fmt(g?.hdop, 2)}</dd>
              <dt>Latitude</dt><dd>{hasFix ? g!.latitude!.toFixed(7) : '—'}</dd>
              <dt>Longitude</dt><dd>{hasFix ? g!.longitude!.toFixed(7) : '—'}</dd>
              <dt>Altitude (rel.)</dt><dd>{fmt(g?.relative_altitude_m, 1, ' m')}</dd>
              <dt>Ground speed</dt><dd>{fmt(g?.ground_speed_ms, 1, ' m/s')}</dd>
              <dt>Heading</dt><dd>{fmt(g?.heading_deg, 0, '°')}</dd>
            </dl>
          </div>
          <div className="iot-live-section">
            <h3>Autopilot</h3>
            <dl className="iot-live-kv">
              <dt>Armed</dt><dd>{ap?.armed == null ? '—' : ap.armed ? 'Armed' : 'Disarmed'}</dd>
              <dt>Mode</dt><dd>{ap?.flight_mode != null ? COPTER_MODE[ap.flight_mode] ?? `Mode ${ap.flight_mode}` : '—'}</dd>
              <dt>State</dt><dd>{ap?.system_status != null ? MAV_STATE[ap.system_status] ?? String(ap.system_status) : '—'}</dd>
              <dt>Heartbeat age</dt><dd>{fmt(ap?.heartbeat_age_s, 1, ' s')}</dd>
            </dl>
          </div>
        </OperatorPanel>
      </div>

      <div className="mt-4">
        <OperatorPanel title={`Battery voltage · last ${HISTORY_MINUTES} min`}>
          <Sparkline points={voltages} color="#f97316" unit=" V" digits={2} />
        </OperatorPanel>
      </div>
    </>}
  </AdminPageShell>;
}
