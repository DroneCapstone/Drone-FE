import { ActionButton } from '../../../../components/ui/ActionButton';
import { useAdminConfirm } from '../../components/AdminConfirmDialog';
import { adminRequest } from '../../api/adminOperationsApi';
import { batteryRetirementError, batteryRetirementConfirmed } from '../../utils/adminRetirementGuards';
import { verifyBatteryCanRetire } from '../../utils/adminBatteryRetirement';
import { useTestAssignments } from '../../utils/adminWorkOrderAssignment';
import { batteryOperationalStatus, batteryLifecycleStatus } from '../../utils/adminBatteryStatus';
import { validBatteryChargeLevel } from '../../utils/adminBatteryCharge';
import { formatAdminDateTime } from '../../utils/adminDateTime';
import { AssetHistoryLinks } from '../operations/HistoryUI';
import { OperatorLoadingState } from '../../../operator/components/OperatorLoadingState';
import { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { AdminPageShell } from '../../components/AdminPageShell';
import { adminOperationsApi, apiError, type BatteryApi, type HubApi } from '../../api/adminOperationsApi';
import './BatteryDetailPage.css';

/** Admin retirement uses the existing API; Technician owns physical installation and verification. */
export function BatteryDetailPage() {
  const { batteryId } = useParams();
  const confirmAction = useAdminConfirm();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [battery, setBattery] = useState<BatteryApi | null>(null);
  const [hubs, setHubs] = useState<HubApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!batteryId) return;
    let live = true;
    setBattery(null); setLoading(true); setNotice(''); setUncertain(false);
    void Promise.all([adminOperationsApi.battery(batteryId), adminOperationsApi.hubs()])
      .then(([data, hs]) => { if (live) { setBattery(data); setHubs(hs); setError(''); } })
      .catch((cause: unknown) => { if (live) setError(apiError(cause)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [batteryId]);
  const chargeLevel = validBatteryChargeLevel(battery?.charge_level_pct);
  const hub = hubs.find((item) => item.id === battery?.current_hub_id);
  const operational = battery ? batteryOperationalStatus(battery) : '—';
  const lifecycle = battery ? batteryLifecycleStatus(battery) : '—';
  const directDroneId = String(battery?.drone_id ?? '').trim();
  const test = useTestAssignments('battery', batteryId, Boolean(battery && battery.id === batteryId && !directDroneId && operational === 'In Use' && lifecycle !== 'Inactive'), battery);
  const retirementBlocked = battery ? batteryRetirementError(battery) : 'Battery details unavailable.';
  async function retireBattery() {
    if (!battery || battery.id !== batteryId || saving || loading || uncertain || retirementBlocked) return;
    const id = battery.id;
    if (!(await confirmAction({ title: 'Deactivate battery', message: 'Confirm that this battery is damaged or permanently unsuitable for service. Ensure it has been physically taken out of use. Deactivation cannot be undone here. This action does not request a replacement or delete history.', confirmLabel: 'Deactivate battery' }))) return;
    setSaving(true); setError(''); setNotice('');
    let attempted = false;
    try {
      const latest = await verifyBatteryCanRetire(id);
      attempted = true;
      // Existing PUT contract exposes status, not lifecycle_status or retirement_reason.
      // Backend must accept Retired and confirm an inactive lifecycle; no local fake status.
      await adminOperationsApi.updateBattery(latest.id, { status: 'Retired' });
      const verified = await adminRequest<BatteryApi>(`/admin/fleet/batteries/${encodeURIComponent(id)}`, { signal: new AbortController().signal });
      if (verified.id !== id) throw new Error('Battery identifier does not match.');
      setBattery(verified);
      if (!batteryRetirementConfirmed(verified)) throw new Error('Backend did not confirm deactivation in the lifecycle status. Check the battery before further use; do not retry automatically.');
      setNotice('Battery deactivated successfully.');
    } catch (cause) {
      if (attempted) setUncertain(true);
      setError(apiError(cause));
    } finally { setSaving(false); }
  }
  return <AdminPageShell title={battery?.id ?? batteryId ?? 'Battery'} description={`${battery?.battery_model ?? 'Battery'} · ${hub?.name ?? 'Unassigned'}`} hideSectionTabs actions={battery && lifecycle === 'Active' ? <ActionButton variant="danger" disabled={saving || loading || uncertain || Boolean(retirementBlocked)} onClick={() => void retireBattery()}>{saving ? 'Checking…' : 'Deactivate battery'}</ActionButton> : undefined}>
    <Link className="mb-4 inline-flex items-center gap-2 text-sm text-orange-600" to="/admin/network/batteries"><ArrowLeft size={15} />Back to Batteries</Link>
    <div className="admin-battery-detail">
      {loading && <OperatorLoadingState label="Loading battery details…" compact />}
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      {notice && <p role="status" className="mb-3 text-sm text-green-600">{notice}</p>}
      {battery && lifecycle === 'Active' && retirementBlocked && <p className="mb-3 text-xs text-muted-foreground">Deactivation unavailable: {retirementBlocked}</p>}
      {uncertain && <p className="mb-3 text-sm">Refresh this page to verify the current Backend status before making another change.</p>}
      {battery && <AssetHistoryLinks kind="battery" id={battery.id}/>}
      {battery && <div className="abd-grid">
        <section className="abd-card"><h2>Battery information</h2><dl className="abd-data">
          <div><dt>Battery ID</dt><dd>{battery.id}</dd></div>
          <div><dt>Battery model</dt><dd>{battery.battery_model ?? 'Not available'}</dd></div>
          <div><dt>Energy capacity</dt><dd>{battery.capacity_wh} Wh</dd></div>
          <div><dt>Assigned Hub</dt><dd>{hub ? <Link className="abd-link" to={`/admin/network/hubs/${hub.id}`}>{hub.name}<ExternalLink size={12}/></Link> : 'Not assigned'}</dd></div>
        </dl></section>
        <section className="abd-card"><h2>Status &amp; assignment</h2><dl className="abd-data">
          <div><dt>Operational status</dt><dd><StatusBadge tone={operational === 'Ready' ? 'success' : operational === '—' ? 'neutral' : 'warning'}>{operational}</StatusBadge></dd></div>
          <div><dt>Lifecycle status</dt><dd><StatusBadge tone={lifecycle.toUpperCase() === 'ACTIVE' ? 'success' : 'neutral'}>{lifecycle}</StatusBadge></dd></div>
          {directDroneId ? <div><dt>Assigned drone</dt><dd><Link className="abd-link" to={`/admin/network/drones/${encodeURIComponent(directDroneId)}`}>{directDroneId}<ExternalLink size={12}/></Link></dd></div> : <div><dt>Assigned drone</dt><dd>
            {test.loading && <span className="text-xs text-muted-foreground">Checking work orders…</span>}
            {test.assignments.map(assignment => <div key={assignment.workOrderId}>
              <Link className="abd-link" to={`/admin/network/drones/${encodeURIComponent(assignment.droneId)}`}>{assignment.droneId}<ExternalLink size={12}/></Link>
              <div className="text-xs font-normal text-muted-foreground">Test · <Link className="abd-link" to={`/admin/operations/maintenance/${encodeURIComponent(assignment.workOrderId)}`}>WO #{assignment.workOrderId}</Link></div>
            </div>)}
            {test.partial && <div className="text-xs font-normal text-muted-foreground">Work order lookup incomplete</div>}
                {!test.loading && !test.partial && test.assignments.length === 0 && <span>Not assigned</span>}
          </dd></div>}
          <div><dt>Charge level (%)</dt><dd>{chargeLevel == null ? '—' : `${chargeLevel}%`}</dd></div>
          <div><dt>Days until expiry</dt><dd>{typeof battery.days_until_expiry === 'number' && Number.isFinite(battery.days_until_expiry) ? `${battery.days_until_expiry} days` : '—'}</dd></div>
          <div><dt>Last charged</dt><dd>{formatAdminDateTime(battery.last_charged_at)}</dd></div>
        </dl></section>
      </div>}
    </div>
  </AdminPageShell>;
}
