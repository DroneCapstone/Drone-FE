import { droneActivationError, isRetiredDrone } from '../../utils/adminRetirementGuards';
import { useTestAssignments } from '../../utils/adminWorkOrderAssignment';
import { validBatteryChargeLevel } from '../../utils/adminBatteryCharge';
import { formatAdminDateTime } from '../../utils/adminDateTime';
import { OperatorTable, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../../../operator/components/OperatorTable";
import { useAdminConfirm } from '../../components/AdminConfirmDialog';
import { AdminTablePagination } from '../../components/AdminTablePagination';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { AdminSelect } from '../../components/AdminSelect';
import { OperatorLoadingState } from '../../../operator/components/OperatorLoadingState';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Lock, Pencil } from 'lucide-react';
import { ActionButton } from '../../../../components/ui/ActionButton';
import { Dialog, DialogTitle } from '../../../../components/ui/Dialog';
import { AdminDialogContent as DialogContent } from '../../components/AdminDialogContent';
import { AdminPageShell } from '../../components/AdminPageShell';
import { DetailBadge, DetailCard, DetailRow, MasterFact, detailTabs } from '../../components/drone-detail/DroneDetailUI';
import { adminOperationsApi, adminRequest, apiError, type DroneUpdateApi, type DroneOverviewApi, type WorkOrderApi, type FlightHistoryApi, type HubApi } from '../../api/adminOperationsApi';
import type { DetailTab } from '../../components/drone-detail/droneDetailData';
import '../../components/drone-detail/DroneDetail.css';
import './DroneEditFields.css';

const dateText = formatAdminDateTime;
const adminActive = (value: string) => value.toUpperCase() === 'ACTIVE';
const flying = (value: string) => value.toUpperCase().replace(/[_ ]/g, '') === 'INFLIGHT';
const assignedHubKey = (d: DroneOverviewApi) => String(d.assigned_hub_id ?? d.current_hub_id ?? d.hub_id ?? '');
function hubChangeError(d: DroneOverviewApi): string | null {
  const status = String(d.status ?? '').trim().toUpperCase();
  if (['INFLIGHT', 'FLYING'].includes(status.replace(/[ _-]/g, ''))) {
    return 'Cannot change Hub while the drone is in flight.';
  }
  if (String(d.admin_state ?? '').trim().toUpperCase() !== 'ACTIVE') {
    return 'Only active drones can be reassigned.';
  }
  if (d.installed_battery_id) return 'Remove the installed battery before changing Hub.';
  if (status !== 'AVAILABLE') return 'The drone must be available before changing Hub.';
  return null;
}
const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
// The existing Operator mission-list endpoint includes scheduled missions, unlike flight history.
// Do not use a partial/unknown response as proof that the drone has no reservation.
function missionRows(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const envelope = asRecord(payload);
  for (const key of ['data', 'missions', 'items', 'results']) {
    const value = envelope[key];
    if (!value || typeof value !== 'object') continue;
    const items = missionRows(value);
    const total = envelope.total ?? envelope.total_count;
    if ((total != null && (!Number.isFinite(Number(total)) || Number(total) > items.length)) ||
      envelope.has_more === true || envelope.has_next === true || envelope.next || envelope.next_page) {
      throw new Error('Cannot verify all mission reservations. Hub change is unavailable.');
    }
    return items;
  }
  throw new Error('Cannot verify mission reservations. Hub change is unavailable.');
}
function hasUnresolvedMission(payload: unknown, droneId: string): boolean {
  const terminal = new Set(['COMPLETED', 'MISSION_COMPLETED', 'ARRIVAL_COMPLETED', 'FAILED', 'REJECTED', 'CANCELLED', 'CANCELED']);
  return missionRows(payload).some(item => {
    const row = asRecord(item);
    const status = String(row.status ?? row.mission_status ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (terminal.has(status)) return false;
    const id = row.drone_id ?? row.droneId;
    // Missing assignment metadata on a nonterminal record is not enough to establish safety.
    if (id == null) return !('drone_id' in row || 'droneId' in row);
    return String(id) === droneId;
  });
}
function workOrderStatus(value: string) {
  const key = String(value ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  switch (key) {
    case 'PENDING': return { label: 'Pending', tone: 'warning' as const };
    case 'IN_PROGRESS': return { label: 'In Progress', tone: 'info' as const };
    case 'COMPLETED': return { label: 'Completed', tone: 'success' as const };
    case 'CANCELLED': case 'CANCELED': return { label: 'Cancelled', tone: 'neutral' as const };
    default: return { label: value || '—', tone: 'neutral' as const };
  }
}
function scheduleTone(value?: string) {
  switch (String(value ?? '').trim().toUpperCase()) {
    case 'OVERDUE': return 'danger' as const;
    case 'DUE': return 'warning' as const;
    case 'ACTIVE': return 'success' as const;
    default: return 'neutral' as const;
  }
}

export function DroneDetailPage() {
  const confirmAction = useAdminConfirm();
  const { droneId } = useParams();
  const [params] = useSearchParams();
  const requestedTab = params.get('tab');
  // Legacy ?tab=maintenance links land on the Overview maintenance summary.
  const initialTab: DetailTab = requestedTab === 'orders' || requestedTab === 'flights' ? requestedTab : 'overview';
  const [drone, setDrone] = useState<DroneOverviewApi | null>(null);
  const [hubs, setHubs] = useState<HubApi[]>([]);
  const [tab, setTab] = useState<DetailTab>(initialTab);
  const [orders, setOrders] = useState<WorkOrderApi[]>([]);
  const [flights, setFlights] = useState<FlightHistoryApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [tabLoading, setTabLoading] = useState(false);
  const [tabResult, setTabResult] = useState<{ key: string; ok: boolean } | null>(null);
  const tabKey = `${droneId}:${tab}`;
  const tabPending = tab !== 'overview' && (tabLoading || tabResult?.key !== tabKey);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  // Manual adjustment disabled in Admin; retain the API for other supported workflows.
  // const [adjustingBattery, setAdjustingBattery] = useState(false);
  // const [batteryDraft, setBatteryDraft] = useState({ pct: 100, reason: '' });
  const [installedCharge, setInstalledCharge] = useState<{ snapshot: DroneOverviewApi; level: number | null } | null>(null);
  const [draft, setDraft] = useState({ name: '', hub: '' });
  const directBatteryId = drone?.installed_battery_id?.trim() ?? '';
  const test = useTestAssignments('drone', droneId, Boolean(drone && drone.id === droneId && !directBatteryId && tab === 'overview'), drone);

  async function refresh() {
    if (!droneId) return;
    setLoading(true);
    try {
      const [d, hs] = await Promise.all([adminOperationsApi.drone(droneId), adminOperationsApi.hubs()]);
      setDrone(d); setHubs(hs);
      setDraft({ name: d.name, hub: assignedHubKey(d) });
      setError('');
    } catch (cause) { setError(apiError(cause)); }
    finally { setLoading(false); }
  }
  useEffect(() => { setDrone(null); void refresh(); }, [droneId]);
  useEffect(() => { setTab(initialTab); }, [droneId, initialTab]);
  useEffect(() => {
    setInstalledCharge(null);
    if (!drone || drone.id !== droneId || !drone.installed_battery_id) return;
    const snapshot = drone;
    const batteryId = drone.installed_battery_id;
    let live = true;
    void adminOperationsApi.battery(batteryId).then((battery) => {
      if (!live) return;
      // The requested Battery must be the installed item. If its association is
      // explicitly inconsistent, do not display a potentially unrelated charge.
      const matches = battery.id === batteryId &&
        (battery.drone_id === undefined || String(battery.drone_id ?? '') === snapshot.id);
      setInstalledCharge({ snapshot, level: matches ? validBatteryChargeLevel(battery.charge_level_pct) : null });
    }).catch(() => {
      if (live) setInstalledCharge({ snapshot, level: null });
    });
    return () => { live = false; };
  }, [drone, droneId]);
  useEffect(() => {
    if (!droneId || tab === 'overview') { setTabLoading(false); setTabResult(null); return; }
    let live = true;
    setTabLoading(true); setTabResult(null);
    const req = tab === 'orders' ? adminOperationsApi.droneWorkOrders(droneId) : adminOperationsApi.droneFlights(droneId);
    void req.then((result) => {
      if (!live) return;
      if (tab === 'orders') setOrders(result as WorkOrderApi[]);
      else setFlights(result as FlightHistoryApi);
      setError(''); setTabResult({ key: tabKey, ok: true });
    }).catch((cause: unknown) => { if (live) { setError(apiError(cause)); setTabResult({ key: tabKey, ok: false }); } }).finally(() => { if (live) setTabLoading(false); });
    return () => { live = false; };
  }, [droneId, tab]);

  function openEdit() {
    if (!drone || saving) return;
    setDraft({ name: drone.name, hub: assignedHubKey(drone) });
    setError('');
    setEditing(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!drone || saving) return;
    const name = draft.name.trim();
    if (!name) { setError('Drone name is required.'); return; }
    const hubChanged = draft.hub !== assignedHubKey(drone);
    const nameChanged = name !== drone.name;
    if (!hubChanged && !nameChanged) { setEditing(false); return; }
    setSaving(true); setError('');
    try {
      const update: DroneUpdateApi = {};
      if (nameChanged) update.name = name;
      // Locked model, payload and speed are never sent by this Edit dialog.
      if (hubChanged) {
        const selectedHub = hubs.find(h => String(h.id) === draft.hub);
        const localError = hubChangeError(drone);
        if (localError) throw new Error(localError);
        if (!selectedHub || selectedHub.status?.trim().toUpperCase() !== 'ACTIVE') {
          throw new Error('Select an active Hub.');
        }
        // Validate on Save, then recheck after physical relocation confirmation
        // so a reservation/status change while the confirmation is open is caught.
        const signal = new AbortController().signal;
        async function validateHubChange(original: DroneOverviewApi): Promise<HubApi> {
          const [latest, target] = await Promise.all([
            adminRequest<DroneOverviewApi>(`/admin/fleet/drones/${encodeURIComponent(original.id)}`, { signal }),
            adminRequest<HubApi>(`/admin/system/hubs/${encodeURIComponent(draft.hub)}`, { signal }),
          ]);
          if (latest.id !== original.id || assignedHubKey(latest) !== assignedHubKey(original) ||
            latest.current_hub_id !== original.current_hub_id) {
            throw new Error('Drone assignment has changed. Close and reload the details before editing.');
          }
          const latestError = hubChangeError(latest);
          if (latestError) throw new Error(latestError);
          if (!draft.hub || String(target.id) !== draft.hub || target.status?.trim().toUpperCase() !== 'ACTIVE') {
            throw new Error('Select an active Hub.');
          }
          const missions = await adminRequest<unknown>('/missions/', { signal });
          if (hasUnresolvedMission(missions, original.id)) {
            throw new Error('This drone has an unresolved or scheduled Mission. Hub change is not allowed.');
          }
          return target;
        }
        await validateHubChange(drone);
        if (!(await confirmAction({ title: 'Confirm Hub change', message: `Confirm that ${drone.id} has physically been transferred to ${selectedHub.name}. This updates its recorded current Hub.`, confirmLabel: 'Confirm' }))) return;
        const target = await validateHubChange(drone);
        // The existing PUT contract updates the CURRENT hub, not an independent home-hub field.
        update.current_hub_id = target.id;
      }
      await adminOperationsApi.updateDrone(drone.id, update);
      setEditing(false); setNotice('Drone updated successfully.'); await refresh();
    } catch (cause) { setError(apiError(cause)); }
    finally { setSaving(false); }
  }
  /* Manual battery adjustment disabled in Drone Details.
  async function saveBattery(event: FormEvent) {
    event.preventDefault();
    if (!drone || saving) return;
    if (!Number.isInteger(batteryDraft.pct) || batteryDraft.pct < 0 || batteryDraft.pct > 100) { setError('Battery level must be a whole number from 0 to 100.'); return; }
    setSaving(true); setError('');
    try {
      await adminOperationsApi.setDroneBatteryLevel(drone.id, batteryDraft.pct, batteryDraft.reason);
      setAdjustingBattery(false); setNotice(`Battery level set to ${batteryDraft.pct}%.`); await refresh();
    } catch (cause) { setError(apiError(cause)); }
    finally { setSaving(false); }
  }
  */
  async function toggleActive() {
    if (!drone || saving || loading || drone.id !== droneId) return;
    const activate = !adminActive(drone.admin_state);
    const blocked = droneActivationError(drone.status, drone.admin_state, activate);
    if (blocked) { setError(blocked); return; }
    const label = activate ? 'Activate' : 'Deactivate';
    if (!(await confirmAction({ title: `${label} drone`, message: `Confirm ${label.toLowerCase()} of ${drone.id}?`, confirmLabel: label }))) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const latest = await adminRequest<DroneOverviewApi>(`/admin/fleet/drones/${encodeURIComponent(drone.id)}`, { signal: new AbortController().signal });
      if (latest.id !== drone.id || adminActive(latest.admin_state) !== adminActive(drone.admin_state)) {
        throw new Error('Drone activation status has changed. Reload and review the details.');
      }
      const latestError = droneActivationError(latest.status, latest.admin_state, activate);
      if (latestError) { setDrone(latest); throw new Error(latestError); }
      await adminOperationsApi.setDroneActive(drone.id, activate);
      setNotice('Drone availability updated successfully.'); await refresh();
    } catch (cause) { setError(apiError(cause)); }
    finally { setSaving(false); }
  }

  const hubName = drone?.assigned_hub_name ?? drone?.current_hub_name ?? hubs.find((h) => h.id === (drone?.assigned_hub_id ?? drone?.current_hub_id ?? drone?.hub_id))?.name ?? 'Unassigned';
  // Never reuse a charge from an older drone or installation snapshot.
  const chargeLevel = drone && drone.id === droneId && installedCharge?.snapshot === drone ? installedCharge.level : null;
  const ms = drone?.maintenance_status;
  const flight = drone?.flight_activity;
  const readonlyFact = (label: string, content: ReactNode) => <div className="dd-readonly-field"><span className="dd-readonly-label">{label}</span><div className="dd-readonly-control">{content}</div></div>;
  const renderOrders = (items: WorkOrderApi[]) => (
    <AdminTablePagination totalItems={items.length} filterKey={droneId ?? ''}>{(start, end) => (
      <div className="dd-table-scroll"><OperatorTable className="dd-table dd-work-orders-table admin-pinned-actions">
        <TableHeader><TableRow><TableHead>No.</TableHead><TableHead>Work order</TableHead><TableHead>Issue</TableHead><TableHead>Work order status</TableHead><TableHead>Technician</TableHead><TableHead>Updated</TableHead><TableHead>Action</TableHead></TableRow></TableHeader>
        <TableBody>
          {items.slice(start, end).map((w, i) => {
            const status = workOrderStatus(w.status);
            const rawId = String(w.id ?? '').trim();
            // The existing detail route uses the Work Order primary ID, not its display code.
            const validId = /^\d+$/.test(rawId) && Number(rawId) > 0;
            const path = `/admin/operations/maintenance/${encodeURIComponent(rawId)}`;
            const back = { back: `/admin/network/drones/${encodeURIComponent(droneId ?? '')}?tab=orders` };
            const code = w.work_order_code || rawId || '—';
            return <TableRow key={rawId || `${code}:${start + i}`}>
              <TableCell>{start + i + 1}</TableCell>
              <TableCell>{validId ? <Link className="dd-work-order-id" to={path} state={back}>{code}</Link> : code}</TableCell>
              <TableCell>{w.issue || '—'}</TableCell>
              <TableCell><StatusBadge tone={status.tone}>{status.label}</StatusBadge></TableCell>
              <TableCell>{w.technician_name ?? '—'}</TableCell>
              <TableCell>{dateText(w.updated_at)}</TableCell>
              <TableCell>{validId ? <Link className="text-button dd-action-link" to={path} state={back}>View</Link> : '—'}</TableCell>
            </TableRow>;
          })}
          {items.length === 0 && <TableRow><TableCell colSpan={7}>No work orders found.</TableCell></TableRow>}
        </TableBody>
      </OperatorTable></div>
    )}</AdminTablePagination>
  );

  return <AdminPageShell title={drone?.id ?? droneId ?? 'Drone'} description={drone ? `${drone.model} · ${hubName}` : ''}
    actions={drone && !(isRetiredDrone(drone.status) && !adminActive(drone.admin_state)) ? <ActionButton variant={adminActive(drone.admin_state) ? 'danger' : 'secondary'} disabled={saving || loading || Boolean(droneActivationError(drone.status, drone.admin_state, !adminActive(drone.admin_state)))} onClick={() => void toggleActive()}>{adminActive(drone.admin_state) ? 'Deactivate' : 'Activate'}</ActionButton> : undefined}>
    <Link className="mb-4 inline-flex items-center gap-2 text-sm text-orange-600" to="/admin/network/drones"><ArrowLeft size={15} />Back to Drones</Link>
    <div className="admin-drone-detail">
      {loading && <OperatorLoadingState label="Loading drone details…" compact />}
      {error && !editing && <p role="alert" className="dd-error">{error}</p>}
      {notice && <p role="status" className="dd-notice">{notice}</p>}
      {!loading && drone && <>
        <div className="dd-tabs" role="tablist" aria-label="Drone detail tabs">{detailTabs.map(({ id, label }) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'dd-tab is-active' : 'dd-tab'} onClick={() => setTab(id)}>{label}</button>)}</div>
        {tabPending && <OperatorLoadingState label="Loading details…" compact />}
        {(tab === 'overview' || (!tabPending && tabResult?.ok)) && <div role="tabpanel">
          {tab === 'overview' && <div className="dd-overview">
            <DetailCard title="Drone information" action={<button type="button" className="dd-edit-btn" style={{ boxSizing: 'border-box', width: 'fit-content', minWidth: 0, height: 32, minHeight: 32, padding: '0 10px', whiteSpace: 'nowrap' }} onClick={openEdit}><Pencil size={15} /> Edit</button>}>
              <div className="dd-master-fields-grid">
                {readonlyFact('Drone name', drone.name)}{readonlyFact('Model', drone.model)}
                {readonlyFact('Maximum payload (kg)', drone.payload_capacity_kg)}
                {readonlyFact('Assigned Hub', hubName)}
              </div>
            </DetailCard>
            <div className="dd-grid-two"><DetailCard title="Operational information"><div className="dd-rows">
              <DetailRow label="Operational status">{drone.status}</DetailRow>
              <DetailRow label="Activation status"><DetailBadge tone={adminActive(drone.admin_state) ? 'green' : 'gray'}>{drone.admin_state}</DetailBadge></DetailRow>
              <DetailRow label="Current Hub">{drone.current_hub_name ?? hubName}</DetailRow>
              {/* Manual battery level adjustment is disabled in Drone Details.
            <DetailRow label="Battery level"><span className="inline-flex items-center gap-2">{drone.battery_level_pct == null ? '—' : `${drone.battery_level_pct}%`}
              <button type="button" className="dd-edit-btn" disabled={!drone.installed_battery_id || flying(drone.status)} title={flying(drone.status) ? 'Cannot change battery level while the drone is in flight' : !drone.installed_battery_id ? 'No battery installed' : 'Adjust battery level'} onClick={() => { setBatteryDraft({ pct: drone.battery_level_pct ?? 100, reason: '' }); setError(''); setAdjustingBattery(true); }}><BatteryCharging size={15}/> Adjust</button></span></DetailRow>
            */}
              {directBatteryId ? <DetailRow label="Assigned battery"><Link className="dd-inline-link" to={`/admin/network/batteries/${encodeURIComponent(directBatteryId)}`}>{directBatteryId}</Link></DetailRow> : <DetailRow label="Assigned battery"><div>
                {test.loading && <span className="text-xs text-muted-foreground">Checking work orders…</span>}
                {test.assignments.map(assignment => <div key={assignment.workOrderId}>
                  <Link className="dd-inline-link" to={`/admin/network/batteries/${encodeURIComponent(assignment.batteryId)}`}>{assignment.batteryId}</Link>
                  <div className="text-xs font-normal text-muted-foreground">Test · <Link className="dd-inline-link" to={`/admin/operations/maintenance/${encodeURIComponent(assignment.workOrderId)}`}>WO #{assignment.workOrderId}</Link></div>
                </div>)}
                {test.partial && <div className="text-xs font-normal text-muted-foreground">Work order lookup incomplete</div>}
                {!test.loading && !test.partial && test.assignments.length === 0 && <span>Not assigned</span>}
              </div></DetailRow>}
              {drone.installed_battery_id && <DetailRow label="Charge level (%)">{chargeLevel == null ? '—' : <span className="dd-progress-value">{chargeLevel}%<span className="dd-progress" aria-hidden="true"><span style={{ width: `${chargeLevel}%` }} /></span></span>}</DetailRow>}
            </div></DetailCard>
              <DetailCard title="Maintenance" action={<button type="button" className="dd-action-link" onClick={() => setTab('orders')}>View work orders</button>}>
                <div className="dd-rows">
                  <DetailRow label="Schedule status"><StatusBadge tone={scheduleTone(ms?.schedule_status)}>{ms?.schedule_status ?? '—'}</StatusBadge></DetailRow>
                  <DetailRow label="Last maintenance">{dateText(ms?.last_maintenance)}</DetailRow>
                  <DetailRow label="Open work orders">{ms?.open_work_orders ?? 0}</DetailRow>
                  <DetailRow label="Completed work orders">{ms?.completed_work_orders ?? 0}</DetailRow>
                </div>
              </DetailCard>
            </div>
            <DetailCard title="Flight statistics" action={
              <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-2">
                <Link className="dd-action-link" to={`/admin/operations/missions?drone=${encodeURIComponent(drone.id)}`} state={{ back: `/admin/network/drones/${encodeURIComponent(drone.id)}` }}>Flight history</Link>
                <Link className="dd-action-link" to={`/admin/operations/missions/swaps?drone=${encodeURIComponent(drone.id)}`} state={{ back: `/admin/network/drones/${encodeURIComponent(drone.id)}` }}>Battery history</Link>
              </div>
            }>
              <div className="dd-master-grid">
                <MasterFact label="Last flight">{dateText(flight?.last_flight)}</MasterFact>
                <MasterFact label="Total flights">{flight?.total_flights ?? 0}</MasterFact>
                <MasterFact label="Total flight hours">{flight?.total_flight_hours ?? 0} h</MasterFact>
              </div>
            </DetailCard>
          </div>}
          {tab === 'orders' && <DetailCard title="Work orders">{renderOrders(orders)}</DetailCard>}
          {tab === 'flights' && flights && <DetailCard title="Flight history"><div className="dd-rows"><DetailRow label="Total flights">{flights.total_flights}</DetailRow><DetailRow label="Flight hours">{flights.flight_hours} h</DetailRow></div><div className="dd-table-scroll"><OperatorTable className="dd-table"><TableHeader><TableRow><TableHead>Flight</TableHead><TableHead>Mission</TableHead><TableHead>Route</TableHead><TableHead>Departure</TableHead><TableHead>Flight status</TableHead></TableRow></TableHeader><TableBody>
            {flights.flights.map((f, i) => <TableRow key={f.flight_code ?? f.flight_id ?? f.id ?? i}><TableCell>{f.flight_code ?? f.flight_id ?? f.id ?? '—'}</TableCell><TableCell>{f.mission_id?.trim() ? <Link className="dd-work-order-id" to={`/admin/operations/missions/${encodeURIComponent(f.mission_id.trim())}`} state={{ back: `/admin/network/drones/${encodeURIComponent(droneId ?? '')}?tab=flights` }}>{f.mission_id.trim()}</Link> : '—'}</TableCell><TableCell>{f.route ?? '—'}</TableCell><TableCell>{dateText(f.departure ?? f.departed_at)}</TableCell><TableCell>{f.status ?? '—'}</TableCell></TableRow>)}
            {flights.flights.length === 0 && <TableRow><TableCell colSpan={5}>No flight history.</TableCell></TableRow>}
          </TableBody></OperatorTable></div></DetailCard>}
        </div>}
      </>}
    </div>
    <Dialog open={editing} onOpenChange={(open) => !open && !saving && (setEditing(false), setError(''))}>{drone && editing && <DialogContent><form onSubmit={(event) => void save(event)}>
      <div className="border-b border-border p-5"><DialogTitle className="text-lg font-semibold">Edit Drone</DialogTitle></div>
      <div className="fields two p-5 drone-edit-fields">
        <label><span>Drone name *</span><input required disabled={saving} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
        <label className="drone-edit-locked-field">
          <span>Model</span>
          <div className="drone-edit-locked-control">
            <input readOnly disabled value={drone.model ?? '—'} />
            <Lock className="drone-edit-lock-icon" size={14} aria-hidden="true" />
          </div>
        </label>
        <label className="drone-edit-locked-field">
          <span>Maximum payload (kg)</span>
          <div className="drone-edit-locked-control">
            <input readOnly disabled value={drone.payload_capacity_kg ?? '—'} />
            <Lock className="drone-edit-lock-icon" size={14} aria-hidden="true" />
          </div>
        </label>
        <label className="drone-edit-locked-field">
          <span>Maximum speed (m/s)</span>
          <div className="drone-edit-locked-control">
            <input readOnly disabled value={drone.max_speed ?? '—'} />
            <Lock className="drone-edit-lock-icon" size={14} aria-hidden="true" />
          </div>
        </label>
        <label className="col-span-full"><span>Assigned Hub</span><AdminSelect disabled={saving} value={draft.hub} onChange={(e) => { setDraft({ ...draft, hub: e.target.value }); setError(''); }}><option value="" disabled>Select Hub</option>{hubs.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</AdminSelect>
        </label>
      </div>
      {error && <p className="px-5 text-xs text-red-500" role="alert">{error}</p>}
      <div className="form-actions border-t border-border p-5"><ActionButton variant="secondary" disabled={saving} onClick={() => { setEditing(false); setError(''); }}>Cancel</ActionButton><ActionButton type="submit" disabled={saving || !draft.name.trim()}>{saving ? 'Saving…' : 'Save changes'}</ActionButton></div>
    </form></DialogContent>}</Dialog>
    {/* Manual battery adjustment dialog disabled.
    <Dialog open={adjustingBattery} onOpenChange={(open) => !open && setAdjustingBattery(false)}>{drone && adjustingBattery && <DialogContent><form onSubmit={(event) => void saveBattery(event)}>
      <div className="border-b border-border p-5"><DialogTitle className="text-lg font-semibold">Adjust battery level — {drone.id}</DialogTitle></div>
      <div className="fields p-5">
        <p className="text-sm text-muted-foreground">Current: {drone.battery_level_pct ?? '—'}%. This also updates the installed battery ({drone.installed_battery_id ?? '—'}) and is recorded in the activity log.</p>
        <label><span>New battery level (%)</span><input type="number" min={0} max={100} step={1} required value={batteryDraft.pct} onChange={(e) => setBatteryDraft({ ...batteryDraft, pct: Number(e.target.value) })}/></label>
        <label><span>Reason (optional)</span><input maxLength={255} value={batteryDraft.reason} placeholder="e.g. Post-test discharge, calibration" onChange={(e) => setBatteryDraft({ ...batteryDraft, reason: e.target.value })}/></label>
      </div>
      {error && <p className="px-5 text-xs text-red-500" role="alert">{error}</p>}
      <div className="form-actions border-t border-border p-5"><ActionButton variant="secondary" onClick={() => setAdjustingBattery(false)}>Cancel</ActionButton><ActionButton type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save battery level'}</ActionButton></div>
    </form></DialogContent>}</Dialog>
    */}
  </AdminPageShell>;
}
