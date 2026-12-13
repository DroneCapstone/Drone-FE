import { useState, useEffect } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, Play } from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ActionButton } from '../../../../components/ui/ActionButton';
import { AdminSelect } from '../../components/AdminSelect';
import { OperatorPanel } from '../../../operator/components/OperatorPanel';
import { adminDisplayText } from '../../utils/adminDisplayText';
import { listMissions, getMission, getCheckpoints, missionIncidents, fleetAlerts, fleetWorkOrders, packageIndex, isHistory, missionHubs, missionBatteries, orderProofHistory, batteryUsageHistory, workDetail, enrichWork, workEvidenceHistory, workEvidenceFromRecord, combineWorkEvidence, maintenanceDue, record, text, canonical, mergePresent, number, validTime, type HistoryMission, type HistoryEvent, type HistoryWork, type RecordData } from '../../api/adminHistoryApi';
import { adminUsersApi } from '../../api/adminUsersApi';
import { fleetUses, droneUses, groupUses, missionLegUses, missionImages, missionOrderImages, combineProof, getOrderDetail, getPackageHistoryRecord, orderMilestones, orderMissionIds, orderMissions, orderMissionImages, findOrderMissionIds, historyDrones, missionIndex, type BatteryUse, type BatteryGroup } from '../../api/adminOperationsHistoryData';
import { hasReplayableFlightRecording, fetchFlightTelemetry } from '../../api/adminHistoryTelemetry';
import { recordedDistance, splitIncidentDescription } from './historyDetailPresentation';
import { missionHubTimeline } from './missionHubTimeline';
import { workOrderReplacementParts } from './workOrderReplacementParts';
import { HistoryShell, HistoryTabs, HistoryTable, HistoryToolbar, useTableFilters, useHistoryFilters, useLoad, LoadState, ScopeFilters, Partial, Facts, Badge, dateText, pct, paths, detailPath, replayPath, useBack, useHubs, EvidenceViewer, EvidenceGallery, EvidenceButton, Checklist, TableRow, TableCell } from './HistoryUI';
const missionTabs: [
    string,
    string
][] = [['Missions', paths.missions], ['Battery History', paths.swaps]];
const maintenanceTabs: [
    string,
    string
][] = [['Work Orders', paths.maintenance], ['Maintenance Alerts', paths.alerts]];
const assetLink = (kind: 'drones' | 'hubs' | 'batteries', id: string, label?: string) => id ? <Link className="ah-id" to={`/admin/network/${kind}/${encodeURIComponent(id)}`}>{label || id}</Link> : '—';
const sortDate = <T,>(items: T[], date: (x: T) => string) => [...items].sort((a, b) => (Date.parse(date(b)) || 0) - (Date.parse(date(a)) || 0));
const matches = (p: URLSearchParams, k: string, v: string) => !p.get(k) || p.get(k) === v;
export function ReplayAction({ mission, back }: {
    mission: HistoryMission;
    back: string;
}) {
    const check = useLoad(`replay-check:${mission.id}`, () => hasReplayableFlightRecording(mission.id), isHistory(mission));
    return check.loading ? <span className="ah-muted">Checking…</span> : check.error ? <span className="ah-muted" title={check.error}>Unavailable</span> : check.data ? <Link className="ah-replay" to={replayPath(mission.id) + (mission.flightId ? `?${new URLSearchParams({ flight: mission.flightId })}` : '')} state={{ back }}><Play size={12} />Replay</Link> : <span className="ah-muted">—</span>;
}
export function AdminFlightHistoryPage() {
    const filters = useHistoryFilters(), f = useTableFilters(), { p } = filters;
    const { hubs, name } = useHubs();
    const loc = useLocation();
    const back = useBack('');
    const enrich = Boolean(p.get('hub') || p.get('battery'));
    const q = useLoad(`missions-history:${p.get('drone') ?? ''}:${enrich}`, () => listMissions(p.get('drone') || undefined, enrich));
    const battery = p.get('battery') || '';
    const swaps = useLoad(`battery-usage:${battery}`, () => batteryUsageHistory(battery), Boolean(battery));
    const matchingSwapIds = new Set(swaps.data?.items.map(s => text(s, 'mission_id')).filter(Boolean));
    const items = sortDate((q.data?.items ?? []).filter(m => matches(p, 'drone', m.drone) && (!p.get('hub') || missionHubs(m).includes(p.get('hub')!)) && (!battery || missionBatteries(m).includes(battery) || matchingSwapIds.has(m.id)) && matches(p, 'mission', m.id) && f.match([m.id, m.drone, m.route, name(m.origin), name(m.destination), ...m.orderIds], m.departed, m.status)), m => m.departed);
    const returnTo = loc.pathname + loc.search;
    return <HistoryShell title="Flight Missions" back={back || undefined} refresh={() => {
        q.reload(); if (battery)
            swaps.reload();
    }}><HistoryTabs entries={missionTabs} active={paths.missions} /><ScopeFilters filters={filters} /><LoadState {...q} label="Loading flight history…" /><Partial partial={q.data?.partial || Boolean((battery || p.get('hub')) && q.data?.items.some(m => !m.legs.length))} />{battery && <><LoadState {...swaps} label="Loading battery history…" /><Partial partial={swaps.data?.partial} /></>}{q.data && (!battery || !swaps.loading) && <HistoryTable<HistoryMission> headers={['No.', 'Mission ID', 'Drone', 'Route', 'Departure', 'Arrival', 'Mission status', 'Action']} items={items} filterKey={loc.search + f.search + f.status + f.from + f.to} toolbar={<HistoryToolbar f={f} count={items.length} statuses={['Completed', 'Failed']} statusLabel="Mission status" placeholder="Search mission, drone or order…" extra={<AdminSelect aria-label="Hub" value={p.get('hub') ?? ''} onChange={e => filters.set('hub', e.target.value)}><option value="">All hubs</option>{hubs.map(h => <option key={h.id} value={String(h.id)}>{h.name}</option>)}</AdminSelect>} />} render={(m, i) => <TableRow key={m.flightId || m.id}><TableCell>{i + 1}</TableCell><TableCell><Link className="ah-id" to={detailPath('missions', m.id) + (m.flightId ? `?${new URLSearchParams({ flight: m.flightId })}` : '')} state={{ back: returnTo }}>{m.id}</Link></TableCell><TableCell>{assetLink('drones', m.drone)}</TableCell><TableCell>{m.route || `${name(m.origin)} → ${name(m.destination)}`}</TableCell><TableCell>{dateText(m.departed)}</TableCell><TableCell>{dateText(m.arrived)}</TableCell><TableCell><Badge value={m.status} /></TableCell><TableCell><div className="ah-actions"><Link className="text-button" to={detailPath('missions', m.id) + (m.flightId ? `?${new URLSearchParams({ flight: m.flightId })}` : '')} state={{ back: returnTo }}>View</Link><ReplayAction mission={m} back={returnTo} /></div></TableCell></TableRow>} />}</HistoryShell>;
}
export function AdminBatterySwapsPage() {
    const filters = useHistoryFilters(), { p } = filters, f = useTableFilters(), loc = useLocation(), back = useBack(''), { hubs, name } = useHubs();
    const drone = p.get('drone') || '', battery = p.get('battery') || '';
    const q = useLoad(`battery-history:${drone}:${battery}`, () => fleetUses(drone || undefined, battery || undefined));
    const drones = useLoad('history-drone-options', historyDrones), index = useLoad('operations-mission-index', missionIndex);
    const users = useTechnicians();
    const items = sortDate(groupUses(q.data?.items ?? []).filter(g => matches(p, 'drone', g.drone) && matches(p, 'mission', g.id) && (!battery || g.entries.some(e => e.battery === battery)) && (!p.get('hub') || g.entries.some(e => e.from === p.get('hub') || e.to === p.get('hub'))) && f.match([g.id, g.drone, ...g.entries.flatMap(e => [e.battery, e.fromName || name(e.from), e.toName || name(e.to), users.name(e.actor, e.actorName)])], g.at)), g => g.at);
    const missionById = new Map(index.data?.map(m => [m.id, m]));
    const link = (g: BatteryGroup) => detailPath('missions', g.id) + '?section=battery';
    return <HistoryShell title="Flight Missions" back={back || undefined} refresh={() => { q.reload(); users.reload(); drones.reload(); index.reload(); }}><HistoryTabs entries={missionTabs} active={paths.swaps} /><ScopeFilters filters={filters} /><LoadState {...q} label="Loading battery history…" /><Partial partial={q.data?.partial} /><LoadState {...index} label="Loading mission routes…" />{q.data && <HistoryTable<BatteryGroup> headers={['No.', 'Time', 'Mission ID', 'Drone', 'Route', 'Batteries', 'Technicians', 'Action']} items={items} empty="No recorded battery history found." filterKey={loc.search + f.search + f.from + f.to} toolbar={<HistoryToolbar f={f} count={items.length} placeholder="Search battery, mission or drone…" extra={<><AdminSelect aria-label="Drone" value={drone} onChange={e => filters.set('drone', e.target.value)}><option value="">All drones</option>{drones.data?.map(d => <option key={d.id} value={d.id}>{d.id}</option>)}</AdminSelect><AdminSelect aria-label="Hub" value={p.get('hub') ?? ''} onChange={e => filters.set('hub', e.target.value)}><option value="">All hubs</option>{hubs.map(h => <option key={h.id} value={String(h.id)}>{h.name}</option>)}</AdminSelect></>} />} render={(g, i) => <TableRow key={`${g.id}:${g.drone}`}><TableCell>{i + 1}</TableCell><TableCell>{dateText(g.at)}</TableCell><TableCell><Link className="ah-id" to={link(g)} state={{ back: loc.pathname + loc.search }}>{g.id}</Link></TableCell><TableCell>{assetLink('drones', g.drone)}</TableCell><TableCell>{missionById.get(g.id)?.route || (missionById.get(g.id)?.origin && missionById.get(g.id)?.destination ? `${name(missionById.get(g.id)!.origin)} → ${name(missionById.get(g.id)!.destination)}` : g.from && g.to ? `${g.fromName || name(g.from)} → ${g.toName || name(g.to)}` : '—')}{g.legs > 0 && <small>{g.legs} recorded {g.legs === 1 ? 'leg' : 'legs'}</small>}</TableCell><TableCell>{g.batteries}</TableCell><TableCell>{g.technicians || '—'}</TableCell><TableCell><Link className="text-button" to={link(g)} state={{ back: loc.pathname + loc.search }}>View</Link></TableCell></TableRow>} />}</HistoryShell>;
}
function useTechnicians() { const q = useLoad('history-users', () => adminUsersApi.listUsers()); return { ...q, name: (id: string, provided = '') => provided || q.data?.find(u => u.id === id)?.full_name || '—' }; }
/** Attribute the departure to its recorded checkout, not the battery-history
 * actor (which may be the final arrival technician). No hub-name guessing. */
function checkoutTechnician(use: BatteryUse, events: HistoryEvent[], name: (id: string, provided?: string) => string): string {
    const times = [use.departed, use.at].filter(Boolean).map(v => Date.parse(v)).filter(Number.isFinite);
    if (!use.mission || !use.from || !times.length) return '—';
    const matches = events.filter(e => {
        const leg = text(e.details, 'leg_id', 'mission_leg_id');
        return e.stage === 'Check-out' && e.mission === use.mission && e.hub === use.from &&
            (!e.drone || !use.drone || e.drone === use.drone) &&
            (!leg || !use.leg || leg === use.leg) && times.includes(Date.parse(e.at));
    });
    const ids = new Set(matches.map(e => text(e.details, 'technician_id')).filter(Boolean));
    const names = new Set(matches.map(e => name(text(e.details, 'technician_id') || e.actor, text(e.details, 'technician_name'))).filter(v => v && v !== '—'));
    return ids.size <= 1 && names.size === 1 ? [...names][0] : '—';
}
function RouteLine({ mission, uses, name, checkpoints = [] }: { mission: HistoryMission; uses: BatteryUse[]; name: (id: string) => string; checkpoints?: Awaited<ReturnType<typeof getCheckpoints>> }) {
    const legs = missionLegUses(mission, uses).filter(l => l.from && l.to).filter((l, i, a) => !a.slice(0, i).some(x => l.leg && x.leg === l.leg)); const cp = [...checkpoints].sort((a, b) => a.sequence - b.sequence);
    const stops = legs.length ? [{ id: legs[0].from, label: legs[0].fromName, at: legs[0].departed || mission.departed }, ...legs.map(l => ({ id: l.to, label: l.toName, at: l.arrived }))] : cp.length ? cp.map(c => ({ id: c.hubId, label: c.hubName, at: c.reachedAt || '' })) : [{ id: mission.origin, label: '', at: mission.departed }, { id: mission.destination, label: '', at: mission.arrived }].filter(s => s.id && s.at);
    const distinct = stops.filter((s, i) => s.id && s.id !== stops[i - 1]?.id);
    return distinct.length ? <div className="ah-route-scroll"><ol className="ah-route">{distinct.map((s, i) => <li key={`${s.id}:${i}`}><span className="ah-route-dot">{i + 1}</span><strong>{assetLink('hubs', s.id, s.label || name(s.id))}</strong><small>{dateText(s.at)}</small></li>)}</ol></div> : null;
}
function HubOperations({ items, uses = [], checkpoints = [], name, actor, onSelect, origin, destination, missionTimeline = false }: { items: HistoryEvent[]; uses?: BatteryUse[]; checkpoints?: Awaited<ReturnType<typeof getCheckpoints>>; name: (id: string) => string; actor: (id: string, provided?: string) => string; onSelect: (e: HistoryEvent) => void; origin?: string; destination?: string; missionTimeline?: boolean }) {
    type Row = { key: string; hub: string; at: string; label: string; event?: HistoryEvent; use?: BatteryUse; actor: string };
    const entries: Row[] = [...items.map(e => ({ key: `proof:${e.id}`, hub: e.hub, at: e.at, label: e.stage, event: e, actor: actor(text(e.details, 'technician_id') || e.actor, text(e.details, 'technician_name')) })), ...uses.filter(u => u.action && u.at).map((u, i) => ({ key: `battery:${i}`, hub: u.from, at: u.at, label: missionTimeline ? 'Battery used' : u.action, use: u, actor: missionTimeline ? '—' : actor(u.actor, u.actorName) })), ...checkpoints.filter(c => !items.some(e => e.hub === c.hubId && ['Check-in', 'Package unloaded'].includes(e.stage) && e.at && c.reachedAt && Math.abs(Date.parse(e.at) - Date.parse(c.reachedAt)) < 60000)).map((c, i) => ({ key: `checkpoint:${i}`, hub: c.hubId, at: c.reachedAt || '', label: 'Recorded checkpoint', actor: '—' }))];
    // Preserve recorded timestamps. For equal timestamps only, display the workflow order.
    const rank = (r: Row) => r.label === 'Package received' ? 0 : r.label === 'Check-in' || r.label === 'Recorded checkpoint' ? 1 : r.use ? 2 : r.label === 'Package consolidated' || ['Package loaded', 'Loaded onto drone', 'Bundled package loaded'].includes(r.label) ? 3 : r.label === 'Check-out' ? 4 : r.label === 'Customer pickup' ? 5 : 3;
    const sorted = entries.sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0) || (missionTimeline ? rank(a) - rank(b) : 0)); const byHub = new Map<string, Row[]>(); for (const e of sorted) byHub.set(e.hub, [...(byHub.get(e.hub) ?? []), e]);
    return byHub.size ? <div className="ah-hub-operations">{[...byHub].map(([hub, events]) => <section className="ah-hub-group" key={hub}><h3>{hub ? assetLink('hubs', hub, name(hub)) : 'Unknown hub'} <small>{hub && hub === origin ? 'Origin Hub' : hub && hub === destination ? 'Destination Hub' : hub ? 'Relay Hub' : ''}</small></h3>{events.map(e => <div className="ah-event" key={e.key}><span>{dateText(e.at)}</span><div><strong>{e.label}</strong>{e.use && <div>{assetLink('batteries', e.use.battery)} · <span title={e.use.actualStartPct === undefined ? 'No recorded takeoff battery percentage for this leg' : 'Battery charge recorded at the start of this leg'}>{pct(e.use.actualStartPct)}</span></div>}<small>{[e.event?.order, e.event?.mission, e.actor === '—' ? '' : e.actor].filter(Boolean).join(' · ')}</small></div>{e.event && (e.event.photos.length || e.event.checklist != null) ? <EvidenceButton event={e.event} onClick={() => onSelect({ ...e.event!, hub: name(hub), actor: e.actor })} /> : <span />}</div>)}</section>)}</div> : <div className="ah-empty">No recorded handling events found.</div>;
}
export function AdminMissionDetailPage() {
    const { missionId = '' } = useParams(), loc = useLocation(), back = useBack(paths.missions), { name } = useHubs(), users = useTechnicians();
    const flightId = new URLSearchParams(loc.search).get('flight') || undefined;
    const q = useLoad(`mission:${missionId}:${flightId ?? ''}`, () => getMission(missionId, flightId), !!missionId), m = q.data;
    const incidents = useLoad(`incidents:${missionId}:${m?.flightId ?? ''}:${Array.isArray(m?.raw.incidents)}`, () => Array.isArray(m?.raw.incidents) ? Promise.resolve(m.raw.incidents.map(record)) : missionIncidents(missionId), !!m), checkpoints = useLoad(`checkpoints:${missionId}`, () => getCheckpoints(missionId), !!m && isHistory(m));
    const battery = useLoad(`drone-uses:${m?.drone ?? ''}`, () => droneUses(m!.drone), !!m?.drone);
    const proof = useLoad(`mission-images:${missionId}`, () => missionImages(missionId), !!m);
    const orderProof = useLoad(`mission-order-images:${missionId}:${m?.orderIds.join(',') ?? ''}`, () => missionOrderImages(m!, true), !!m?.orderIds.length);
    const [selected, setSelected] = useState<HistoryEvent | null>(null);
    const [ordersOpen, setOrdersOpen] = useState(false);
    useEffect(() => { setOrdersOpen(false); }, [missionId]);
    const uses = m ? missionLegUses(m, battery.data?.items ?? []) : [], events = combineProof([...(proof.data?.items ?? []).filter(e => canonical(text(e.details, 'stage')) !== 'CUSTOMER_PICKUP_CONFIRMED'), ...(orderProof.data?.items ?? [])]);
    const displayEvents = events.map(e => m && e.stage === 'Package loaded' && e.hub !== m.origin && e.hub && e.order && m.orderIds.includes(e.order) && e.order !== text(m.raw, 'order_id', 'orderId') ? { ...e, stage: 'Bundled package loaded' } : e);
    const timeline = m ? missionHubTimeline(events, m) : [];
    const checkoutNames = uses.map(l => checkoutTechnician(l, events, users.name));
    const checkoutCount = checkoutNames.length && checkoutNames.every(n => n !== '—') ? new Set(checkoutNames).size : '—';
    const returnTo = loc.pathname + loc.search;
    useEffect(() => { if (m && new URLSearchParams(loc.search).get('section') === 'battery') document.getElementById('ah-battery-history')?.scrollIntoView({ block: 'start' }); }, [m?.id, loc.search]);
    return <HistoryShell title="Mission Details" back={back} refresh={() => { q.reload(); checkpoints.reload(); battery.reload(); proof.reload(); orderProof.reload(); incidents.reload(); users.reload(); }}><LoadState {...q} label="Loading mission details…" />{m && <>
        <OperatorPanel title={m.id} action={<div className="ah-actions"><Badge value={m.status} /><ReplayAction mission={m} back={returnTo} /></div>}><Facts values={[["Drone", assetLink('drones', m.drone)], ["Delivery orders", <span className="ah-order-count">{m.orderIds.length || '—'}{m.orderIds.length > 0 && <button type="button" className="text-button" aria-haspopup="dialog" onClick={() => setOrdersOpen(true)}>View orders</button>}</span>], ["Flight legs", new Set(uses.map(l => l.leg || l.sequence).filter(Boolean)).size || '—'], ["Batteries used", new Set(uses.map(l => l.battery).filter(Boolean)).size || '—'], ["Departure", dateText(m.departed)], ["Arrival", dateText(m.arrived)], ["Actual duration", flightDuration(m)], ["Total distance", <FlightDistance mission={m} />], ["Energy consumed", metric(m.raw, 'Wh', 'energy_wh')], ["Flight ID", m.flightId], ["Payload", metric(m.raw, 'kg', 'payload_weight_kg', 'payload_weight', 'total_payload_kg')], ["Check-out technicians", checkoutCount]]} /><RouteLine mission={m} uses={uses} name={name} checkpoints={checkpoints.data} /></OperatorPanel>
        <div id="ah-battery-history"><OperatorPanel title="Battery History by Leg"><LoadState {...battery} label="Loading battery history…" /><Partial partial={battery.data?.partial} /><LoadState {...users} label="Loading technician names…" /><LoadState {...proof} label="Loading check-out evidence…" /><HistoryTable<BatteryUse> headers={['Leg', 'Time', 'Route', 'Battery ID', 'Start', 'Check-out technician']} items={uses} empty="No recorded battery history found." render={(l, i) => <TableRow key={`${l.leg}:${l.at}:${i}`}><TableCell>{l.sequence ?? (l.leg || '—')}</TableCell><TableCell>{dateText(l.at || l.departed)}</TableCell><TableCell>{l.fromName || name(l.from)} → {l.toName || name(l.to)}</TableCell><TableCell>{assetLink('batteries', l.battery)}</TableCell><TableCell><span title={l.actualStartPct === undefined ? 'No recorded takeoff battery percentage for this leg' : 'Battery charge recorded at the start of this leg'}>{pct(l.actualStartPct)}</span></TableCell><TableCell><span title="Technician recorded at the departure hub check-out; not the arrival technician">{checkoutNames[i]}</span></TableCell></TableRow>} /></OperatorPanel></div>
        <OperatorPanel title="Hub Operations"><LoadState {...checkpoints} /><LoadState {...proof} label="Loading mission evidence…" /><LoadState {...orderProof} label="Loading order evidence…" /><Partial partial={proof.data?.partial || orderProof.data?.partial} /><HubOperations missionTimeline items={timeline} uses={uses} checkpoints={checkpoints.data} name={name} actor={users.name} onSelect={setSelected} origin={m.origin} destination={m.destination} /></OperatorPanel>
        <OperatorPanel title="Related Incidents"><LoadState {...incidents} />{incidents.data && (incidents.data.length ? incidents.data.map((r, i) => <div className="ah-event" key={text(r, 'id', 'incident_id') || i}><span>{dateText(text(r, 'detected_at', 'created_at', 'reported_at'))}</span><div><strong>{text(r, 'id', 'incident_id') || 'Incident'}</strong><small>{adminDisplayText(text(r, 'description', 'message'))}</small></div><Badge value={text(r, 'status')} /></div>) : <p className="ah-empty">No related incidents recorded.</p>)}</OperatorPanel>{m.drone && <OperatorPanel title="Related maintenance"><Link className="button button-secondary" to={`${paths.maintenance}?${new URLSearchParams({ drone: m.drone, mission: m.id })}`} state={{ back: returnTo }}>View work orders</Link></OperatorPanel>}
        {ordersOpen && m.orderIds.length > 0 && <MissionOrdersDialog key={m.id} mission={m} missionEvents={displayEvents.filter(e => canonical(text(e.details, 'stage')) !== 'CUSTOMER_PICKUP_CONFIRMED')} onClose={() => setOrdersOpen(false)} />}
    </>}<EvidenceViewer event={selected} onClose={() => setSelected(null)} /></HistoryShell>;
}
function metric(r: RecordData, unit: string, ...keys: string[]) { const v = text(r, ...keys); return v ? `${v} ${unit}` : '—'; }
/** Elapsed physical-flight interval is explicitly distinguished from a BE total. */
function flightDuration(m: HistoryMission) {
    const actual = number(m.raw, 'duration_minutes');
    if (actual !== undefined) return `${actual} min`;
    const elapsed = (Date.parse(m.arrived) - Date.parse(m.departed)) / 60000;
    return Number.isFinite(elapsed) && elapsed > 0 ? <span title="Elapsed time between recorded departure and arrival; includes any stops in this interval">{Number(elapsed.toFixed(2))} min (elapsed)</span> : '—';
}
function FlightDistance({ mission: m }: { mission: HistoryMission }) {
    const actual = number(m.raw, 'actual_distance_km');
    const hasActual = actual !== undefined && actual >= 0;
    const gps = useLoad(`detail-gps-distance:${m.id}:${m.flightId || ''}:${m.arrived}`, async () => {
        // Flight detail can contain a small sample of telemetry_logs. Prefer the
        // full recording; use the embedded sample only if it cannot be read.
        const embedded = Array.isArray(m.raw.telemetry_logs) ? m.raw.telemetry_logs : [];
        try {
            const points = await fetchFlightTelemetry(m.id);
            const distance = recordedDistance(points.map(p => p.raw));
            if (distance) return distance;
        } catch { /* Fall back to recorded samples, not the scheduled route. */ }
        return recordedDistance(embedded, true);
    }, !hasActual && isHistory(m));
    if (hasActual) return <>{actual} km</>;
    if (gps.loading && isHistory(m)) return <>Loading…</>;
    if (gps.data) return <span title={gps.data.estimated ? 'Estimated from recorded GPS samples; unrecorded movement is unknown. This is not the planned route distance.' : 'Sum of recorded GPS segments; accuracy depends on telemetry coverage.'}>{gps.data.km.toFixed(2)} km ({gps.data.estimated ? 'GPS est.' : 'GPS'})</span>;
    return <span title="No actual distance or at least two valid GPS fixes available">—</span>;
}
export function AdminPackageHistoryPage() {
    const filters = useHistoryFilters(), { p } = filters, f = useTableFilters(), loc = useLocation(), back = useBack(''), { hubs, name } = useHubs();
    const q = useLoad('package-history-v2', packageIndex);
    const status = (r: RecordData) => adminDisplayText(text(r, 'order_status', 'status'));
    const hub = (r: RecordData, side: 'origin' | 'destination') => text(r, `${side}_hub_name`) || name(text(r, `${side}_hub_id`));
    const at = (r: RecordData) => text(r, 'created_at');
    const items = sortDate((q.data?.items ?? []).filter(r => matches(p, 'mission', text(r, 'mission_id')) && matches(p, 'drone', text(r, 'drone_id')) && (!p.get('hub') || [text(r, 'origin_hub_id'), text(r, 'destination_hub_id'), ...(Array.isArray(r.proof_images) ? r.proof_images.map(e => text(record(e), 'hub_id')) : [])].includes(p.get('hub')!)) && f.match([text(r, 'order_id'), text(r, 'mission_id'), text(r, 'drone_id'), hub(r, 'origin'), hub(r, 'destination')], at(r), status(r))), at);
    const statuses = [...new Set((q.data?.items ?? []).map(status))];
    return <HistoryShell title="Package Handling" back={back || undefined} refresh={q.reload}><ScopeFilters filters={filters} /><LoadState {...q} label="Loading handling records…" /><Partial partial={q.data?.partial} />{q.data && <HistoryTable<RecordData> headers={['No.', 'Order ID', 'Mission ID', 'Origin', 'Destination', 'Payload', 'Order status', 'Action']} items={items} filterKey={loc.search + f.search + f.status + f.from + f.to} toolbar={<HistoryToolbar f={f} count={items.length} statuses={statuses} statusLabel="Order status" placeholder="Search order or mission…" extra={<AdminSelect aria-label="Hub" value={p.get('hub') ?? ''} onChange={e => filters.set('hub', e.target.value)}><option value="">All hubs</option>{hubs.map(h => <option key={h.id} value={String(h.id)}>{h.name}</option>)}</AdminSelect>} />} render={(r, i) => { const id = text(r, 'order_id'), mission = text(r, 'mission_id'), link = detailPath('packages', id) + (mission ? `?${new URLSearchParams({ mission })}` : ''); return <TableRow key={id}><TableCell>{i + 1}</TableCell><TableCell><Link className="ah-id" to={link} state={{ back: loc.pathname + loc.search }}>{id}</Link></TableCell><TableCell>{mission ? <Link className="ah-id" to={detailPath('missions', mission)} state={{ back: loc.pathname + loc.search }}>{mission}</Link> : '—'}</TableCell><TableCell>{hub(r, 'origin')}</TableCell><TableCell>{hub(r, 'destination')}</TableCell><TableCell>{metric(r, 'kg', 'payload_kg', 'payload_weight_kg')}</TableCell><TableCell><Badge value={status(r)} /></TableCell><TableCell><Link className="text-button" to={link} state={{ back: loc.pathname + loc.search }}>View</Link></TableCell></TableRow>; }} />}</HistoryShell>;
}
/** Shared order summary: the same fields in Mission Details and legacy Package Details. */
function OrderSummary({ r, milestones, origin, originName, destination, destinationName }: { r: RecordData; milestones: ReturnType<typeof orderMilestones>; origin: string; originName: string; destination: string; destinationName: string }) {
    // Show only contact data supplied by the existing order/history responses.
    // The customer who placed an order is not necessarily its sender.
    const customer = record(r.customer), sender = record(r.sender);
    const recipient = record(r.recipient), receiver = record(r.receiver);
    const contactFacts: [string, string][] = [
        ['Customer name', text(r, 'customer_name') || text(customer, 'full_name', 'name')],
        ['Customer phone', text(r, 'customer_phone') || text(customer, 'phone', 'phone_number')],
        ['Sender name', text(r, 'sender_name') || text(sender, 'full_name', 'name')],
        ['Sender phone', text(r, 'sender_phone') || text(sender, 'phone', 'phone_number')],
        ['Sender email', text(r, 'sender_email') || text(sender, 'email')],
        ['Recipient name', text(r, 'recipient_name', 'receiver_name') || text(recipient, 'full_name', 'name') || text(receiver, 'full_name', 'name')],
        ['Recipient phone', text(r, 'recipient_phone', 'receiver_phone') || text(recipient, 'phone', 'phone_number') || text(receiver, 'phone', 'phone_number')],
        ['Recipient email', text(r, 'recipient_email', 'receiver_email') || text(recipient, 'email') || text(receiver, 'email')],
    ];
    const availableContactFacts = contactFacts.filter(([, value]) => Boolean(value && value !== '—'));
    const packageFacts: [string, string][] = [
        ['Package label', text(r, 'package_label')],
        ['Package type', adminDisplayText(text(r, 'package_type'))],
        ['Payload', metric(r, 'kg', 'payload_kg', 'payload_weight_kg')],
    ];
    const size = text(r, 'package_size');
    if (size) packageFacts.push(['Package size', size]);
    if (typeof r.has_insurance === 'boolean') packageFacts.push(['Insurance', r.has_insurance ? 'Yes' : 'No']);
    return <div className="space-y-4">
        <section>
            <h3 className="mb-3 text-sm font-semibold">Order information</h3>
            <Facts values={[["Delivery mode", adminDisplayText(text(r, 'delivery_mode'))], ["Payment status", adminDisplayText(text(r, 'payment_status'))], ["Created at", dateText(text(r, 'created_at'))]]} />
        </section>
        {availableContactFacts.length > 0 && <section className="border-t border-border pt-4">
            <h3 className="mb-3 text-sm font-semibold">Contact information</h3>
            <Facts values={availableContactFacts} />
        </section>}
        <section className="border-t border-border pt-4">
            <h3 className="mb-3 text-sm font-semibold">Package information</h3>
            <Facts values={packageFacts.filter(([, value]) => Boolean(value && value !== '—'))} />
        </section>
        <section className="border-t border-border pt-4">
            <h3 className="mb-3 text-sm font-semibold">Delivery information</h3>
            <Facts values={[["Origin Hub", assetLink('hubs', origin, originName)], ["Destination Hub", assetLink('hubs', destination, destinationName)], ["Received at origin", dateText(milestones.received)], ["Received at destination", dateText(milestones.destination)], ["Customer pickup", dateText(milestones.pickup)]]} />
        </section>
    </div>;
}


function MissionOrdersDialog({ mission, missionEvents, onClose }: { mission: HistoryMission; missionEvents: HistoryEvent[]; onClose: () => void }) {
    const ids = [...new Set(mission.orderIds)];
    const [chosen, setChosen] = useState(ids[0] ?? '');
    const orderId = ids.includes(chosen) ? chosen : ids[0] ?? '';
    const primary = text(mission.raw, 'order_id', 'orderId');
    const bundled = mission.raw.bundled_order_ids ?? mission.raw.bundledOrderIds;
    const orderRole = (id: string, index: number) => id === primary ? 'Primary order' : Array.isArray(bundled) && bundled.includes(id) ? 'Bundled order' : `Order ${index + 1}`;
    const [evidence, setEvidence] = useState<{ orderId: string; event: HistoryEvent } | null>(null);
    const activeEvidence = evidence?.orderId === orderId ? evidence.event : null;
    return <DialogPrimitive.Root open onOpenChange={open => { if (!open) onClose(); }}>
        <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="ah-evidence-overlay ah-orders-overlay">
                <DialogPrimitive.Content className="admin-dialog-typography ah-evidence-dialog ah-orders-dialog" aria-describedby={undefined}>
                    <header className="ah-orders-head">
                        <div><DialogPrimitive.Title>{activeEvidence ? 'Operation Evidence' : 'Delivery orders'}</DialogPrimitive.Title><small>{mission.id}{activeEvidence ? ` · ${orderId}` : ''}</small></div>
                        <span className="ah-orders-count">{ids.length} {ids.length === 1 ? 'order' : 'orders'}</span>
                    </header>
                    {!activeEvidence && ids.length > 1 && <div className="ah-orders-picker" role="group" aria-label="Select delivery order">
                        {ids.map((id, i) => <button type="button" key={id} aria-pressed={id === orderId} onClick={() => { setChosen(id); setEvidence(null); }}><small>{orderRole(id, i)}</small><strong>{id}</strong></button>)}
                    </div>}
                    <div className="ah-evidence-body ah-orders-body" key={`${orderId}:${activeEvidence ? 'evidence' : 'details'}`}>
                        {activeEvidence ? <EvidenceGallery event={activeEvidence} /> : <MissionOrderContent key={orderId} orderId={orderId} mission={mission} missionEvents={missionEvents} onEvidence={event => setEvidence({ orderId, event })} />}
                    </div>
                    <footer className="ah-orders-footer">
                        {activeEvidence && <ActionButton variant="secondary" onClick={() => setEvidence(null)}><ArrowLeft size={14} />Back</ActionButton>}
                        <ActionButton variant="secondary" onClick={onClose}>Close</ActionButton>
                    </footer>
                </DialogPrimitive.Content>
            </DialogPrimitive.Overlay>
        </DialogPrimitive.Portal>
    </DialogPrimitive.Root>;
}

function MissionOrderContent({ orderId, mission, missionEvents, onEvidence }: { orderId: string; mission: HistoryMission; missionEvents: HistoryEvent[]; onEvidence: (event: HistoryEvent) => void }) {
    const { name } = useHubs(), users = useTechnicians();
    const order = useLoad(`order-detail:${orderId}`, () => getOrderDetail(orderId), !!orderId);
    const history = useLoad(`package-history-record:${orderId}`, () => getPackageHistoryRecord(orderId), !!orderId);
    const proof = useLoad(`order-proof:${orderId}`, () => orderProofHistory(orderId), !!orderId);
    const r = mergePresent(history.data ?? {}, proof.data?.order ?? {}, order.data ?? {});
    r.milestones = mergePresent(record(history.data?.milestones), record(proof.data?.order.milestones), record(order.data?.milestones));
    // Never show another order's evidence, even if it shares the same mission.
    const belongs = (e: HistoryEvent) => e.order === orderId && (!text(e.details, 'order_id') || text(e.details, 'order_id') === orderId);
    const ownEvents = (proof.data?.items ?? []).filter(belongs);
    const items = combineProof([...ownEvents, ...missionEvents.filter(e => e.mission === mission.id && belongs(e))]);
    const milestones = orderMilestones(r, ownEvents);
    const origin = text(r, 'origin_hub_id') || text(record(r.origin_hub), 'id'), destination = text(r, 'destination_hub_id') || text(record(r.destination_hub), 'id');
    const originName = text(record(r.origin_hub), 'name') || text(r, 'origin_hub_name') || name(origin), destinationName = text(record(r.destination_hub), 'name') || text(r, 'destination_hub_name') || name(destination);
    const hasDetails = Boolean(order.data || Object.keys(history.data ?? {}).length || Object.keys(proof.data?.order ?? {}).length);
    return <>
        <div className="ah-orders-summary-head"><strong>{orderId}</strong>{text(r, 'status', 'order_status') && <Badge value={adminDisplayText(text(r, 'status', 'order_status'))} />}</div>
        <LoadState {...order} label="Loading order details…" /><LoadState {...history} label="Loading package history…" />
        {hasDetails && <OrderSummary r={r} milestones={milestones} origin={origin} originName={originName} destination={destination} destinationName={destinationName} />}
        {!hasDetails && !order.loading && !history.loading && !proof.loading && <p className="ah-empty">Order details unavailable.</p>}
        {/* <section className="ah-orders-evidence">
            <h3>Package handling history</h3>
            <LoadState {...proof} label="Loading order evidence…"/><Partial partial={proof.data?.partial}/>
            <LoadState {...users} label="Loading technician names…"/>
            {items.map(e=>{const actor=users.name(text(e.details,'technician_id')||e.actor,text(e.details,'technician_name'));return <div className="ah-orders-event" key={e.id}>
                <div><strong>{e.stage}</strong><small>{[e.hub?name(e.hub):'',dateText(e.at),actor==='—'?'':actor].filter(Boolean).join(' · ')}</small></div>
                {e.photos.length>0||e.checklist!=null?<EvidenceButton event={e} onClick={()=>onEvidence({...e,hub:name(e.hub),actor})}/>:<span className="ah-muted">No evidence</span>}
            </div>;})}
            {!items.length&&!proof.loading&&!proof.error&&<p className="ah-empty">No recorded handling events found.</p>}
        </section> */}
    </>;
}

export function AdminPackageDetailPage() {
    const { orderId = '' } = useParams(), loc = useLocation(), back = useBack(paths.packages), { name } = useHubs(), users = useTechnicians();
    const hint = new URLSearchParams(loc.search).get('mission') || '';
    const order = useLoad(`order-detail:${orderId}`, () => getOrderDetail(orderId), !!orderId), proof = useLoad(`order-proof:${orderId}`, () => orderProofHistory(orderId), !!orderId);
    const history = useLoad(`package-history-record:${orderId}`, () => getPackageHistoryRecord(orderId), !!orderId);
    const lookup = useLoad(`order-missions-index:${orderId}`, () => findOrderMissionIds(orderId), !!orderId);
    const r = mergePresent(history.data ?? {}, proof.data?.order ?? {}, order.data ?? {}), rawEvents = proof.data?.items.filter(e => e.order === orderId) ?? [];
    r.milestones = mergePresent(record(history.data?.milestones), record(proof.data?.order.milestones), record(order.data?.milestones));
    const milestones = orderMilestones(r, rawEvents);
    const ids = [...new Set([...orderMissionIds(r, rawEvents, hint), ...(lookup.data ?? [])])].sort();
    const missions = useLoad(`order-missions:${orderId}:${ids.join(',')}`, () => orderMissions(ids, orderId), ids.length > 0);
    const verified = missions.data?.items.map(m => m.id).sort() ?? [];
    const evidence = useLoad(`order-mission-evidence:${orderId}:${verified.join(',')}`, () => orderMissionImages(verified, orderId), verified.length > 0);
    const [selected, setSelected] = useState<HistoryEvent | null>(null), items = combineProof([...rawEvents, ...(evidence.data?.items ?? [])]).map(e => { const m = missions.data?.items.find(m => m.id === e.mission); return m && canonical(text(e.details, 'stage')) === 'PACKAGE_LOADED_TO_DRONE' && e.hub && e.hub !== m.origin && e.order !== text(m.raw, 'order_id', 'orderId') ? { ...e, stage: 'Bundled package loaded' } : e; });
    const origin = text(r, 'origin_hub_id') || text(record(r.origin_hub), 'id'), destination = text(r, 'destination_hub_id') || text(record(r.destination_hub), 'id');
    const originName = text(record(r.origin_hub), 'name') || text(r, 'origin_hub_name') || name(origin), destinationName = text(record(r.destination_hub), 'name') || text(r, 'destination_hub_name') || name(destination);
    const returnTo = loc.pathname + loc.search;
    return <HistoryShell title="Package Details" back={back} refresh={() => { order.reload(); proof.reload(); history.reload(); lookup.reload(); missions.reload(); evidence.reload(); users.reload(); }}>
        <OperatorPanel title={orderId} action={text(r, 'status', 'order_status') ? <Badge value={adminDisplayText(text(r, 'status', 'order_status'))} /> : undefined}>
            <LoadState {...order} label="Loading order details…" />
            <LoadState {...history} label="Loading package history…" />
            {(order.data || proof.data?.order || history.data) && <OrderSummary r={r} milestones={milestones} origin={origin} originName={originName} destination={destination} destinationName={destinationName} />}
        </OperatorPanel>
        <OperatorPanel title="Mission & Flight Information"><LoadState {...lookup} label="Finding related missions…" /><LoadState {...missions} label="Loading mission and flight details…" /><Partial partial={missions.data?.partial} />{missions.data?.items.map(m => <div className="ah-package-mission" key={m.id}><div className="ah-package-mission-head"><Link className="ah-id" to={detailPath('missions', m.id)} state={{ back: returnTo }}>{m.id}</Link><div className="ah-actions"><Badge value={m.status} /><Link className="text-button" to={detailPath('missions', m.id)} state={{ back: returnTo }}>View mission</Link><ReplayAction mission={m} back={returnTo} /></div></div><Facts values={[["Flight ID", m.flightId], ["Drone", assetLink('drones', m.drone)], ["Route", m.route || `${name(m.origin)} → ${name(m.destination)}`], ["Departure", dateText(m.departed)], ["Arrival", dateText(m.arrived)], ["Actual duration", flightDuration(m)], ["Total distance", <FlightDistance mission={m} />], ["Energy consumed", metric(m.raw, 'Wh', 'energy_wh')], ["Flight legs", m.legs.length || '—'], ["Orders in mission", m.orderIds.length || '—']]} /><RouteLine mission={m} uses={[]} name={name} /></div>)}{!lookup.loading && !missions.loading && !ids.length && <div className="ah-empty">No linked missions found.</div>}</OperatorPanel>
        <OperatorPanel title="Package Handling History"><LoadState {...proof} label="Loading order evidence…" /><LoadState {...evidence} label="Loading mission evidence…" /><Partial partial={proof.data?.partial || evidence.data?.partial} /><LoadState {...users} label="Loading technician names…" />{items.length > 0 || (!proof.loading && !evidence.loading) ? <HubOperations items={items} name={name} actor={users.name} onSelect={setSelected} origin={origin} destination={destination} /> : null}</OperatorPanel>
        <EvidenceViewer event={selected} onClose={() => setSelected(null)} />
    </HistoryShell>;
}
export function AdminMaintenancePage() {
    const filters = useHistoryFilters(), { p } = filters, f = useTableFilters();
    const { hubs, name } = useHubs(), loc = useLocation(), back = useBack(''), drone = p.get('drone') ?? '';
    const q = useLoad(`fleet-work-orders:${drone}`, () => fleetWorkOrders(drone)), technicians = useTechnicians();
    const drones = useLoad('history-drone-options', historyDrones), alerts = useLoad(`fleet-alerts:${drone}`, () => fleetAlerts(drone));
    const linked = new Map<string, RecordData>(); for (const r of [...(alerts.data?.items ?? [])].reverse()) { const id = text(r, 'work_order_id'); if (id) linked.set(id, r); }
    const enriched = (q.data?.items ?? []).map(w => enrichWork(w, linked.get(w.id)));
    const createdAt = (w: HistoryWork) => validTime(text(w.raw, 'created_at'));
    const items = sortDate(enriched.filter(w => matches(p, 'hub', w.hub) && matches(p, 'mission', text(w.raw, 'mission_id')) && f.match([w.id, w.code, w.drone, w.issue, w.source, w.technician, name(w.hub)], createdAt(w), w.status)), createdAt);
    const incomplete = q.data?.partial || q.loading;
    return <HistoryShell title="Maintenance" back={back || undefined} refresh={() => { q.reload(); alerts.reload(); drones.reload(); }}>
        <HistoryTabs entries={maintenanceTabs} active={paths.maintenance} />
        <ScopeFilters filters={filters} />
        <LoadState {...q} label="Loading work orders…" /><LoadState {...alerts} label="Loading related alerts…" />
        {q.data && <>
            <Partial partial={q.data.partial || alerts.data?.partial || !!alerts.error} />
            <HistoryTable<HistoryWork>
                className="ah-work-orders-table"
                headers={['No.', 'Work Order', 'Drone', 'Hub', 'Source', 'Technician', 'Created at', 'Completed at', 'Work order status', 'Action']}
                items={items} filterKey={loc.search + f.search + f.status + f.from + f.to}
                empty={q.loading ? 'Loading work orders…' : incomplete ? 'No matching work orders in the loaded records.' : 'No work orders found.'}
                toolbar={<HistoryToolbar f={f} count={items.length} statuses={[...new Set<string>(q.data.items.map(w => w.status).filter(Boolean))]} statusLabel="Work order status" dateLabel="Created date range" placeholder="Search work order or drone…" extra={<>
                    <AdminSelect aria-label="Drone" value={drone} onChange={e => filters.set('drone', e.target.value)}><option value="">All drones</option>{drones.data?.map(d => <option key={d.id} value={d.id}>{d.id}</option>)}</AdminSelect>
                    <AdminSelect aria-label="Hub" value={p.get('hub') ?? ''} onChange={e => filters.set('hub', e.target.value)}><option value="">All hubs</option>{hubs.map(h => <option key={h.id} value={String(h.id)}>{h.name}</option>)}</AdminSelect>
                </>} />}
                render={(w, i) => <TableRow key={`${w.drone}:${w.id}`}><TableCell>{i + 1}</TableCell><TableCell><Link className="ah-id" to={detailPath('maintenance', w.id)} state={{ back: loc.pathname + loc.search }}>{w.code}</Link></TableCell><TableCell>{assetLink('drones', w.drone)}</TableCell><TableCell>{text(w.raw, 'hub_name') || name(w.hub)}</TableCell><TableCell>{w.source || '—'}</TableCell><TableCell>{technicians.name(text(w.raw, 'technician_id', 'assigned_to'), text(w.raw, 'technician_name', 'assigned_technician_name'))}</TableCell><TableCell>{dateText(createdAt(w))}</TableCell><TableCell>{dateText(text(w.raw, 'completed_at', 'resolved_at'))}</TableCell><TableCell><Badge value={w.status} /></TableCell><TableCell><Link className="text-button" to={detailPath('maintenance', w.id)} state={{ back: loc.pathname + loc.search }}>View</Link></TableCell></TableRow>} />
        </>}
    </HistoryShell>;
}
export function AdminMaintenanceDuePage() { const filters = useHistoryFilters(), { p } = filters, f = useTableFilters(), back = useBack(''), loc = useLocation(), { name } = useHubs(), q = useLoad('maintenance-due', maintenanceDue), alerts = useLoad(`maintenance-alert-history:${p.get('drone') ?? ''}`, () => fleetAlerts(p.get('drone') ?? '')); const alertItems = (alerts.data?.items ?? []).filter(r => { return matches(p, 'drone', text(r, 'drone_id')) && matches(p, 'hub', text(r, 'hub_id')) && matches(p, 'mission', text(r, 'mission_id')) && f.match([text(r, 'id', 'alert_id'), text(r, 'title'), text(r, 'source'), text(r, 'drone_id')], text(r, 'created_at'), text(r, 'status')); }); const items = (q.data ?? []).filter(r => matches(p, 'drone', text(r, 'drone_id', 'id')) && matches(p, 'hub', text(r, 'hub_id', 'current_hub_id')) && f.match([text(r, 'drone_id', 'id'), text(r, 'model')], text(r, 'next_maintenance_at', 'next_maintenance'))); return <HistoryShell title="Maintenance" back={back || undefined} refresh={() => { q.reload(); alerts.reload(); }}><HistoryTabs entries={maintenanceTabs} active={paths.alerts} /><ScopeFilters filters={filters} /><OperatorPanel title="Recorded maintenance alerts"><LoadState {...alerts} /><Partial partial={alerts.data?.partial} />{alerts.data && <HistoryTable<RecordData> headers={['Alert', 'Source', 'Drone', 'Hub', 'Recorded at', 'Alert status', 'Action']} items={alertItems} empty="No maintenance alerts recorded." filterKey={loc.search + f.search + f.status + f.from + f.to} toolbar={<HistoryToolbar f={f} count={alertItems.length} statuses={[...new Set(alerts.data.items.map(r => text(r, 'status')).filter(Boolean))]} statusLabel="Alert status" placeholder="Search alert or drone…" />} render={r => { const d = text(r, 'drone_id'), w = text(r, 'work_order_id'); return <TableRow key={text(r, 'id', 'alert_id')}><TableCell>{text(r, 'id', 'alert_id') || '—'}</TableCell><TableCell>{text(r, 'source') || '—'}</TableCell><TableCell>{assetLink('drones', d)}</TableCell><TableCell>{name(text(r, 'hub_id'))}</TableCell><TableCell>{dateText(text(r, 'created_at'))}</TableCell><TableCell><Badge value={text(r, 'status')} /></TableCell><TableCell>{w ? <Link className="text-button" to={detailPath('maintenance', w)} state={{ back: loc.pathname + loc.search }}>View work order</Link> : d ? <Link className="text-button" to={`${paths.maintenance}?${new URLSearchParams({ drone: d })}`}>Work orders</Link> : '—'}</TableCell></TableRow>; }} />}</OperatorPanel><OperatorPanel title="Scheduled maintenance due"><LoadState {...q} label="Loading maintenance schedule…" /></OperatorPanel>{q.data && <HistoryTable<RecordData> headers={['Drone', 'Hub', 'Next maintenance', 'Schedule status', 'Action']} items={items} empty="No scheduled maintenance alerts found." filterKey={loc.search + f.search + f.from + f.to} toolbar={<HistoryToolbar f={f} count={items.length} placeholder="Search drone…" />} render={(r, i) => { const id = text(r, 'drone_id', 'id'); return <TableRow key={id || i}><TableCell>{assetLink('drones', id)}</TableCell><TableCell>{name(text(r, 'hub_id', 'current_hub_id'))}</TableCell><TableCell>{dateText(text(r, 'next_maintenance_at', 'next_maintenance'))}</TableCell><TableCell><Badge value={text(r, 'schedule_status', 'maintenance_status', 'status')} /></TableCell><TableCell>{id ? <Link className="text-button" to={`${paths.maintenance}?${new URLSearchParams({ drone: id })}`} state={{ back: loc.pathname + loc.search }}>Work orders</Link> : '—'}</TableCell></TableRow>; }} />}</HistoryShell>; }
export function AdminWorkOrderDetailPage() {
    const { workOrderId = '' } = useParams(), loc = useLocation(), back = useBack(paths.maintenance), { name } = useHubs(), q = useLoad(`work-detail:${workOrderId}`, () => workDetail(workOrderId), !!workOrderId), recordedEvidence = useLoad(`work-evidence:${workOrderId}`, () => workEvidenceHistory(workOrderId), !!workOrderId), [selected, setSelected] = useState<HistoryEvent | null>(null), w = q.data, r = w?.raw ?? {};
    const technicians = useTechnicians();
    const mission = text(r, 'mission_id'), incident = text(r, 'incident_id'), related = record(r.incident ?? r.related_incident);
    const audit = recordedEvidence.data?.audit ?? {};
    const replacementParts = workOrderReplacementParts(r, audit);
    // Use only a battery explicitly linked to this Work Order by the existing API.
    const testBatteryId = text(r, 'test_battery_id', 'battery_id');
    const hubLabel = text(r, 'hub_name') || name(w?.hub || text(audit, 'hub_id'));
    const actorId = text(r, 'technician_id', 'assigned_to'), actorName = text(r, 'technician_name', 'assigned_technician_name');
    const allEvidence = combineWorkEvidence(recordedEvidence.data?.items ?? [], w ? workEvidenceFromRecord(w.id, r) : []).map(e => ({
        ...e, workOrder: w?.code || e.workOrder, mission: e.mission || mission,
        hub: e.hub && e.hub !== w?.hub ? name(e.hub) : hubLabel,
        actor: technicians.name(text(e.details, 'technician_id') || e.actor || actorId, text(e.details, 'technician_name') || (!e.actor || e.actor === actorName ? actorName : ''))
    }));
    const firstPhoto = allEvidence[0];
    const hasChecklist = (value: unknown) => Array.isArray(value) ? value.length > 0 : Object.keys(record(value)).length > 0;
    const inspection = [audit.inspection_items, r.inspection_items_json, r.inspection_items, r.checklist, r.inspection_checklist].find(hasChecklist);
    const description = splitIncidentDescription(adminDisplayText(text(related, 'description', 'message')));
    return <HistoryShell title="Work Order Details" back={back} refresh={() => { q.reload(); recordedEvidence.reload(); }}>
        <LoadState {...q} label="Loading work order…" />
        <Partial partial={w?.supplementalIncomplete} />
        {w && <>
            <OperatorPanel title={w.code} action={<div className="ah-work-order-actions">
                {firstPhoto && <EvidenceButton event={firstPhoto} label="View" onClick={() => setSelected(firstPhoto)} />}
                <Badge value={w.status} />
            </div>}>
                <Facts values={[["Drone", assetLink('drones', w.drone)], ["Hub", w.hub ? assetLink('hubs', w.hub, hubLabel) : hubLabel], ["Technician", technicians.name(actorId, actorName)], ["Source", w.source], ["Created at", dateText(text(r, 'created_at'))], ["Completed at", dateText(text(r, 'completed_at', 'resolved_at'))], ["Test battery", assetLink('batteries', testBatteryId)]]} />
                {recordedEvidence.loading && !firstPhoto && <p className="ah-muted ah-work-order-evidence-state">Loading maintenance photos…</p>}
                {recordedEvidence.error && <div className="ah-message ah-work-order-evidence-state" role="status">{firstPhoto ? 'Full maintenance audit trail unavailable. Showing recorded Work Order photos.' : 'Maintenance photos unavailable.'} <button type="button" className="text-button" onClick={recordedEvidence.reload}>Retry</button></div>}
                {!recordedEvidence.loading && !recordedEvidence.error && !firstPhoto && <p className="ah-muted ah-work-order-evidence-state">No maintenance photos recorded.</p>}
                <Partial partial={recordedEvidence.data?.partial} />
            </OperatorPanel>
            {(incident || text(related, 'id', 'incident_id') || canonical(w.source) === 'INCIDENT' || mission) && <OperatorPanel title="Related Incident">
                <Facts values={[["Incident ID", incident || text(related, 'id', 'incident_id')], ["Maintenance alert", text(r, 'alert_id', 'maintenance_alert_id')], ["Mission", mission ? <Link className="ah-id" to={detailPath('missions', mission)} state={{ back: loc.pathname + loc.search }}>{mission}</Link> : '—']]} />
                <div className={`ah-work-incident-description${description.checklist ? ' ah-work-incident-split' : ''}`}>
                    <div><div className="ah-muted">Description</div><p className="ah-text">{description.details || '—'}</p></div>
                    {description.checklist && <div className="ah-work-incident-checklist"><div className="ah-muted">Inspection Checklist</div><ul>{description.checklist.split('\n').filter(line => line.trim()).map((line, i) => <li key={i}>{line}</li>)}</ul></div>}
                </div>
            </OperatorPanel>}
            <OperatorPanel title="Inspection"><Checklist value={inspection} />{!inspection && <p className="ah-muted">No inspection checklist recorded.</p>}</OperatorPanel>
            <OperatorPanel title="Diagnosis & Corrective Action"><div className="ah-detail-grid">{[['Reported issue', w.issue], ['Diagnosis', text(r, 'diagnosis')], ['Corrective action', text(r, 'action_taken', 'corrective_action')], ['Resulting drone status', text(r, 'resulting_drone_status', 'resulting_status', 'drone_status_after')]].map(([label, value]) => <div key={label}><h3>{label}</h3><p className="ah-text">{adminDisplayText(value)}</p></div>)}</div></OperatorPanel>
            <OperatorPanel title="Replacement Parts">
                {replacementParts.source === 'corrective-action' && <p className="ah-muted">Reported in corrective action. Linked inventory records are not available in this response.</p>}
                {replacementParts.items.length ? replacementParts.items.map((part, i) => <div className="ah-event" key={i}><span className="ah-muted">Part</span><strong>{part.name}</strong><span>Quantity: {part.quantity}</span></div>) : <p className="ah-empty">{recordedEvidence.loading ? 'Loading replacement part records…' : 'No replacement part details available.'}</p>}
            </OperatorPanel>
        </>}
        <EvidenceViewer event={selected} events={allEvidence} onClose={() => setSelected(null)} />
    </HistoryShell>;
}
