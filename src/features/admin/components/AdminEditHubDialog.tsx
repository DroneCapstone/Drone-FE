import { useEffect, useState, type FormEvent } from 'react';
import { ActionButton } from '../../../components/ui/ActionButton';
import { Dialog, DialogTitle } from '../../../components/ui/Dialog';
import { AdminDialogContent } from './AdminDialogContent';
import { AdminSelect } from './AdminSelect';
import { adminOperationsApi, apiError, type HubDetailApi, type HubUpdateApi } from '../api/adminOperationsApi';
import { invalidateAdminReads } from '../api/adminHttp';
import { assignedDroneCount, capacityError, remainingHubSlots } from '../utils/hubCapacity';

type Draft = { name: string; code: string; area: string; address: string; latitude: string; longitude: string; capacity: string; status: string };
function toDraft(hub: HubDetailApi): Draft {
  return { name: hub.name, code: hub.code ?? '', area: hub.area ?? '', address: hub.address ?? '', latitude: String(hub.latitude ?? ''), longitude: String(hub.longitude ?? ''), capacity: String(hub.capacity ?? ''), status: hub.status?.toUpperCase() === 'ACTIVE' ? 'Active' : hub.status?.toUpperCase() === 'INACTIVE' ? 'Inactive' : '' };
}

/** Shared editor for list and detail. Read the latest Hub detail before editing. */
export function AdminEditHubDialog({ hubId, onClose, onSaved }: { hubId: string; onClose: () => void; onSaved: () => void }) {
  const [hub, setHub] = useState<HubDetailApi | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    invalidateAdminReads();
    void adminOperationsApi.hub(hubId).then(value => { if (live) { setHub(value); setDraft(toDraft(value)); } }).catch(cause => { if (live) setError(apiError(cause)); });
    return () => { live = false; };
  }, [hubId]);
  const assigned = hub ? assignedDroneCount(hub) : null;
  const change = (key: keyof Draft, value: string) => setDraft(current => current ? { ...current, [key]: value } : current);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hub || !draft || saving) return;
    const capacity = draft.capacity.trim() ? Number(draft.capacity) : NaN;
    const latitude = draft.latitude.trim() ? Number(draft.latitude) : NaN;
    const longitude = draft.longitude.trim() ? Number(draft.longitude) : NaN;
    const name = draft.name.trim(), code = draft.code.trim(), address = draft.address.trim(), area = draft.area.trim();
    if (!name || !code || !address || !draft.status) { setError('Hub name, code, address and status are required.'); return; }
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) { setError('Enter valid hub coordinates.'); return; }
    const invalid = capacityError(capacity, assigned, hub.capacity);
    if (invalid) { setError(invalid); return; }
    setSaving(true); setError('');
    try {
      // Re-read before a capacity change; backend must also validate concurrent assignments.
      if (capacity !== hub.capacity) {
        invalidateAdminReads();
        const latest = await adminOperationsApi.hub(hubId);
        const latestError = capacityError(capacity, assignedDroneCount(latest), latest.capacity);
        if (latestError) { setError(latestError); return; }
        if (latest.capacity !== hub.capacity) { setError('Hub capacity changed. Close and reopen this editor before saving.'); return; }
      }
      const payload: HubUpdateApi = { name, code, address, area, latitude, longitude, status: draft.status, ...(capacity !== hub.capacity ? { capacity } : {}) };
      await adminOperationsApi.updateHub(hub.id, payload);
    } catch (cause) { setError(apiError(cause)); return; }
    finally { setSaving(false); }
    onSaved();
  }
  const preview = draft && draft.capacity.trim() ? remainingHubSlots(Number(draft.capacity), assigned) : null;
  return <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
    <AdminDialogContent className="max-h-[80vh] overflow-y-auto">
      <form onSubmit={save}>
        <div className="border-b border-border p-5"><DialogTitle className="text-lg font-semibold">Edit hub</DialogTitle></div>
        {error && <p role="alert" className="px-5 pt-4 text-sm text-red-500">{error}</p>}
        {!draft && !error && <p className="p-5 text-sm">Loading hub details…</p>}
        {draft && <div className="fields two p-5">
          <label><span>Hub name</span><input required disabled={saving} value={draft.name} onChange={e => change('name', e.target.value)} /></label>
          <label><span>Hub code</span><input required disabled={saving} value={draft.code} onChange={e => change('code', e.target.value)} /></label>
          <label><span>Area</span><input disabled={saving} value={draft.area} onChange={e => change('area', e.target.value)} /></label>
          <label><span>Hub status</span><AdminSelect required disabled={saving} value={draft.status} onChange={e => change('status', e.target.value)}><option value="Active">Active</option><option value="Inactive">Inactive</option></AdminSelect></label>
          <label className="sm:col-span-2"><span>Address</span><input required disabled={saving} value={draft.address} onChange={e => change('address', e.target.value)} /></label>
          <label><span>Latitude</span><input required disabled={saving} type="number" min={-90} max={90} step="any" value={draft.latitude} onChange={e => change('latitude', e.target.value)} /></label>
          <label><span>Longitude</span><input required disabled={saving} type="number" min={-180} max={180} step="any" value={draft.longitude} onChange={e => change('longitude', e.target.value)} /></label>
          <label className="sm:col-span-2"><span>Capacity (drone slots)</span><input required disabled={saving} type="number" min={1} step={1} value={draft.capacity} onChange={e => change('capacity', e.target.value)} /></label>
          <p className="sm:col-span-2 text-sm text-muted-foreground">Assigned drones: {assigned ?? '—'} · Remaining assigned slots: {preview ?? '—'}</p>
        </div>}
        <div className="form-actions border-t border-border p-5"><ActionButton variant="secondary" disabled={saving} onClick={onClose}>Cancel</ActionButton><ActionButton type="submit" disabled={!draft || saving}>{saving ? 'Saving…' : 'Save hub'}</ActionButton></div>
      </form>
    </AdminDialogContent>
  </Dialog>;
}
