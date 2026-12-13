import { statusKey, inUseStatuses, readyStatuses, operationalFilterKey, batteryOperationalStatus, batteryLifecycleStatus } from '../../utils/adminBatteryStatus';
import { validBatteryChargeLevel } from '../../utils/adminBatteryCharge';
import { AdminTablePagination } from '../../components/AdminTablePagination';
import { OperatorTable, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../../../operator/components/OperatorTable";
import { invalidateAdminReads } from '../../api/adminHttp';
import { AdminSelect } from '../../components/AdminSelect';
import { OperatorLoadingState } from '../../../operator/components/OperatorLoadingState';
import { useEffect, useMemo, useState } from 'react';
import { Archive, BatteryCharging, BatteryMedium, CircleCheck, ClipboardCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { AdminSummaryCard } from '../../components/AdminSummaryCard';
import { OperatorPanel } from '../../../operator/components/OperatorPanel';
import { AdminPageShell } from '../../components/AdminPageShell';
import { AdminToolbar } from '../../components/AdminToolbar';
import { adminOperationsApi, apiError, type BatteryApi, type HubApi } from '../../api/adminOperationsApi';

const defaultLifecycleOptions = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
];
const defaultOperationalOptions = [
  { value: 'READY', label: 'Ready' },
  { value: 'IN_USE', label: 'In Use' },
  { value: 'CHARGING', label: 'Charging' },
];

/** BE-provided battery states are normalized for display; no invented charging or retirement state. */
export function BatteriesPage() {
  const [batteries, setBatteries] = useState<BatteryApi[]>([]);
  const [hubs, setHubs] = useState<HubApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [operational, setOperational] = useState('all');
  const [lifecycle, setLifecycle] = useState('all');
  const [hub, setHub] = useState('all');
  async function refresh() {
    setLoading(true);
    try {
      const [bs, hs] = await Promise.all([adminOperationsApi.batteries(), adminOperationsApi.hubs()]);
      // Installed batteries can have no current hub while their drone is in flight.
      const assigned = bs.filter((b) => b.current_hub_id != null || b.drone_id != null || batteryLifecycleStatus(b) === 'Inactive');
      setBatteries([...new Map(assigned.map((b) => [b.id, b])).values()]); setHubs(hs); setError('');
    } catch (cause) { setError(apiError(cause)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  const hubName = (id: number | null | undefined) => hubs.find((h) => h.id === id)?.name ?? '—';
  const operationalOf = batteryOperationalStatus;
  const lifecycleOf = batteryLifecycleStatus;
  const visible = useMemo(() => batteries.filter((b) =>
    `${b.id} ${b.battery_model ?? ''} ${hubName(b.current_hub_id)}`.toLowerCase().includes(query.toLowerCase())
    && (operational === 'all' || operationalFilterKey(operationalOf(b)) === operational)
    && (lifecycle === 'all' || statusKey(lifecycleOf(b)) === lifecycle)
    && (hub === 'all' || (hub === 'no-current-hub' ? b.current_hub_id == null : String(b.current_hub_id ?? '') === hub))
  ), [batteries, hubs, query, operational, lifecycle, hub]);
  // Keep valid operational filters available even when their current count is zero.
  const operationalOptions = new Map(defaultOperationalOptions.map(({ value, label }) => [value, label]));
  for (const battery of batteries) {
    const label = operationalOf(battery);
    const key = operationalFilterKey(label);
    if (label !== '—' && key && !operationalOptions.has(key)) operationalOptions.set(key, label);
  }
  // Include known frontend lifecycle states even with zero matching assigned batteries.
  // Preserve additional states reported by the API without changing battery records.
  const lifecycleOptions = new Map(defaultLifecycleOptions.map(({ value, label }) => [value, label]));
  for (const battery of batteries) {
    const label = lifecycleOf(battery);
    const key = statusKey(label);
    if (label !== '—' && key && !lifecycleOptions.has(key)) lifecycleOptions.set(key, label);
  }
  const isInactive = (b: BatteryApi) => lifecycleOf(b) === 'Inactive';
  const isAssigned = (b: BatteryApi) => b.current_hub_id != null || b.drone_id != null;
  const countOperational = (keys: string[]) => loading || error ? '—' : batteries.filter((b) =>
    lifecycleOf(b) === 'Active' && isAssigned(b) && keys.includes(statusKey(operationalOf(b))),
  ).length;

  return <AdminPageShell title="Batteries" description="Monitor assigned batteries and inactive battery history." actions={<Link className="button button-secondary" to="/admin/replacement/new-batteries">New batteries</Link>}>
    {error && <p role="alert" className="mb-3 text-sm text-red-500">{error} <button className="text-button" type="button" onClick={() => { invalidateAdminReads(); void refresh(); }}>Retry</button></p>}
    {loading && <OperatorLoadingState label="Loading batteries…" />}
    <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      <AdminSummaryCard label="Assigned batteries" value={loading || error ? '—' : batteries.filter(isAssigned).length} note="Assigned to Hubs or drones" icon={BatteryCharging} />
      <AdminSummaryCard label="Ready" value={countOperational(readyStatuses)} note="Ready for use" icon={CircleCheck} />
      <AdminSummaryCard label="In Use" value={countOperational(inUseStatuses)} note="In use or installed" icon={BatteryMedium} />
      <AdminSummaryCard label="Charging" value={countOperational(['CHARGING'])} note="Charging status reported by API" icon={ClipboardCheck} />
      <AdminSummaryCard label="Inactive" value={loading || error ? '—' : batteries.filter(isInactive).length} note="Not available for use" icon={Archive} />
    </div>
    <OperatorPanel className="flush-panel">
      <AdminToolbar searchValue={query} onSearchChange={setQuery} placeholder="Search battery ID, model or Hub…" filters={<>
        <AdminSelect aria-label="Filter batteries by hub" value={hub} onChange={(event) => setHub(event.target.value)}><option value="all">All hubs</option>{hubs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="no-current-hub">No current hub</option></AdminSelect>
        <AdminSelect value={operational} onChange={(event) => setOperational(event.target.value)}><option value="all">All operational statuses</option>{[...operationalOptions].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</AdminSelect>
        <AdminSelect value={lifecycle} onChange={(event) => setLifecycle(event.target.value)}><option value="all">All lifecycle statuses</option>{[...lifecycleOptions].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</AdminSelect>
      </>} meta={`${visible.length} of ${batteries.length} batteries`} />
      <AdminTablePagination totalItems={visible.length} filterKey={JSON.stringify([query, operational, lifecycle, hub])} showPagination={!loading && !error}>{(start, end) => (
        <div className="table-wrap"><OperatorTable className="admin-pinned-actions"><TableHeader><TableRow><TableHead>No.</TableHead><TableHead>Battery</TableHead><TableHead>Hub</TableHead><TableHead>Charge level (%)</TableHead><TableHead>Operational status</TableHead><TableHead>Lifecycle status</TableHead><TableHead>Action</TableHead></TableRow></TableHeader><TableBody>
          {visible.slice(start, end).map((b, index) => {
            const charge = validBatteryChargeLevel(b.charge_level_pct);
            return <TableRow key={b.id}><TableCell>{start + index + 1}</TableCell><TableCell><strong>{b.id}</strong><small>{b.battery_model ?? 'Model unavailable'}</small></TableCell><TableCell>{hubName(b.current_hub_id)}</TableCell>
            <TableCell>{charge == null ? '—' : <div className="battery-cell"><span aria-hidden="true"><i style={{ width: `${charge}%` }} /></span>{charge}%</div>}</TableCell>
            <TableCell><StatusBadge tone={readyStatuses.includes(statusKey(operationalOf(b))) ? 'success' : operationalOf(b) === '—' ? 'neutral' : 'warning'}>{operationalOf(b)}</StatusBadge></TableCell>
            <TableCell><StatusBadge tone={lifecycleOf(b).toUpperCase() === 'ACTIVE' ? 'success' : 'neutral'}>{lifecycleOf(b)}</StatusBadge></TableCell>
            <TableCell><Link className="text-button" to={`/admin/network/batteries/${encodeURIComponent(b.id)}`}>View details</Link></TableCell></TableRow>;
          })}
          {!loading && !error && visible.length === 0 && <TableRow><TableCell colSpan={7}>No batteries found.</TableCell></TableRow>}
        </TableBody></OperatorTable></div>
      )}</AdminTablePagination>
    </OperatorPanel>
  </AdminPageShell>;
}
