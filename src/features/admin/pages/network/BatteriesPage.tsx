import { AdminTablePagination } from '../../components/AdminTablePagination';
import { OperatorTable, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../../../operator/components/OperatorTable";
import { invalidateAdminReads } from '../../api/adminHttp';
import { AdminSelect } from '../../components/AdminSelect';
import { OperatorLoadingState } from '../../../operator/components/OperatorLoadingState';
import { useEffect, useMemo, useState } from 'react';
import { Archive, BatteryCharging, CircleCheck, ClipboardCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { AdminSummaryCard } from '../../components/AdminSummaryCard';
import { OperatorPanel } from '../../../operator/components/OperatorPanel';
import { AdminPageShell } from '../../components/AdminPageShell';
import { AdminToolbar } from '../../components/AdminToolbar';
import { adminOperationsApi, apiError, type BatteryApi, type HubApi } from '../../api/adminOperationsApi';

/** BE-provided battery status is displayed as-is; no invented verification or retirement state. */
export function BatteriesPage() {
  const [batteries, setBatteries] = useState<BatteryApi[]>([]);
  const [hubs, setHubs] = useState<HubApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [operational, setOperational] = useState('all');
  const [lifecycle, setLifecycle] = useState('all');
  async function refresh() {
    setLoading(true);
    try {
      const [bs, hs] = await Promise.all([adminOperationsApi.batteries(), adminOperationsApi.hubs()]);
      setBatteries(bs.filter((b) => b.current_hub_id != null)); setHubs(hs); setError('');
    } catch (cause) { setError(apiError(cause)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  const hubName = (id: number | null | undefined) => hubs.find((h) => h.id === id)?.name ?? '—';
  const operationalOf = (battery: BatteryApi) => battery.available_status ?? (battery.drone_id != null ? 'Installed' : battery.status);
  const lifecycleOf = (battery: BatteryApi) => battery.lifecycle_status ?? battery.status;
  const visible = useMemo(() => batteries.filter((b) =>
    `${b.id} ${b.battery_model ?? ''} ${hubName(b.current_hub_id)}`.toLowerCase().includes(query.toLowerCase())
    && (operational === 'all' || operationalOf(b) === operational)
    && (lifecycle === 'all' || lifecycleOf(b) === lifecycle)
  ), [batteries, hubs, query, operational, lifecycle]);
  const operationalValues = [...new Set(batteries.map(operationalOf))].sort();
  const lifecycleValues = [...new Set(batteries.map(lifecycleOf))].sort();

  return <AdminPageShell title="Batteries" description="Monitor batteries assigned to Hubs and their operational status." actions={<Link className="button button-secondary" to="/admin/replacement/new-batteries">New batteries</Link>}>
    {error && <p role="alert" className="mb-3 text-sm text-red-500">{error} <button className="text-button" type="button" onClick={() => { invalidateAdminReads(); void refresh(); }}>Retry</button></p>}
    {loading && <OperatorLoadingState label="Loading batteries…" />}
    <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <AdminSummaryCard label="Assigned batteries" value={batteries.length} note="Assigned to Hubs" icon={BatteryCharging} />
      <AdminSummaryCard label="Ready" value={batteries.filter((b) => operationalOf(b).toUpperCase() === 'READY').length} note="Ready for use" icon={CircleCheck} />
      <AdminSummaryCard label="Maintenance / charging" value={batteries.filter((b) => ['MAINTENANCE', 'CHARGING'].includes(operationalOf(b).toUpperCase())).length} note="Operational status" icon={ClipboardCheck} />
      <AdminSummaryCard label="Replaced" value={batteries.filter((b) => lifecycleOf(b).toUpperCase() === 'REPLACED').length} note="Retained in system history" icon={Archive} />
    </div>
    <OperatorPanel className="flush-panel">
      <AdminToolbar searchValue={query} onSearchChange={setQuery} placeholder="Search battery ID, model or Hub…" filters={<>
        <AdminSelect value={operational} onChange={(event) => setOperational(event.target.value)}><option value="all">All operational</option>{operationalValues.map((v) => <option key={v}>{v}</option>)}</AdminSelect>
        <AdminSelect value={lifecycle} onChange={(event) => setLifecycle(event.target.value)}><option value="all">All lifecycle</option>{lifecycleValues.map((v) => <option key={v}>{v}</option>)}</AdminSelect>
      </>} meta={`${visible.length} of ${batteries.length} batteries`} />
      <AdminTablePagination totalItems={visible.length} filterKey={JSON.stringify([query, operational, lifecycle])} showPagination={!loading && !error}>{(start, end) => (
<div className="table-wrap"><OperatorTable className="admin-pinned-actions"><TableHeader><TableRow><TableHead>Battery</TableHead><TableHead>Hub</TableHead><TableHead>Operational status</TableHead><TableHead>Lifecycle</TableHead><TableHead>Action</TableHead></TableRow></TableHeader><TableBody>
        {visible.slice(start, end).map((b) => <TableRow key={b.id}><TableCell><strong>{b.id}</strong><small>{b.battery_model ?? 'Model unavailable'}</small></TableCell><TableCell>{hubName(b.current_hub_id)}</TableCell>
          <TableCell><StatusBadge tone={['READY', 'AVAILABLE'].includes(operationalOf(b).toUpperCase()) ? 'success' : 'warning'}>{operationalOf(b)}</StatusBadge></TableCell>
          <TableCell><StatusBadge tone={lifecycleOf(b).toUpperCase() === 'ACTIVE' ? 'success' : 'neutral'}>{lifecycleOf(b)}</StatusBadge></TableCell>
          <TableCell><Link className="text-button" to={`/admin/network/batteries/${encodeURIComponent(b.id)}`}>View details</Link></TableCell></TableRow>)}
        {!loading && !error && visible.length === 0 && <TableRow><TableCell colSpan={5}>No batteries found.</TableCell></TableRow>}
      </TableBody></OperatorTable></div>
)}</AdminTablePagination>
    </OperatorPanel>
  </AdminPageShell>;
}
