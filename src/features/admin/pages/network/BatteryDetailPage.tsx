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

/** Read-only Backend battery view. Technician owns physical installation and verification. */
export function BatteryDetailPage() {
  const { batteryId } = useParams();
  const [battery, setBattery] = useState<BatteryApi | null>(null);
  const [hubs, setHubs] = useState<HubApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!batteryId) return;
    let live = true;
    setBattery(null); setLoading(true);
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
  return <AdminPageShell title={battery?.id ?? batteryId ?? 'Battery'} description={`${battery?.battery_model ?? 'Battery'} · ${hub?.name ?? 'Unassigned'}`} hideSectionTabs>
    <div className="admin-battery-detail">
      <div className="abd-back"><Link to="/admin/network/batteries"><ArrowLeft size={16}/>Back to Batteries</Link></div>
      {loading && <OperatorLoadingState label="Loading battery details…" compact />}
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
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
          <div><dt>Installed on Drone</dt><dd>{battery.drone_id != null ? <Link className="abd-link" to={`/admin/network/drones/${encodeURIComponent(String(battery.drone_id))}`}>{String(battery.drone_id)}<ExternalLink size={12}/></Link> : 'Not installed'}</dd></div>
          <div><dt>Charge level (%)</dt><dd>{chargeLevel == null ? '—' : `${chargeLevel}%`}</dd></div>
          <div><dt>Days until expiry</dt><dd>{typeof battery.days_until_expiry === 'number' && Number.isFinite(battery.days_until_expiry) ? `${battery.days_until_expiry} days` : '—'}</dd></div>
          <div><dt>Last charged</dt><dd>{formatAdminDateTime(battery.last_charged_at)}</dd></div>
        </dl></section>
      </div>}
    </div>
  </AdminPageShell>;
}
