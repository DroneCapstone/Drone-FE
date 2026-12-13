import { adminOperationsApi, adminRequest, type BatteryApi } from '../api/adminOperationsApi';
import { invalidateAdminReads } from '../api/adminHttp';
import { canonical, fleetWorkOrders, limitedMap, mapWork, record, text } from '../api/adminHistoryApi';
import { batteryRetirementError } from './adminRetirementGuards';
const doneWork = new Set(['COMPLETED','CANCELLED','CANCELED','REJECTED']);
const doneMission = new Set(['COMPLETED','MISSION_COMPLETED','ARRIVAL_COMPLETED','FAILED','REJECTED','CANCELLED','CANCELED']);
function fullMissionList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const r = record(value);
  for (const key of ['data','missions','items','results']) {
    if (!r[key] || typeof r[key] !== 'object') continue;
    const items = fullMissionList(r[key]);
    const total = r.total ?? r.total_count;
    if (r.has_more || r.has_next || r.next || r.next_page || (total != null && (!Number.isFinite(Number(total)) || Number(total) > items.length))) throw new Error('Mission lookup is incomplete. Deactivation is unavailable.');
    return items;
  }
  throw new Error('Cannot verify mission reservations. Deactivation is unavailable.');
}
function missionRecord(value: unknown): Record<string, unknown> {
  const r = record(value);
  for (const key of ['data','mission','result']) if (Object.keys(record(r[key])).length) return missionRecord(r[key]);
  return r;
}
const batteryFields = ['battery_id','batteryId','assignedBatteryId','installed_battery_id','swap_battery_id','selected_battery_id','battery_ids','batteryIds'];
function referencesBattery(row: Record<string, unknown>, id: string): boolean {
  for (const key of batteryFields) {
    const value = row[key];
    if (Array.isArray(value) ? value.some(v => String(v) === id) : value != null && String(value) === id) return true;
  }
  return false;
}
const hasBatteryFields = (row: Record<string, unknown>) => batteryFields.some(k => Object.prototype.hasOwnProperty.call(row,k));
/** Fail closed on unavailable or ambiguous records. A UI check is not a transactional lock. */
export async function verifyBatteryCanRetire(id: string): Promise<BatteryApi> {
  invalidateAdminReads();
  const latest = await adminRequest<BatteryApi>(`/admin/fleet/batteries/${encodeURIComponent(id)}`, { signal: new AbortController().signal });
  if (latest.id !== id) throw new Error('Battery identifier does not match.');
  const blocked = batteryRetirementError(latest);
  if (blocked) throw new Error(blocked);
  const works = await fleetWorkOrders();
  if (works.partial) throw new Error('Work order lookup is incomplete. Deactivation is unavailable.');
  const workResults = await limitedMap(works.items.filter(w => !doneWork.has(canonical(w.status))), async w => {
    // Details can contain an assignment omitted from the list.
    const detail = mapWork(await adminOperationsApi.workOrderDetail(w.id));
    if (detail.id !== w.id || !detail.status) throw new Error('Cannot verify work order.');
    if (doneWork.has(canonical(detail.status))) return;
    const raw = detail.raw;
    if (!('battery_id' in raw || 'test_battery_id' in raw)) throw new Error('Work order battery assignment is not available.');
    if (text(raw, 'battery_id') === id || text(raw, 'test_battery_id') === id) throw new Error(`Battery is assigned to open Work Order #${w.id}.`);
  });
  for (const result of workResults) if (result.status === 'rejected') throw result.reason;
  const missions = fullMissionList(await adminRequest<unknown>('/missions/', { signal: new AbortController().signal }));
  const missionResults = await limitedMap(missions.map(missionRecord).filter(r => !doneMission.has(canonical(text(r,'status','mission_status')))), async r => {
    const missionId = text(r,'mission_id','missionId','id');
    if (!missionId) throw new Error('Cannot verify mission identity.');
    const detail = missionRecord(await adminRequest<unknown>(`/operator/missions/${encodeURIComponent(missionId)}`, { signal: new AbortController().signal }));
    const state = canonical(text(detail,'status','mission_status'));
    if (!state || text(detail,'mission_id','missionId','id') !== missionId) throw new Error('Cannot verify mission detail.');
    if (doneMission.has(state)) return;
    if (referencesBattery(r,id) || referencesBattery(detail,id)) throw new Error(`Battery is reserved for Mission ${missionId}.`);
    const legs = detail.legs_detail ?? detail.legs ?? detail.mission_legs;
    // Do not guess that missing per-leg battery metadata means no reservation.
    if (!Array.isArray(legs) || !hasBatteryFields(detail)) throw new Error(`Cannot verify battery reservations for Mission ${missionId}.`);
    for (const leg of legs.map(record)) {
      if (referencesBattery(leg,id)) throw new Error(`Battery is reserved for Mission ${missionId}.`);
      if (!hasBatteryFields(leg)) throw new Error(`Cannot verify leg battery reservations for Mission ${missionId}.`);
    }
  });
  for (const result of missionResults) if (result.status === 'rejected') throw result.reason;
  // Re-read the asset after the potentially long lookup.
  const final = await adminRequest<BatteryApi>(`/admin/fleet/batteries/${encodeURIComponent(id)}`, { signal: new AbortController().signal });
  if (final.id !== id) throw new Error('Battery identifier does not match.');
  const finalError = batteryRetirementError(final);
  if (finalError) throw new Error(finalError);
  return final;
}
