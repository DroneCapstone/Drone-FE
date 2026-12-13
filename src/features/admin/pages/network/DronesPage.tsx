import { AdminTablePagination } from '../../components/AdminTablePagination';
import { OperatorTable, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../../../operator/components/OperatorTable";
import { invalidateAdminReads } from '../../api/adminHttp';
import { AdminSelect } from '../../components/AdminSelect';
import { OperatorLoadingState } from '../../../operator/components/OperatorLoadingState';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Archive, CircleCheck, Plane, RadioTower, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { ActionButton } from '../../../../components/ui/ActionButton';
import { Dialog, DialogTitle } from '../../../../components/ui/Dialog';
import { AdminDialogContent as DialogContent } from '../../components/AdminDialogContent';
import { AdminSummaryCard } from '../../components/AdminSummaryCard';
import { OperatorPanel } from '../../../operator/components/OperatorPanel';
import { AdminPageShell } from '../../components/AdminPageShell';
import { AdminToolbar } from '../../components/AdminToolbar';
import { adminOperationsApi, apiError, type DroneApi, type HubApi, type DroneCreateApi } from '../../api/adminOperationsApi';

const statusKey = (status: string) => status.trim().toUpperCase().replace(/[\s-]+/g, '_');

const statusTone = (status: string): 'success' | 'info' | 'warning' | 'neutral' => {
  const key = statusKey(status);
  return key === 'AVAILABLE' ? 'success' : key === 'IN_FLIGHT' ? 'info' : key === 'MAINTENANCE' ? 'warning' : 'neutral';
};

type AddDroneDraft = {
  name: string; model: string; payloadKg: string;
  maxSpeed: string; hubId: string; status: 'Available' | 'Maintenance';
};
const emptyAddDroneDraft: AddDroneDraft = {
  name: '', model: '', payloadKg: '', maxSpeed: '',
  hubId: '', status: 'Available',
};

export function DronesPage() {
  const [drones, setDrones] = useState<DroneApi[]>([]);
  const [hubs, setHubs] = useState<HubApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [active, setActive] = useState('all');
  const [hub, setHub] = useState('all');
  const [adding, setAdding] = useState(false);
  const [addDraft, setAddDraft] = useState<AddDroneDraft>({ ...emptyAddDroneDraft });
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState('');
  const [notice, setNotice] = useState('');

  function openAddDrone() {
    setAddDraft({ ...emptyAddDroneDraft });
    setAddError('');
    setAdding(true);
  }

  async function addDrone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (addSaving) return;
    if (!['Available', 'Maintenance'].includes(addDraft.status)) { setAddError('A new drone cannot be retired.'); return; }
    const model = addDraft.model.trim();
    const payload = Number(addDraft.payloadKg);
    const speed = Number(addDraft.maxSpeed);
    const hubId = addDraft.hubId === '' ? null : Number(addDraft.hubId);
    if (!model || !addDraft.payloadKg.trim() || !Number.isFinite(payload) || payload <= 0 ||
      !addDraft.maxSpeed.trim() || !Number.isFinite(speed) || speed <= 0) {
      setAddError('Model, payload and max speed are required. Payload and speed must be positive.');
      return;
    }
    if (hubId !== null && !hubs.some((item) => item.id === hubId)) {
      setAddError('Select a valid Hub or leave it unassigned.');
      return;
    }
    setAddSaving(true);
    setAddError('');
    try {
      const body: DroneCreateApi = {
        model, payload_capacity_kg: payload,
        max_speed: speed, status: addDraft.status,
        ...(addDraft.name.trim() ? { name: addDraft.name.trim() } : {}),
        ...(hubId !== null ? { current_hub_id: hubId } : {}),
      };
      const created = await adminOperationsApi.createDrone(body);
      setAdding(false);
      setNotice(created?.id ? `Drone ${created.id} added successfully.` : 'Drone added successfully.');
      await refresh();
    } catch (cause) {
      setAddError(apiError(cause));
    } finally {
      setAddSaving(false);
    }
  }

  async function refresh() {
    setLoading(true);
    try {
      const [items, hs] = await Promise.all([adminOperationsApi.drones(), adminOperationsApi.hubs()]);
      // Use the same unfiltered registered fleet for the table and all KPI cards.
      setDrones([...new Map(items.map((item) => [item.id, item])).values()]); setHubs(hs); setError('');
    } catch (cause) { setError(apiError(cause)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  const visible = useMemo(() => drones.filter((d) => {
    const matches = `${d.id} ${d.name} ${d.model}`.toLowerCase().includes(query.toLowerCase());
    return matches && (status === 'all' || statusKey(d.status) === status)
      && (active === 'all' || d.admin_state.toUpperCase() === active)
      && (hub === 'all' || String(d.hub_id ?? '') === hub);
  }), [drones, query, status, active, hub]);
  const countStatus = (key: string) => loading || error ? '—' : drones.filter((d) => statusKey(d.status) === key).length;
  const hubName = (drone: DroneApi) => drone.hub_name ?? hubs.find((item) => item.id === drone.hub_id)?.name ?? 'Not assigned';

  return <AdminPageShell title="Drones" description="Registered physical drones and their administrative availability."
    actions={<ActionButton icon="plus" onClick={openAddDrone}>Add Drone</ActionButton>}>
    {error && <p role="alert" className="mb-3 text-sm text-red-500">{error} <button className="text-button" type="button" onClick={() => { invalidateAdminReads(); void refresh(); }}>Retry</button></p>}
    {loading && <OperatorLoadingState label="Loading drones…" />}
    {notice && <p role="status" className="mb-4 text-sm text-green-600">{notice}</p>}
    <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      <AdminSummaryCard label="Total drones" value={loading || error ? '—' : drones.length} note="All registered drones, including retired" icon={Plane} />
      <AdminSummaryCard label="Available" value={countStatus('AVAILABLE')} note="Before mission eligibility" icon={CircleCheck} />
      <AdminSummaryCard label="Maintenance" value={countStatus('MAINTENANCE')} note="Unavailable for missions" icon={Wrench} />
      <AdminSummaryCard label="In flight" value={countStatus('IN_FLIGHT')} note="Cannot be deactivated" icon={RadioTower} />
      <AdminSummaryCard label="Retired" value={countStatus('RETIRED')} note="Retained in system history" icon={Archive} />
    </div>
    <OperatorPanel className="flush-panel">
      <AdminToolbar searchValue={query} onSearchChange={setQuery} placeholder="Search drone ID, name or model…" filters={<>
        <AdminSelect value={hub} onChange={(event) => setHub(event.target.value)}><option value="all">All hubs</option>{hubs.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</AdminSelect>
        <AdminSelect value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">All operational statuses</option><option value="AVAILABLE">Available</option><option value="MAINTENANCE">Maintenance</option><option value="IN_FLIGHT">In flight</option><option value="RETIRED">Retired</option></AdminSelect>
        <AdminSelect value={active} onChange={(event) => setActive(event.target.value)}><option value="all">All activation statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></AdminSelect>
      </>} meta={`${visible.length} of ${drones.length} drones`} />
      <AdminTablePagination totalItems={visible.length} filterKey={JSON.stringify([query, status, active, hub])} showPagination={!loading && !error}>{(start, end) => (
        <div className="table-wrap"><OperatorTable className="admin-pinned-actions"><TableHeader><TableRow><TableHead>No.</TableHead><TableHead>Drone</TableHead><TableHead>Model</TableHead><TableHead>Hub</TableHead>{/* <TableHead>Battery</TableHead> — charge is managed on Batteries. */}<TableHead>Operational status</TableHead><TableHead>Activation status</TableHead><TableHead>Payload</TableHead><TableHead>Action</TableHead></TableRow></TableHeader><TableBody>
          {visible.slice(start, end).map((d, index) => <TableRow key={d.id}><TableCell>{start + index + 1}</TableCell>
            <TableCell><strong>{d.id}</strong><small>{d.name}</small></TableCell>
            <TableCell><strong>{d.model}</strong></TableCell>
            <TableCell>{hubName(d)}</TableCell>
            {/* <TableCell>{d.battery_level_pct == null ? '—' : <div className="battery-cell"><span><i style={{ width: `${Math.max(0, Math.min(100, d.battery_level_pct))}%` }} /></span>{d.battery_level_pct}%</div>}</TableCell> */}
            <TableCell><StatusBadge tone={statusTone(d.status)}>{d.status}</StatusBadge></TableCell>
            <TableCell><StatusBadge tone={d.admin_state.toUpperCase() === 'ACTIVE' ? 'success' : 'neutral'}>{d.admin_state}</StatusBadge></TableCell>
            <TableCell>{d.payload_capacity_kg} kg</TableCell>
            <TableCell><Link className="text-button" to={`/admin/network/drones/${encodeURIComponent(d.id)}`}>View</Link></TableCell>
          </TableRow>)}
          {!loading && !error && visible.length === 0 && <TableRow><TableCell colSpan={8}>No drones found.</TableCell></TableRow>}
        </TableBody></OperatorTable></div>
      )}</AdminTablePagination>
    </OperatorPanel>
    <Dialog open={adding} onOpenChange={(open) => { if (!open && !addSaving) setAdding(false); }}>
      {adding && <DialogContent>
        <form onSubmit={(event) => void addDrone(event)}>
          <div className="border-b border-border p-5">
            <DialogTitle className="text-lg font-semibold">Add Drone</DialogTitle>
          </div>
          <div className="fields two max-h-[65vh] overflow-y-auto p-5">
            <label><span>Drone name (optional)</span><input value={addDraft.name} onChange={(e) => setAddDraft({ ...addDraft, name: e.target.value })} /></label>
            <label><span>Model *</span><input required value={addDraft.model} onChange={(e) => setAddDraft({ ...addDraft, model: e.target.value })} /></label>
            <label><span>Payload capacity (kg) *</span><input required type="number" min="0.001" step="any" value={addDraft.payloadKg} onChange={(e) => setAddDraft({ ...addDraft, payloadKg: e.target.value })} /></label>
            <label><span>Max speed *</span><input required type="number" min="0.001" step="any" value={addDraft.maxSpeed} onChange={(e) => setAddDraft({ ...addDraft, maxSpeed: e.target.value })} /></label>
            <label><span>Hub (optional)</span><AdminSelect value={addDraft.hubId} onChange={(e) => setAddDraft({ ...addDraft, hubId: e.target.value })}>
              <option value="">Unassigned</option>
              {hubs.filter((item) => String(item.status ?? '').toUpperCase() === 'ACTIVE').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </AdminSelect></label>
            <label><span>Operational status</span><AdminSelect value={addDraft.status} onChange={(e) => setAddDraft({ ...addDraft, status: e.target.value as AddDroneDraft['status'] })}>
              <option value="Available">Available</option><option value="Maintenance">Maintenance</option>
            </AdminSelect></label>
            {addError && <p className="sm:col-span-2 text-sm text-red-500" role="alert">{addError}</p>}
          </div>
          <div className="form-actions border-t border-border p-5">
            <ActionButton variant="secondary" disabled={addSaving} onClick={() => setAdding(false)}>Cancel</ActionButton>
            <ActionButton type="submit" disabled={addSaving}>{addSaving ? 'Adding…' : 'Add Drone'}</ActionButton>
          </div>
        </form>
      </DialogContent>}
    </Dialog>
  </AdminPageShell>;
}
