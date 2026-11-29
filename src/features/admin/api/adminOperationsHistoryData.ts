import { adminOperationsApi, adminRequest } from './adminOperationsApi';
import { adminLogsApi } from './adminLogsApi';
import { canonical, record, text, number, validTime, rows, imageUrls, recordedLeg, limitedMap, mapMission, getMission, orderProofHistory, type HistoryEvent, type HistoryMission, type ReadWindow, type RecordData } from './adminHistoryApi';

export interface BatteryUse { mission: string; drone: string; leg: string; sequence?: number; from: string; to: string; fromName: string; toName: string; battery: string; startPct?: number; at: string; departed: string; arrived: string; actor: string; actorName: string; action: string; }
export function mapBatteryUse(value: unknown, drone = ''): BatteryUse | null {
    const outer = record(value), r = {...record(outer.details), ...record(outer.details_json), ...outer};
    const action = canonical(text(r, 'stage', 'action'));
    if (!['INSTALL','SWAP','BATTERY_INSTALLED_ON_DRONE','BATTERY_SWAPPED','BATTERY_SWAP','SWAP_BATTERY'].includes(action)) return null;
    const mission = text(r,'mission_id'), battery = text(r,'installed_battery_id','new_battery_id') || (action.includes('SWAP') ? '' : text(r,'battery_id'));
    if (!mission || !battery) return null;
    return {mission, drone: text(r,'drone_id') || drone, leg: text(r,'leg_id','mission_leg_id'), sequence: number(r,'leg_sequence_no','sequence_no'), from: text(r,'from_hub_id','hub_id'), to: text(r,'to_hub_id'), fromName: text(r,'from_hub_name','hub_name'), toName: text(r,'to_hub_name'), battery, startPct: number(r,'battery_pct_begin','battery_pct_after','installed_battery_pct'), at: validTime(text(r,'recorded_at','timestamp','leg_started_at')), departed: validTime(text(r,'leg_started_at','departed_at')), arrived: validTime(text(r,'leg_completed_at','arrived_at')), actor: text(r,'technician_id','user_id'), actorName: text(r,'technician_name'), action: action.includes('SWAP')?'Battery swap':'Battery installed'};
}
export function uniqueUses(items: BatteryUse[]): BatteryUse[] {
    const map = new Map<string,BatteryUse>();
    for (const e of items) { const key = JSON.stringify([e.mission,e.drone,e.leg||e.sequence||'',e.battery,e.at,e.action]); const prev = map.get(key); map.set(key, prev ? {...prev, actor:prev.actor||e.actor, actorName:prev.actorName||e.actorName, from:prev.from||e.from,to:prev.to||e.to, startPct:prev.startPct??e.startPct} : e); }
    return [...map.values()].sort((a,b)=>(a.sequence??Infinity)-(b.sequence??Infinity)||(Date.parse(a.at)||0)-(Date.parse(b.at)||0));
}
export async function droneUses(drone: string): Promise<ReadWindow<BatteryUse>> {
    const payload = await adminRequest<unknown>(`/admin/fleet/drones/${encodeURIComponent(drone)}/battery-history`);
    const list = rows(payload,['history','battery_history']); const items = list.map(v=>mapBatteryUse(v,drone)).filter((v):v is BatteryUse=>v!==null);
    const total = number(record(payload),'total','total_count');
    return {items:uniqueUses(items),partial:(total!==undefined && total>list.length)||list.some(v=>{const r=record(v);return /INSTALL|SWAP/i.test(text(r,'stage','action'))&&!mapBatteryUse(v,drone);})};
}
// No verified global history endpoint: read a bounded window of indexed audit logs.
// Never scan every drone automatically. Users can select a drone for authoritative history.
export async function fleetUses(drone?: string, battery?: string): Promise<ReadWindow<BatteryUse>> {
    if (drone) return droneUses(drone);
    if (battery) {
        const payload=await adminRequest<unknown>(`/admin/fleet/batteries/${encodeURIComponent(battery)}/history`);
        const list=rows(payload,['history','battery_history']);
        const ids=[...new Set(list.map(v=>{const r=record(v);return text(r,'drone_id')||text(record(r.details),'drone_id');}).filter(Boolean))];
        const result=await limitedMap(ids.slice(0,12),droneUses);
        const ok=result.filter((r):r is PromiseFulfilledResult<ReadWindow<BatteryUse>>=>r.status==='fulfilled');
        if(result.length&&!ok.length)throw (result[0] as PromiseRejectedResult).reason;
        const authoritative=ok.flatMap(r=>r.value.items);const fallback=list.map(v=>mapBatteryUse(v)).filter((v):v is BatteryUse=>v!==null).filter(v=>!authoritative.some(a=>a.mission===v.mission&&a.battery===v.battery&&a.at===v.at));const items=uniqueUses([...authoritative,...fallback]);
        return {items,partial:ids.length>12||ok.length!==result.length||ok.some(r=>r.value.partial)||list.some(v=>!text(record(v),'drone_id')&&!text(record(record(v).details),'drone_id'))||(number(record(payload),'total','total_count')??list.length)>list.length};
    }
    const result=await limitedMap(['BATTERY_INSTALLED_ON_DRONE','BATTERY_SWAPPED'],async action=>{
        const first=await adminLogsApi.activity({page:1,page_size:50,resource_type:'battery',action,status:'success'});
        const size=first.page_size||50, pages=Math.min(5,Math.ceil(first.total/size));
        const rest=await limitedMap(Array.from({length:Math.max(0,pages-1)},(_,i)=>i+2),page=>adminLogsApi.activity({page,page_size:size,resource_type:'battery',action,status:'success'}));
        const logs=[...first.items,...rest.flatMap(r=>r.status==='fulfilled'?r.value.items:[])];
        const items=logs.map(l=>mapBatteryUse({...record(l.details_json), action:l.action, recorded_at:text(record(l.details_json),'recorded_at','timestamp')||l.created_at, technician_id:text(record(l.details_json),'technician_id')||l.user_id})).filter((v):v is BatteryUse=>v!==null);
        return {items,partial:true}; // logs are not a verified complete per-leg usage source
    });
    const ok=result.filter((r):r is PromiseFulfilledResult<ReadWindow<BatteryUse>>=>r.status==='fulfilled');
    if(!ok.length)throw (result[0] as PromiseRejectedResult).reason;
    return {items:uniqueUses(ok.flatMap(r=>r.value.items)),partial:true};
}
export function groupUses(items: BatteryUse[]) {
    const groups=new Map<string,BatteryUse[]>();
    for(const e of items){const key=JSON.stringify([e.mission,e.drone]); groups.set(key,[...(groups.get(key)??[]),e]);}
    return [...groups.values()].map(v=>{const entries=uniqueUses(v), first=entries[0], last=entries.at(-1)!;return {id:first.mission,drone:first.drone,entries,at:first.departed||first.at,from:first.from,fromName:first.fromName,to:last.to,toName:last.toName,batteries:new Set(entries.map(e=>e.battery)).size,technicians:new Set(entries.map(e=>e.actor).filter(Boolean)).size,legs:new Set(entries.map(e=>e.leg||e.sequence).filter(Boolean)).size};});
}
export type BatteryGroup=ReturnType<typeof groupUses>[number];
export function missionLegUses(m:HistoryMission, uses:BatteryUse[]): BatteryUse[]{
    const actual=uniqueUses(uses.filter(e=>e.mission===m.id).map(e=>{const l=m.legs.find(l=>e.leg&&l.id===e.leg)||m.legs.find(l=>e.sequence!==undefined&&l.sequence===e.sequence);return l?{...e,leg:e.leg||l.id,sequence:e.sequence??l.sequence,from:e.from||l.from,to:e.to||l.to,departed:e.departed||l.departed,arrived:e.arrived||l.arrived,startPct:e.startPct??l.startPct}:e;}));
    const missing=m.legs.filter(recordedLeg).filter(l=>!actual.some(e=>e.leg===l.id||(e.sequence!==undefined&&e.sequence===l.sequence)||(!e.leg&&e.from===l.from&&e.to===l.to))).map(l=>({mission:m.id,drone:m.drone,leg:l.id,sequence:l.sequence,from:l.from,to:l.to,fromName:'',toName:'',battery:l.battery,startPct:l.startPct,at:'',departed:l.departed,arrived:l.arrived,actor:'',actorName:'',action:''}));
    return uniqueUses([...actual,...missing]);
}
const stageLabels:Record<string,string>={PACKAGE_RECEIVED_AT_ORIGIN_HUB:'Package received',PACKAGE_LOADED_TO_DRONE:'Package loaded',PACKAGE_UNLOADED_FROM_DRONE:'Package unloaded',CUSTOMER_PICKUP_CONFIRMED:'Handed over',DRONE_CHECKIN_RELAY:'Check-in',DRONE_CHECKOUT_RELAY:'Check-out',BUNDLE_ORDERS:'Order bundling',ORDER_BUNDLING:'Order bundling',ORDERS_BUNDLED:'Order bundling'};
export function mapProof(value:unknown, mission:string):HistoryEvent[]{
    const envelope=record(value); if(text(envelope,'mission_id')&&text(envelope,'mission_id')!==mission)throw new Error('Mission identifier does not match.');
    return rows(value,['proof_images','order_proof_images','proof_images_json']).flatMap((v,i)=>{const r=record(v), stage=canonical(text(r,'stage','action'));
        if(text(r,'mission_id')!==mission||!stageLabels[stage])return [];
        return [{id:i+1,order:text(r,'order_id'),mission,drone:text(r,'drone_id'),hub:text(r,'hub_id'),actor:text(r,'technician_id','technician_name'),at:validTime(text(r,'recorded_at','timestamp')),stage:stageLabels[stage],photos:imageUrls(r),checklist:r.checklist,note:text(r,'note'),details:r}];});
}
export async function missionImages(id:string):Promise<ReadWindow<HistoryEvent>>{return {items:mapProof(await adminRequest<unknown>(`/operator/missions/${encodeURIComponent(id)}/proof-images`),id),partial:false};}
export const sharedProof=(e:HistoryEvent)=>['DRONE_CHECKIN_RELAY','DRONE_CHECKOUT_RELAY'].includes(canonical(text(e.details,'stage')));
export function combineProof(events:HistoryEvent[]):HistoryEvent[]{
    const unique=new Map<string,HistoryEvent>();
    for(const e of events){const stage=canonical(text(e.details,'stage','action'));if(/BATTERY/.test(stage))continue;
        const key=JSON.stringify([e.mission,e.order,e.hub,stage||e.stage,e.at,text(e.details,'leg_id','arrival_leg_id'),e.at?'':e.photos]);const prev=unique.get(key);unique.set(key,prev?{...prev,photos:[...new Set([...prev.photos,...e.photos])],actor:prev.actor||e.actor,checklist:prev.checklist??e.checklist}:e);}
    return [...unique.values()].sort((a,b)=>(Date.parse(a.at)||0)-(Date.parse(b.at)||0)).map((e,i)=>({...e,id:i+1}));
}
export async function missionOrderImages(m:HistoryMission):Promise<ReadWindow<HistoryEvent>>{
    const result=await limitedMap(m.orderIds,orderProofHistory);const ok=result.filter((r):r is PromiseFulfilledResult<ReadWindow<HistoryEvent>>=>r.status==='fulfilled');
    if(result.length&&!ok.length)throw (result[0] as PromiseRejectedResult).reason;
    return {items:combineProof(ok.flatMap(r=>r.value.items).filter(e=>e.mission===m.id||(!e.mission&&canonical(text(e.details,'stage'))==='PACKAGE_RECEIVED_AT_ORIGIN_HUB')).filter(e=>canonical(text(e.details,'stage'))!=='CUSTOMER_PICKUP_CONFIRMED')),partial:ok.length!==result.length||ok.some(r=>r.value.partial)};
}
export async function getOrderDetail(id:string):Promise<RecordData>{
    const payload=record(await adminRequest<unknown>(`/operator/orders/${encodeURIComponent(id)}`));const r=record(payload.data??payload.order??payload);
    if(text(r,'id','order_id')!==id)throw new Error('Order identifier does not match.');return r;
}
export function orderMissionIds(r:RecordData,events:HistoryEvent[],hint:string):string[]{
    const embedded=Array.isArray(r.missions)?r.missions.map(v=>typeof v==='string'?v:text(record(v),'mission_id','id')):[];
    const ids=Array.isArray(r.mission_ids)?r.mission_ids.filter((v):v is string=>typeof v==='string'):[];
    return [...new Set([hint,text(r,'mission_id','current_mission_id'),text(record(r.mission),'id','mission_id'),...ids,...embedded,...events.map(e=>e.mission)].filter(Boolean))];
}
export async function orderMissions(ids:string[],order:string):Promise<ReadWindow<HistoryMission>>{
    const result=await limitedMap(ids,id=>getMission(id)); const ok=result.filter((r):r is PromiseFulfilledResult<HistoryMission>=>r.status==='fulfilled');
    if(result.length&&!ok.length)throw (result[0] as PromiseRejectedResult).reason;
    const items=ok.map(r=>r.value).filter(m=>m.orderIds.includes(order));return {items,partial:items.length!==ids.length};
}
export async function orderMissionImages(ids:string[],order:string):Promise<ReadWindow<HistoryEvent>>{
    const result=await limitedMap(ids,missionImages);const ok=result.filter((r):r is PromiseFulfilledResult<ReadWindow<HistoryEvent>>=>r.status==='fulfilled');if(result.length&&!ok.length)throw (result[0] as PromiseRejectedResult).reason;
    return {items:combineProof(ok.flatMap(r=>r.value.items).filter(e=>e.order===order||sharedProof(e))),partial:ok.length!==result.length};
}
export const historyDrones=()=>adminOperationsApi.drones();
export async function findOrderMissionIds(order:string):Promise<string[]>{
    const payload=await adminRequest<unknown>('/missions/');
    return rows(payload,['missions']).map(v=>{const r=record(v);const bundled=r.bundled_order_ids??r.bundledOrderIds;return (text(r,'order_id','orderId')===order||(Array.isArray(bundled)&&bundled.includes(order)))?text(r,'mission_id','id','missionId'):'';}).filter(Boolean);
}
export async function missionIndex():Promise<HistoryMission[]>{
    const payload=await adminRequest<unknown>('/missions/');return rows(payload,['missions']).map(v=>mapMission(v));
}
export async function orderIndex():Promise<RecordData[]>{return rows(await adminRequest<unknown>('/operator/orders'),['orders']).map(record);}
