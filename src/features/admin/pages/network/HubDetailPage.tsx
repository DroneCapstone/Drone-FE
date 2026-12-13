import { AssetHistoryLinks } from '../operations/HistoryUI';
import { OperatorTable, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../../../operator/components/OperatorTable";
import { OperatorLoadingState } from '../../../operator/components/OperatorLoadingState';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Boxes, MapPin, Pencil } from 'lucide-react';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { AdminPageShell } from '../../components/AdminPageShell';
import { adminOperationsApi, apiError, type HubDetailApi, type StockApi } from '../../api/adminOperationsApi';
import './HubDetailPage.css';
import { ActionButton } from '../../../../components/ui/ActionButton';
import { AdminEditHubDialog } from '../../components/AdminEditHubDialog';
import { assignedDroneCount, remainingHubSlots } from '../../utils/hubCapacity';
import { AdminHubTechnicians } from '../../components/AdminHubTechnicians';

export function HubDetailPage() {
  const { hubId } = useParams();
  const [hub, setHub] = useState<HubDetailApi | null>(null);
  const [spareStock, setSpareStock] = useState<StockApi[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState('');
  const [assetTab, setAssetTab] = useState<'drones' | 'batteries'>('drones');
  useEffect(() => {
    if (!hubId) return;
    let live = true; setLoading(true); setHub(null); setSpareStock([]); setError('');
    void Promise.allSettled([adminOperationsApi.hub(hubId), adminOperationsApi.stocks()])
      .then(([detail, stock]) => {
        if (!live) return;
        if (detail.status === 'rejected') { setError(apiError(detail.reason)); return; }
        setHub(detail.value);
        if (stock.status === 'fulfilled') setSpareStock(stock.value.filter(r => String(r.hub_id) === hubId));
        else setError(`Hub loaded, but spare parts could not load: ${apiError(stock.reason)}`);
      }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [hubId, reload]);
  const drones = hub?.assigned_drones ?? [];
  const batteries = hub?.assigned_batteries ?? [];
  const assigned = hub ? assignedDroneCount(hub) : null;
  const remaining = hub ? remainingHubSlots(hub.capacity, assigned) : null;
  const date = hub?.updated_at ? new Date(hub.updated_at) : null;
  const dateLabel = date && !Number.isNaN(date.getTime()) ? date.toLocaleString('en-GB') : '—';

  return <AdminPageShell title={hub?.name ?? `Hub ${hubId ?? ''}`} description="" actions={hub ? <StatusBadge tone={hub.status?.toUpperCase() === 'ACTIVE' ? 'success' : 'neutral'}>{hub.status ?? '—'}</StatusBadge> : undefined}>
    <Link className="mb-4 inline-flex items-center gap-2 text-sm text-orange-600" to="/admin/network/hubs"><ArrowLeft size={15} />Back to Hubs</Link>
    {notice && <p role="status" className="mb-4 text-sm text-green-600">{notice}</p>}
    {loading && <OperatorLoadingState label="Loading hub details…" compact />}
    {error && <p role="alert" className="mb-4 text-sm text-red-500">{error}</p>}
    {!loading && hub && <div className="admin-hub-detail">
      <section className="admin-hub-section" aria-labelledby="hub-information">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="hub-information" className="admin-hub-section-title"><MapPin size={17} aria-hidden="true" />Hub information</h2><ActionButton variant="secondary" onClick={() => setEditing(true)}><Pencil size={15} aria-hidden="true" />Edit hub</ActionButton></div>
        <div className="admin-hub-info-grid">
          <div className="admin-hub-info-column">
            <div className="admin-hub-info-row"><span className="admin-hub-info-label">Address</span><strong>{hub.address || '—'}</strong></div>
            <div className="admin-hub-info-row"><span className="admin-hub-info-label">Total capacity</span><strong>{Number.isSafeInteger(hub.capacity) && hub.capacity >= 0 ? `${hub.capacity} drone slots` : '—'}</strong></div>
            <div className="admin-hub-info-row"><span className="admin-hub-info-label">Remaining slots</span><strong title="Based on assigned drones, not live parking occupancy.">{remaining === null ? '—' : `${remaining} drone slots`}{remaining !== null && <span className="ml-2 text-xs font-normal text-muted-foreground">(based on assignments)</span>}{assigned !== null && Number.isSafeInteger(hub.capacity) && assigned > hub.capacity && <small className="block text-red-500">Over capacity by {assigned - hub.capacity}</small>}</strong></div>
          </div>
          <div className="admin-hub-info-column">
            <div className="admin-hub-info-row"><span className="admin-hub-info-label">Coordinates</span><strong>{hub.latitude == null || hub.longitude == null ? '—' : `${hub.latitude.toFixed(4)}, ${hub.longitude.toFixed(4)}`}</strong></div>
            <div className="admin-hub-info-row"><span className="admin-hub-info-label">Assigned drones</span><strong>{assigned ?? '—'}</strong></div>
            <div className="admin-hub-info-row"><span className="admin-hub-info-label">Last updated</span><strong>{dateLabel}</strong></div>
          </div>
        </div>
      </section>
      <AssetHistoryLinks kind="hub" id={String(hub.id)}/>
      <AdminHubTechnicians key={hub.id} hub={hub} />
      <section className="admin-hub-section" aria-labelledby="hub-assets">
        <div className="admin-hub-assets-header"><h2 id="hub-assets" className="admin-hub-section-title"><Boxes size={17} aria-hidden="true" />Assigned assets</h2>
          <div className="admin-hub-switch" role="tablist" aria-label="Assigned assets">
            <button type="button" role="tab" aria-selected={assetTab === 'drones'} className={assetTab === 'drones' ? 'is-active' : ''} onClick={() => setAssetTab('drones')}>Drones ({drones.length})</button>
            <button type="button" role="tab" aria-selected={assetTab === 'batteries'} className={assetTab === 'batteries' ? 'is-active' : ''} onClick={() => setAssetTab('batteries')}>Batteries ({batteries.length})</button>
          </div>
        </div>
        <div className="admin-hub-assets-table-wrap"><OperatorTable className="admin-hub-assets-table admin-hub-assigned-assets-table admin-pinned-actions"><TableHeader><TableRow><TableHead className="admin-hub-row-number">NO.</TableHead><TableHead>Asset ID</TableHead><TableHead>Model</TableHead><TableHead>{assetTab === 'drones' ? 'Operational status' : 'Battery status'}</TableHead><TableHead>Action</TableHead></TableRow></TableHeader><TableBody>
          {assetTab === 'drones' ? drones.map((d, index) => <TableRow key={d.id}><TableCell className="admin-hub-row-number">{index + 1}</TableCell><TableCell><strong>{d.id}</strong></TableCell><TableCell>{d.model}</TableCell><TableCell>{d.status}</TableCell><TableCell><Link className="text-button" to={`/admin/network/drones/${encodeURIComponent(d.id)}`}>View</Link></TableCell></TableRow>) : batteries.map((b, index) => <TableRow key={b.id}><TableCell className="admin-hub-row-number">{index + 1}</TableCell><TableCell><strong>{b.id}</strong></TableCell><TableCell>{b.battery_model || '—'}</TableCell><TableCell>{b.status ?? '—'}</TableCell><TableCell><Link className="text-button" to={`/admin/network/batteries/${encodeURIComponent(b.id)}`}>View</Link></TableCell></TableRow>)}
          {(assetTab === 'drones' ? drones.length === 0 : batteries.length === 0) && <TableRow><TableCell colSpan={5}>No assets assigned.</TableCell></TableRow>}
        </TableBody></OperatorTable></div>
      </section>
      <section className="admin-hub-section" aria-labelledby="hub-spareparts">
        <h2 id="hub-spareparts" className="admin-hub-section-title"><Boxes size={17} aria-hidden="true" />Spare parts at this Hub</h2>
        <div className="admin-hub-assets-table-wrap"><OperatorTable className="admin-hub-assets-table admin-hub-spare-parts-table"><TableHeader><TableRow><TableHead className="admin-hub-row-number">NO.</TableHead><TableHead className="admin-hub-part-name">Part</TableHead><TableHead>Quantity</TableHead><TableHead>Minimum threshold</TableHead><TableHead>Stock alert</TableHead></TableRow></TableHeader><TableBody>
          {spareStock.map((part, index) => <TableRow key={`${part.hub_id}:${part.part_category_id}`}><TableCell className="admin-hub-row-number">{index + 1}</TableCell><TableCell className="admin-hub-part-name"><strong>{part.part_name}</strong></TableCell><TableCell>{part.quantity}</TableCell><TableCell>{part.min_stock_threshold}</TableCell><TableCell>{part.is_low_stock ? 'Low stock' : 'Normal'}</TableCell></TableRow>)}
          {!error && spareStock.length === 0 && <TableRow><TableCell colSpan={5}>No spare parts registered for this Hub.</TableCell></TableRow>}
        </TableBody></OperatorTable></div>
      </section>
    </div>}
    {editing && hub && <AdminEditHubDialog key={hub.id} hubId={String(hub.id)} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setNotice('Hub updated successfully.'); setReload(value => value + 1); }} />}
  </AdminPageShell>;
}
