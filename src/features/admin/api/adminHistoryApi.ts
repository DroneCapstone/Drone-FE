import { adminOperationsApi, adminRequest } from './adminOperationsApi';
import { adminLogsApi, type ActivityLogItem } from './adminLogsApi';
import type { HubCheckpoint } from '../../operator/api/missionApi';
export type RecordData = Record<string, unknown>;
export const record = (v: unknown): RecordData => v && typeof v === 'object' && !Array.isArray(v) ? v as RecordData : {};
export function text(v: RecordData, ...keys: string[]): string {
    for (const k of keys) {
        const x = v[k];
        if ((typeof x === 'string' || typeof x === 'number') && String(x).trim())
            return String(x).trim();
    }
    return '';
}
export function number(v: RecordData, ...keys: string[]): number | undefined {
    const x = text(v, ...keys);
    return x && Number.isFinite(Number(x)) ? Number(x) : undefined;
}
/** Only an explicitly recorded takeoff percentage is a historical start value. */
export function actualStartBatteryPct(r: RecordData): number | undefined {
    const value = number(r, 'actual_start_battery_pct');
    return value !== undefined && value >= 0 && value <= 100 ? value : undefined;
}
export function rows(v: unknown, keys: string[]): unknown[] {
    if (Array.isArray(v))
        return v;
    const r = record(v);
    for (const k of ['data', ...keys, 'items', 'results']) {
        if (Array.isArray(r[k]))
            return r[k] as unknown[];
        if (r[k] && typeof r[k] === 'object') {
            try {
                return rows(r[k], keys);
            }
            catch { /* try next documented envelope */ }
        }
    }
    throw new Error('Unable to read the returned records.');
}
const unwrap = (v: unknown): RecordData => { const r = record(v); for (const k of ['data','result','mission','flight']) { if (Object.keys(record(r[k])).length) return unwrap(r[k]); } return r; };
export const canonical = (v: string) => v.trim().toUpperCase().replace(/[\s-]+/g, '_');
// Flight history uses DD/MM/YYYY, HH:mm; never let Date.parse interpret it as US dates.
export function validTime(v: string): string {
    const m = /^(\d{2})\/(\d{2})\/(\d{4}),?\s+(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v);
    const value = m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6] || '00'}+07:00` : v;
    return value && Number.isFinite(Date.parse(value)) ? value : '';
}
export interface RecordedLeg {
    id: string;
    sequence?: number;
    from: string;
    to: string;
    status: string;
    battery: string;
    departed: string;
    arrived: string;
    startPct?: number;
    actualStartPct?: number;
    endPct?: number;
}
export interface HistoryMission {
    id: string;
    flightId?: string;
    drone: string;
    origin: string;
    destination: string;
    route: string;
    status: string;
    departed: string;
    arrived: string;
    orderIds: string[];
    legs: RecordedLeg[];
    raw: RecordData;
}
export function mapMission(v: unknown): HistoryMission {
    const r = unwrap(v);
    const status = canonical(text(r, 'status', 'mission_status'));
    const id = text(r, 'mission_id', 'missionId', 'id');
    if (!id)
        throw new Error('A mission has no identifier.');
    const list = r.legs_detail ?? r.legs ?? r.mission_legs;
    // Never substitute scheduled_route or predicted values for actual legs.
    const legs = (Array.isArray(list) ? list : []).map((x, i) => { const l = record(x); return { id: text(l, 'id', 'leg_id') || String(i + 1), sequence: number(l,'leg_sequence_no','sequence_no','sequence') ?? i+1, from: text(l, 'from_hub_id', 'fromHubId', 'origin_hub_id'), to: text(l, 'to_hub_id', 'toHubId', 'destination_hub_id'), status: text(l, 'status'), battery: text(l, 'actual_battery_id', 'battery_id', 'batteryId'), departed: validTime(text(l, 'leg_started_at','started_at','departed_at', 'departedAt')), arrived: validTime(text(l, 'leg_completed_at','completed_at','arrived_at', 'arrivedAt')), startPct: number(l, 'actual_start_battery_pct', 'start_battery_pct','battery_pct_begin'), actualStartPct: actualStartBatteryPct(l), endPct: number(l, 'actual_end_battery_pct', 'end_battery_pct') }; });
    const bundled = r.bundled_order_ids ?? r.bundledOrderIds;
    return { id, flightId: text(r, 'flight_id') || undefined, drone: text(r, 'drone_id', 'droneId'), origin: text(r, 'origin_hub_id', 'originHubId', 'from_hub_id'), destination: text(r, 'destination_hub_id', 'destinationHubId', 'to_hub_id'), route: text(r, 'route_string', 'route_path_string', 'route', 'route_name'), status: ['COMPLETED', 'MISSION_COMPLETED', 'ARRIVAL_COMPLETED'].includes(status) ? 'Completed' : ['FAILED', 'REJECTED'].includes(status) ? 'Failed' : ['FLYING', 'IN_PROGRESS', 'ACTIVE', 'ACTIVE_MISSION'].includes(status) ? 'Flying' : ['SCHEDULED', 'APPROVED', 'PENDING_APPROVAL', 'AWAITING_PAYMENT'].includes(status) ? 'Scheduled' : text(r, 'status') || 'Unknown', departed: validTime(text(r, 'departed_at', 'departedAt', 'departure')), arrived: validTime(text(r, 'arrived_at', 'arrivedAt', 'arrival')), orderIds: [...new Set([text(r, 'order_id', 'orderId'), ...(Array.isArray(r.order_ids) ? r.order_ids.filter((x): x is string => typeof x === 'string') : []), ...(Array.isArray(bundled) ? bundled.filter((x): x is string => typeof x === 'string') : [])].filter(Boolean))], legs, raw: r };
}
export const isHistory = (m: HistoryMission) => m.status === 'Completed' || (m.status === 'Failed' && Boolean(m.departed));
export const recordedLeg = (l: RecordedLeg) => Boolean(l.departed || l.arrived || canonical(l.status) === 'COMPLETED');
export const missionHubs = (m: HistoryMission) => [m.departed || m.status === 'Completed' ? m.origin : '', m.arrived || m.status === 'Completed' ? m.destination : '', ...m.legs.filter(recordedLeg).flatMap(l => [l.from, l.arrived || canonical(l.status) === 'COMPLETED' ? l.to : ''])].filter(Boolean);
export const missionBatteries = (m: HistoryMission) => [...new Set([text(m.raw, 'battery_id'), ...m.legs.filter(recordedLeg).map(l => l.battery)].filter(Boolean))];
/** Official global flight history; retain the distinct flight identifier for detail. */
export async function listMissions(drone?: string, enrich = false): Promise<ReadWindow<HistoryMission>> {
    const limit = 50, unique = new Map<string, HistoryMission>();
    let partial = false;
    for (let page = 0; page < 100; page++) {
        const payload = await adminRequest<unknown>(`/admin/fleet/flights?limit=${limit}&offset=${page * limit}`);
        const list = rows(payload, ['flights']);
        let added = 0;
        for (const item of list) {
            const m = mapMission(item);
            const key = m.flightId || m.id;
            if (!unique.has(key)) { unique.set(key, m); added++; }
        }
        if (!list.length) break;
        if (!added) { partial = true; break; }
        const total = number(record(payload), 'total', 'total_count') ?? number(unwrap(payload), 'total', 'total_count');
        if (total !== undefined ? unique.size >= total : list.length < limit) break;
        if (page === 99) partial = true;
    }
    let items = [...unique.values()].filter(m => isHistory(m) && (!drone || m.drone === drone));
    // Only load leg detail when a hub/battery filter needs it; avoid N+1 on the ordinary list.
    if (enrich) {
        const results = await limitedMap(items, m => getMission(m.id, m.flightId, m.raw));
        items = items.map((m, i) => { const r = results[i]; if (r.status === 'fulfilled') return r.value; partial = true; return m; });
    }
    return { items, partial };
}
/** Merge records without allowing missing values from one endpoint to erase another. */
export function mergePresent(...sources: RecordData[]): RecordData {
    const result: RecordData = {};
    for (const source of sources) for (const [key,value] of Object.entries(source)) {
        if (value !== null && value !== undefined && !(typeof value === 'string' && !value.trim())) result[key]=value;
    }
    return result;
}
function nonnegative(r:RecordData,...keys:string[]):number|undefined {
    for(const key of keys){const value=number(r,key);if(value!==undefined&&value>=0)return value;}
    return undefined;
}
/** Flight endpoints provide recorded totals. Operator energy_wh/distance_km may be planning estimates. */
export function flightTotals(f:RecordData,o:RecordData,index:RecordData={}) {
    return {
        duration_minutes:nonnegative(f,'actual_duration_minutes','duration_minutes','actual_duration_min')??nonnegative(index,'actual_duration_minutes','duration_minutes','actual_duration_min')??nonnegative(o,'actual_duration_minutes','actual_duration_min'),
        actual_distance_km:nonnegative(f,'actual_distance_km','total_distance_km','distance_km')??nonnegative(index,'actual_distance_km','total_distance_km','distance_km')??nonnegative(o,'actual_distance_km'),
        energy_wh:nonnegative(f,'actual_energy_wh','energy_consumed_wh','energy_wh')??nonnegative(index,'actual_energy_wh','energy_consumed_wh','energy_wh')??nonnegative(o,'actual_energy_wh','actual_energy_consumed_wh','energy_consumed_wh'),
    };
}
async function findFlightRecord(id:string,flightId?:string):Promise<RecordData>{
    const matches=(r:RecordData)=>text(r,'mission_id','missionId')===id&&(!flightId||text(r,'flight_id')===flightId);
    const result=await readAdminHistory('/admin/fleet/flights',['flights'],r=>text(r,'flight_id','id','mission_id'),{},50,matches);
    return result.items.find(matches)??{};
}
/** Flight detail may omit the new field while mission detail already returns it.
 * Keep the primary leg list and supplement only a matching leg/battery snapshot. */
export function withActualLegStarts(f: RecordData, o: RecordData): unknown {
    const flightLegs = f.legs_detail ?? f.legs ?? f.mission_legs;
    const missionLegs = o.legs_detail ?? o.legs ?? o.mission_legs;
    if (!Array.isArray(flightLegs) || !flightLegs.length) return missionLegs ?? flightLegs;
    if (!Array.isArray(missionLegs)) return flightLegs;
    return flightLegs.map(value => {
        const leg = record(value);
        if (actualStartBatteryPct(leg) !== undefined) return value;
        const id = text(leg, 'leg_id', 'id');
        const battery = text(leg, 'actual_battery_id', 'battery_id', 'batteryId');
        if (!id || !battery) return value;
        const matches = missionLegs.map(record).filter(other =>
            text(other, 'leg_id', 'id') === id &&
            text(other, 'actual_battery_id', 'battery_id', 'batteryId') === battery);
        if (matches.length !== 1) return value;
        const start = actualStartBatteryPct(matches[0]);
        return start === undefined ? value : { ...leg, actual_start_battery_pct: start };
    });
}
export async function getMission(id: string, flightId?: string, seed:RecordData={}): Promise<HistoryMission> {
    let resolved=flightId, index:RecordData=text(seed,'mission_id','id')===id?seed:{};
    if(!resolved){try{index=await findFlightRecord(id);resolved=text(index,'flight_id')||undefined;}catch{/* Operator detail still available */}}
    const [flight,operator]=await Promise.allSettled([
        resolved?adminOperationsApi.flightDetail(resolved):Promise.resolve(null),
        adminRequest<unknown>(`/operator/missions/${encodeURIComponent(id)}`),
    ]);
    const f=flight.status==='fulfilled'?unwrap(flight.value):{},o=operator.status==='fulfilled'?unwrap(operator.value):{};
    if(text(f,'mission_id')&&text(f,'mission_id')!==id)throw new Error('Mission identifier does not match.');
    if(text(o,'mission_id','id')&&text(o,'mission_id','id')!==id)throw new Error('Mission identifier does not match.');
    if(resolved&&text(f,'flight_id')&&text(f,'flight_id')!==resolved)throw new Error('Flight identifier does not match.');
    const initial=flightTotals(f,o,index);
    if(resolved&&!Object.keys(index).length&&Object.values(initial).some(v=>v===undefined)){
        try{index=await findFlightRecord(id,resolved);}catch{/* optional totals fallback */}
    }
    if(!Object.keys(f).length&&!Object.keys(o).length&&!Object.keys(index).length)throw (operator.status==='rejected'?operator.reason:new Error('Flight details unavailable.'));
    const combined={...mergePresent(index,f,o),...flightTotals(f,o,index),
        order_id:text(o,'order_id','orderId')||text(f,'order_id')||text(index,'order_id'),
        order_ids:[...new Set([index,f,o].flatMap(r=>mapMission({...r,mission_id:id}).orderIds))],
        mission_id:id,flight_id:resolved||text(f,'flight_id'),status:text(f,'status')||text(o,'status','mission_status')||text(index,'status'),
        incidents:f.incidents??o.incidents,payload_weight_kg:nonnegative(f,'payload_weight_kg')??nonnegative(o,'payload_weight_kg','payload_kg')??nonnegative(index,'payload_weight_kg'),
        departed_at:text(o,'departed_at','departedAt')||text(f,'departure','departed_at')||text(index,'departure','departed_at'),
        arrived_at:text(o,'arrived_at','arrivedAt')||text(f,'arrival','arrived_at')||text(index,'arrival','arrived_at'),
        legs_detail:withActualLegStarts(f,o),
    };
    return mapMission(combined);
}
export async function missionIncidents(id: string) { return rows(await adminRequest<unknown>('/operator/missions/incidents'), ['incidents']).map(record).filter(r => text(r, 'mission_id', 'missionId') === id); }
export async function getCheckpoints(id: string): Promise<HubCheckpoint[]> {
    return rows(await adminRequest<unknown>(`/operator/missions/${encodeURIComponent(id)}/hub-checkpoints`), ['checkpoints', 'hub_checkpoints', 'hubCheckpoints']).map((x, i) => { const r = record(x); return { id: text(r, 'id', 'checkpoint_id') || String(i + 1), hubId: text(r, 'hub_id', 'hubId'), hubName: text(r, 'hub_name', 'hubName', 'name'), latitude: number(r, 'hub_latitude', 'hubLatitude'), longitude: number(r, 'hub_longitude', 'hubLongitude'), reachedAt: validTime(text(r, 'reached_at', 'arrived_at', 'created_at', 'timestamp', 'passed_at')) || undefined, sequence: number(r, 'sequence', 'sequence_no', 'checkpoint_order') ?? i + 1, raw: r }; });
}
export interface HistoryEvent {
    workOrder?: string;
    id: number;
    order: string;
    mission: string;
    drone: string;
    hub: string;
    actor: string;
    at: string;
    stage: string;
    photos: string[];
    checklist: unknown;
    note: string;
    details: RecordData;
}
const stages: Record<string, string> = { DRONE_CHECKIN_RELAY: 'Check-in', DRONE_CHECKOUT_RELAY: 'Check-out', ORDERS_BUNDLED: 'Order bundling', PACKAGE_RECEIVED_AT_ORIGIN_HUB: 'Package received', PACKAGE_LOADED_TO_DRONE: 'Loaded onto drone', PACKAGE_UNLOADED_FROM_DRONE: 'Package unloaded', CUSTOMER_PICKUP_CONFIRMED: 'Handed over', RECEIVE_PACKAGE: 'Package received', PACKAGE_RECEIVED: 'Package received', RECEIVED_AT_HUB: 'Package received', DISPATCH: 'Loaded onto drone', LOAD_PACKAGE: 'Loaded onto drone', PACKAGE_LOADED: 'Loaded onto drone', CHECK_OUT: 'Check-out', CHECKOUT: 'Check-out', CONFIRM_ARRIVAL: 'Check-in', CONFIRM_RELAY_ARRIVAL: 'Check-in', CHECK_IN: 'Check-in', CHECKIN: 'Check-in', UNLOAD_PACKAGE: 'Package unloaded', PACKAGE_UNLOADED: 'Package unloaded', RELOAD_PACKAGE: 'Package reloaded', BUNDLE_ORDERS: 'Orders bundled', ORDER_BUNDLING: 'Orders bundled', CONFIRM_PICKUP: 'Handed over', PACKAGE_PICKED_UP: 'Handed over', HANDOVER: 'Handed over', RECOVERY: 'Recovery', INCIDENT_RECOVERY: 'Recovery' };
export function imageUrls(r: RecordData): string[] {
    const inputs = [r.proof_image_url, r.photo_url, r.image_url, ...(Array.isArray(r.photo_urls) ? r.photo_urls : []), ...(Array.isArray(r.proof_image_urls) ? r.proof_image_urls : [])];
    return [...new Set(inputs.filter((x): x is string => typeof x === 'string').filter(x => { if (/^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/]/i.test(x)) return true; try {
            const u = new URL(x);
            return u.protocol === 'https:' || u.protocol === 'http:';
        }
        catch {
            return false;
        } }))];
}
export function packageEvent(log: ActivityLogItem): HistoryEvent | null {
    const r = record(log.details_json);
    const stage = stages[canonical(text(r, 'stage', 'event_type') || log.action)];
    const order = text(r, 'order_id') || (canonical(log.resource_type ?? '') === 'ORDER' ? log.resource_id ?? '' : '');
    if (!order || !stage || canonical(log.status) !== 'SUCCESS')
        return null;
    return { id: log.id, order, mission: text(r, 'mission_id'), drone: text(r, 'drone_id'), hub: text(r, 'hub_id'), actor: text(r, 'technician_name', 'technician_id') || log.user_email || log.user_id || '', at: validTime(text(r,'recorded_at','timestamp') || log.created_at), stage, photos: imageUrls(r), checklist: r.checklist, note: text(r, 'note'), details: r };
}
export interface BatterySwap {
    id: number;
    mission: string;
    drone: string;
    hub: string;
    oldBattery: string;
    newBattery: string;
    oldPct?: number;
    newPct?: number;
    at: string;
    actor: string;
}
export function swapEvent(log: ActivityLogItem): BatterySwap | null {
    const r = record(log.details_json);
    const action = canonical(text(r, 'stage', 'event_type') || log.action);
    if (!['SWAP_BATTERY', 'BATTERY_SWAP', 'BATTERY_SWAPPED'].includes(action) || canonical(log.status) !== 'SUCCESS')
        return null;
    const oldBattery = text(r, 'removed_battery_id', 'old_battery_id', 'previous_battery_id'), newBattery = text(r, 'installed_battery_id', 'new_battery_id');
    if (!oldBattery || !newBattery)
        return null;
    return { id: log.id, mission: text(r, 'mission_id') || (canonical(log.resource_type ?? '') === 'MISSION' ? log.resource_id ?? '' : ''), drone: text(r, 'drone_id'), hub: text(r, 'hub_id'), oldBattery, newBattery, oldPct: number(r, 'battery_pct_before', 'removed_battery_pct', 'old_battery_pct'), newPct: number(r, 'battery_pct_after', 'installed_battery_pct', 'new_battery_pct'), at: validTime(text(r, 'timestamp', 'recorded_at') || log.created_at), actor: text(r, 'technician_name', 'technician_id') || log.user_email || log.user_id || '' };
}
export interface ReadWindow<T> {
    items: T[];
    partial: boolean;
}
/** New fleet-wide lists use offset pagination. Stop on repeated pages or a bounded window. */
export async function readAdminHistory(path: string, keys: string[], identity: (r: RecordData) => string, filters: Record<string,string> = {}, limit = 100, stopWhen?: (r: RecordData) => boolean): Promise<ReadWindow<RecordData>> {
    const unique = new Map<string,RecordData>();
    for (let page=0;page<50;page++) {
        const params=new URLSearchParams({...Object.fromEntries(Object.entries(filters).filter(([,v])=>v)),limit:String(limit),offset:String(page*limit)});
        const payload=await adminRequest<unknown>(`${path}?${params}`);
        const list=rows(payload,keys).map(record); let added=0;
        for(const r of list){const key=identity(r);if(!key)throw new Error('History record has no identifier.');if(!unique.has(key)){unique.set(key,r);added++;}if(stopWhen?.(r))return {items:[...unique.values()],partial:false};}
        const total=number(record(payload),'total','total_count')??number(unwrap(payload),'total','total_count');
        if(!list.length)return {items:[...unique.values()],partial:total!==undefined&&unique.size<total};
        if(!added)return {items:[...unique.values()],partial:true};
        if(total!==undefined?unique.size>=total:list.length<limit)return {items:[...unique.values()],partial:false};
    }
    return {items:[...unique.values()],partial:true};
}
export const packageIndex=()=>readAdminHistory('/admin/orders/package-history',['orders','package_history'],r=>text(r,'order_id','id'));
export const fleetAlerts=(drone='')=>readAdminHistory('/admin/fleet/maintenance-alerts',['alerts','maintenance_alerts'],r=>text(r,'id','alert_id'),{drone_id:drone});
export const fleetWorkOrders=async(drone=''):Promise<ReadWindow<HistoryWork>>=>{const result=await readAdminHistory('/admin/fleet/work-orders',['work_orders'],r=>text(r,'id','work_order_id'),{drone_id:drone});return {items:result.items.map(r=>mapWork(r,drone)),partial:result.partial};};
// Cap history scan and expose truncation; never infer missing evidence from an empty page.
export async function readLogs(resourceType?: string, action?: string): Promise<ReadWindow<ActivityLogItem>> {
    const first = await adminLogsApi.activity({ page: 1, page_size: 50, resource_type: resourceType, action, status: 'success' });
    const size = first.page_size || 50, totalPages = Math.max(1, Math.ceil(first.total / size)), pages = Math.min(100, totalPages);
    const remaining = await limitedMap(Array.from({ length: pages - 1 }, (_, i) => i + 2), page => adminLogsApi.activity({ page, page_size: size, resource_type: resourceType, action, status: 'success' }));
    const unique = new Map(first.items.map(l => [l.id, l]));
    for (const result of remaining)
        if (result.status === 'fulfilled')
            for (const item of result.value.items)
                unique.set(item.id, item);
    return { items: [...unique.values()], partial: pages < totalPages || remaining.some(r => r.status === 'rejected') || unique.size < first.total };
}
/** The document exposes per-order proof, not a global proof-image endpoint.
 * Use logs for the index; request actual proof only on detail / selected mission. */
export async function packageHistory() { const data = await readLogs('order'); return { items: data.items.map(packageEvent).filter((x): x is HistoryEvent => x !== null), partial: data.partial }; }
export async function orderProofHistory(id: string): Promise<ReadWindow<HistoryEvent> & { order: RecordData }> {
    const payload = await adminRequest<unknown>(`/admin/orders/${encodeURIComponent(id)}/proof-images`);
    const detail=unwrap(payload);
    if(text(detail,'order_id')&&text(detail,'order_id')!==id)throw new Error('Order identifier does not match.');
    const list = rows(payload, ['proof_images', 'order_proof_images', 'proof_images_json']);
    return { order: detail, items: list.map((item, i) => { const r = record(item); const stage = text(r, 'stage'); return { id: i + 1, order: id, mission: text(r,'mission_id'), drone: text(r,'drone_id'), hub: text(r,'hub_id'), actor: text(r,'technician_name','technician_id'), at: validTime(text(r,'recorded_at','timestamp')), stage: stages[canonical(stage)] || stage || 'Handling evidence', photos: imageUrls(r), checklist: r.checklist, note: text(r,'note'), details: r }; }), partial: false };
}
export async function missionProofHistory(ids: string[]): Promise<ReadWindow<HistoryEvent>> {
    if (!ids.length) return {items: [], partial: true};
    const results = await limitedMap([...new Set(ids)], orderProofHistory);
    const ok = results.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof orderProofHistory>>> => r.status === 'fulfilled');
    if (!ok.length) throw (results[0] as PromiseRejectedResult).reason;
    return { items: ok.flatMap(r => r.value.items).map((e,i) => ({...e,id:i+1})), partial: ok.length !== results.length || ok.some(r => r.value.partial) };
}
export function mapSwap(r: RecordData, i: number): BatterySwap | null {
    if (!['SWAP','BATTERY_SWAPPED','SWAP_BATTERY','BATTERY_SWAP'].includes(canonical(text(r,'action','stage')))) return null;
    const oldBattery = text(r,'removed_battery_id'), newBattery = text(r,'installed_battery_id');
    if (!oldBattery || !newBattery) return null;
    return { id: number(r,'id') ?? i+1, mission: text(r,'mission_id'), drone: text(r,'drone_id'), hub: text(r,'hub_id'), oldBattery, newBattery, oldPct: number(r,'battery_pct_before'), newPct: number(r,'battery_pct_after'), at: validTime(text(r,'recorded_at','timestamp')), actor: text(r,'technician_name','technician_id') };
}
export function dedupSwaps(items: BatterySwap[]): BatterySwap[] {
    const unique = new Map<string,BatterySwap>();
    for (const s of items) {
        // The same event is logged against both batteries with the same timestamp.
        const key = s.at ? JSON.stringify([s.drone,s.oldBattery,s.newBattery,Date.parse(s.at)]) : `id:${s.id}`;
        const previous = unique.get(key);
        unique.set(key, previous ? {...previous, mission: previous.mission || s.mission, hub: previous.hub || s.hub, actor: previous.actor || s.actor, oldPct: previous.oldPct ?? s.oldPct, newPct: previous.newPct ?? s.newPct} : s);
    }
    return [...unique.values()].map((s,i)=>({...s,id:i+1}));
}
export async function droneBatteryHistory(drone: string): Promise<ReadWindow<BatterySwap>> {
    const payload = await adminRequest<unknown>(`/admin/fleet/drones/${encodeURIComponent(drone)}/battery-history`);
    const list = rows(payload,['history','battery_history']);
    const total = number(record(payload),'total','total_count') ?? number(unwrap(payload),'total','total_count');
    return { items: dedupSwaps(list.map((v,i)=>mapSwap({...record(v),drone_id: text(record(v),'drone_id') || drone},i)).filter((v): v is BatterySwap => v !== null)), partial: total !== undefined && total > list.length };
}
export async function batteryUsageHistory(battery: string): Promise<ReadWindow<RecordData>> {
    const payload = await adminRequest<unknown>(`/admin/fleet/batteries/${encodeURIComponent(battery)}/history`);
    const list = rows(payload,['history','battery_history']).map(record);
    const total = number(record(payload),'total','total_count') ?? number(unwrap(payload),'total','total_count');
    return {items:list,partial:total !== undefined && total > list.length};
}
export async function swapHistory(drone?: string, battery?: string): Promise<ReadWindow<BatterySwap>> {
    if (drone) return droneBatteryHistory(drone);
    if (battery) {
        const usage = await batteryUsageHistory(battery);
        const ids = [...new Set(usage.items.map(r=>text(r,'drone_id')).filter(Boolean))];
        const results = await limitedMap(ids,droneBatteryHistory);
        const ok = results.filter((r): r is PromiseFulfilledResult<ReadWindow<BatterySwap>>=>r.status==='fulfilled');
        if (results.length && !ok.length) throw (results[0] as PromiseRejectedResult).reason;
        return {items:dedupSwaps(ok.flatMap(r=>r.value.items).filter(s=>s.oldBattery===battery||s.newBattery===battery)),partial:usage.partial||ok.length!==results.length||ok.some(r=>r.value.partial)||usage.items.some(r=>canonical(text(r,'action'))==='BATTERY_SWAPPED'&&!text(r,'drone_id'))};
    }
    // No global swap endpoint is documented; use the indexed audit events for the fleet-wide view.
    const data = await readLogs('battery','BATTERY_SWAPPED');
    return {items:dedupSwaps(data.items.map(swapEvent).filter((s): s is BatterySwap=>s!==null)),partial:data.partial};
}
export async function alertHistory() { return readLogs('maintenance_alert'); }
export interface HistoryWork {
    id: string;
    drone: string;
    hub: string;
    code: string;
    status: string;
    source: string;
    issue: string;
    technician: string;
    updated: string;
    raw: RecordData;
}
export function mapWork(v: unknown, drone = ''): HistoryWork { const r = unwrap(v); return { id: text(r, 'id', 'work_order_id'), drone: text(r, 'drone_id') || drone, hub: text(r, 'hub_id'), code: text(r, 'work_order_code', 'code', 'id', 'work_order_id'), status: text(r, 'status'), source: text(r, 'source', 'alert_source', 'trigger_type'), issue: text(r, 'issue_description', 'issue'), technician: text(r, 'technician_name', 'assigned_technician_name', 'assigned_to', 'technician_id'), updated: text(r, 'updated_at', 'created_at'), raw: r }; }
export async function limitedMap<T, R>(values: T[], fn: (v: T) => Promise<R>, workers = 4): Promise<PromiseSettledResult<R>[]> { const result: PromiseSettledResult<R>[] = []; let i = 0; await Promise.all(Array.from({ length: Math.min(workers, values.length) }, async () => { while (i < values.length) {
    const n = i++;
    try {
        result[n] = { status: 'fulfilled', value: await fn(values[n]) };
    }
    catch (reason) {
        result[n] = { status: 'rejected', reason };
    }
} })); return result; }
// No fleet-wide work-order list is documented. Never fan out to every drone here.
export async function workHistory(drone: string): Promise<ReadWindow<HistoryWork>> {
    if (!drone) throw new Error('Select a drone to load work orders.');
    const items = (await adminOperationsApi.droneWorkOrders(drone)).map(w => mapWork(w, drone)).filter(w => w.id);
    return { items, partial: false };
}
export async function workHistoryDrones() {
    const drones = await adminOperationsApi.drones();
    const rank = (status: string) => /maintenance|repair|inspection|incident/i.test(status) ? 0 : 1;
    return [...new Map(drones.filter(d => d.id).map(d => [d.id, d])).values()]
        .sort((a,b) => rank(a.status || '') - rank(b.status || '') || a.id.localeCompare(b.id));
}
/** Merge only non-empty data. A sparse detail response must not erase list fields. */
const hasWorkValue = (v: unknown): boolean => v != null && (typeof v !== 'string' || Boolean(v.trim())) && (!Array.isArray(v) || v.length > 0);
function mergeWorkFields(base: RecordData, preferred: RecordData): RecordData {
    return {...base,...Object.fromEntries(Object.entries(preferred).filter(([,v])=>hasWorkValue(v)))};
}
/** Join on work_order_id, never on the drone's current hub or the alert's own id. */
export function enrichWork(w: HistoryWork, alert: RecordData = {}): HistoryWork {
    if(text(alert,'work_order_id')!==w.id) return w;
    const r={...w.raw};
    for(const k of ['hub_id','hub_name','source','mission_id','incident_id']) {
        if(!text(r,k)&&text(alert,k))r[k]=alert[k];
    }
    if(!text(r,'alert_id','maintenance_alert_id'))r.maintenance_alert_id=text(alert,'id','alert_id');
    if(!text(r,'issue','issue_description'))r.issue_description=text(alert,'description','title');
    if(!text(r,'action_taken','corrective_action'))r.action_taken=text(alert,'work_order_action');
    if(!text(r,'status'))r.status=text(alert,'work_order_status');
    if((text(r,'incident_id')||canonical(text(r,'source'))==='INCIDENT') && !text(record(r.incident??r.related_incident),'description','message')) {
        r.related_incident=mergeWorkFields({description:text(alert,'description','title')},record(r.incident??r.related_incident));
    }
    return mapWork(r,w.drone);
}
export async function workDetail(id: string): Promise<HistoryWork & { supplementalIncomplete: boolean }> {
    const detailResult=await Promise.allSettled([adminOperationsApi.workOrderDetail(id)]).then(([result])=>result);
    const detail=detailResult.status==='fulfilled'?mapWork(detailResult.value):undefined;
    if(detail && detail.id!==id) throw new Error('Work order identifier does not match.');
    const byId=(r:RecordData)=>text(r,'id','work_order_id')===id;
    const listResult=await Promise.allSettled([readAdminHistory('/admin/fleet/work-orders',['work_orders'],r=>text(r,'id','work_order_id'),{drone_id:detail?.drone??''},100,byId)]).then(([result])=>result);
    const listed=listResult.status==='fulfilled'?listResult.value.items.find(byId):undefined;
    if(!detail&&!listed) {
        if(detailResult.status==='rejected')throw detailResult.reason;
        throw new Error('Work order not found.');
    }
    const combined=mergeWorkFields(listed??{},detail?.raw??{});
    // Normalize aliases before the alert join; preserve the detail's display code.
    const primary=detail?.raw??{};
    for(const [key,...aliases] of [['issue_description','issue'],['action_taken','corrective_action'],['completed_at','resolved_at'],['resulting_drone_status','resulting_status','drone_status_after'],['technician_name','assigned_technician_name']]) {
        const value=text(primary,key,...aliases)||text(combined,key,...aliases);
        if(value)combined[key]=value;
    }
    const work=mapWork(combined,detail?.drone);
    const alertId=text(combined,'alert_id','maintenance_alert_id');
    const matchesAlert=(r:RecordData)=>text(r,'work_order_id')===id;
    const exactAlert=(r:RecordData)=>matchesAlert(r)&&(!alertId||text(r,'id','alert_id')===alertId);
    const alertResult=await Promise.allSettled([readAdminHistory('/admin/fleet/maintenance-alerts',['alerts','maintenance_alerts'],r=>text(r,'id','alert_id'),{drone_id:work.drone},100,exactAlert)]).then(([result])=>result);
    const alert=alertResult.status==='fulfilled'?alertResult.value.items.find(exactAlert):undefined;
    return {...enrichWork(work,alert),supplementalIncomplete:detailResult.status==='rejected'||listResult.status==='rejected'||!listed||alertResult.status==='rejected'||(alertResult.status==='fulfilled'&&alertResult.value.partial)};
}
export async function maintenanceDue() { const result = await adminOperationsApi.maintenanceDue(); return rows(result, ['drones']).map(record); }

/** Map only photo-level metadata. Work-order completion is not a photo timestamp. */
export function workEvidenceFromRecord(id: string, source: RecordData): HistoryEvent[] {
    const items: HistoryEvent[] = [];
    const labels: Record<string,string> = { BEFORE:'Before maintenance', DURING:'During maintenance', AFTER:'After maintenance', PARTS_REPLACED:'Replacement parts', INCIDENT_RECOVERY:'Recovery' };
    function add(value: unknown, fallback: string) {
        const r = typeof value === 'string' ? {proof_image_url:value} : record(value);
        const photos = imageUrls(r);
        if (!photos.length) return;
        const stage = labels[canonical(text(r,'type','stage'))] || fallback;
        items.push({id:items.length+1,workOrder:id,order:'',mission:text(r,'mission_id')||text(source,'mission_id'),drone:text(r,'drone_id')||text(source,'drone_id'),hub:text(r,'hub_id')||text(source,'hub_id'),actor:text(r,'technician_name','technician_id')||text(source,'technician_name','technician_id'),at:validTime(text(r,'recorded_at','timestamp')),stage,photos,checklist:null,note:text(r,'description','note'),details:r});
    }
    for(const key of ['proof_images','proof_images_json']) {
        const list=source[key]; if(Array.isArray(list))for(const item of list)add(item,'Maintenance evidence');
    }
    for(const key of ['parts_replaced_images','parts_replaced_proof_json']) {
        const list=source[key]; if(Array.isArray(list))for(const item of list)add(item,'Replacement parts');
    }
    for(const [key,label] of [['before','Before maintenance'],['during','During maintenance'],['after','After maintenance']]) {
        const list=source[`${key}_photo_urls`]??source[`${key}_photos`];
        if(Array.isArray(list))for(const item of list)add(item,label);
    }
    // Older responses can provide only a URL; use explicit photo metadata if present.
    add({proof_image_url:source.proof_image_url,photo_url:source.photo_url,image_url:source.image_url,photo_urls:source.photo_urls,proof_image_urls:source.proof_image_urls,recorded_at:source.proof_image_recorded_at,description:source.proof_image_description,note:source.proof_image_note},'Maintenance evidence');
    add({proof_image_url:source.parts_replaced_proof_url,recorded_at:source.parts_replaced_proof_recorded_at,description:source.parts_replaced_proof_description,note:source.parts_replaced_proof_note},'Replacement parts');
    // When included in a response, match inspection logs to this exact work order and photo.
    for(const entry of Array.isArray(source.activity_logs)?source.activity_logs:[]) {
        const log=record(entry), details=record(log.details_json??log.details);
        if(text(details,'work_order_id')!==id)continue;
        const metadata={recorded_at:text(details,'recorded_at','timestamp')||text(log,'created_at'),note:text(details,'note','proof_image_note'),description:text(details,'proof_image_description'),technician_id:text(details,'technician_id'),technician_name:text(details,'technician_name'),hub_id:text(details,'hub_id'),mission_id:text(details,'mission_id')};
        add({...metadata,proof_image_url:details.proof_image_url},'Maintenance evidence');
        add({...metadata,proof_image_url:details.parts_replaced_proof_url,note:text(details,'parts_replaced_proof_note'),description:text(details,'parts_replaced_proof_description')},'Replacement parts');
    }
    return items;
}
/** Deduplicate by exact URL while preserving each image's own metadata. */
export function combineWorkEvidence(...sources: HistoryEvent[][]): HistoryEvent[] {
    const byUrl=new Map<string,HistoryEvent>();
    for(const event of sources.flat())for(const url of event.photos){
        const old=byUrl.get(url);
        if(!old){byUrl.set(url,{...event,photos:[url]});continue;}
        byUrl.set(url,{...old,at:old.at||event.at,note:old.note||event.note,actor:old.actor||event.actor,hub:old.hub||event.hub,mission:old.mission||event.mission,stage:old.stage==='Maintenance evidence'?event.stage:old.stage,details:mergeWorkFields(event.details,old.details)});
    }
    return [...byUrl.values()].map((event,i)=>({...event,id:i+1}));
}
/** Dedicated audit endpoint: single-image fields and typed proof arrays are both supported. */
export async function workEvidenceHistory(id: string): Promise<ReadWindow<HistoryEvent> & { audit: RecordData }> {
    const audit = unwrap(await adminRequest<unknown>(`/admin/fleet/work-orders/${encodeURIComponent(id)}/proof-images`));
    if (!Object.keys(audit).some(k=>['work_order_id','proof_images','proof_images_json','parts_replaced_images','parts_replaced_proof_json','proof_image_url','parts_replaced_proof_url','inspection_items','status_logs'].includes(k))) throw new Error('Unable to read work order evidence.');
    if (text(audit,'work_order_id') && text(audit,'work_order_id') !== id) throw new Error('Work order identifier does not match.');
    return {items:combineWorkEvidence(workEvidenceFromRecord(id,audit)),partial:false,audit};
}
