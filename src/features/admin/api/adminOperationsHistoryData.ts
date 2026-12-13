import { adminOperationsApi, adminRequest } from './adminOperationsApi';
import { canonical, record, text, number, actualStartBatteryPct, validTime, rows, imageUrls, recordedLeg, limitedMap, readAdminHistory, mapMission, getMission, orderProofHistory, type HistoryEvent, type HistoryMission, type ReadWindow, type RecordData } from './adminHistoryApi';

export interface BatteryUse { mission: string; drone: string; leg: string; sequence?: number; from: string; to: string; fromName: string; toName: string; battery: string; startPct?: number; actualStartPct?: number; at: string; departed: string; arrived: string; actor: string; actorName: string; action: string; }
export function mapBatteryUse(value: unknown, drone = ''): BatteryUse | null {
    const outer = record(value), r = {...record(outer.details), ...record(outer.details_json), ...outer};
    const action = canonical(text(r, 'stage', 'action'));
    if (!['INSTALL','SWAP','BATTERY_INSTALLED_ON_DRONE','BATTERY_SWAPPED','BATTERY_SWAP','SWAP_BATTERY'].includes(action)) return null;
    const mission = text(r,'mission_id'), battery = text(r,'installed_battery_id','new_battery_id') || (action.includes('SWAP') ? '' : text(r,'battery_id'));
    if (!mission || !battery) return null;
    return {mission, drone: text(r,'drone_id') || drone, leg: text(r,'leg_id','mission_leg_id'), sequence: number(r,'leg_sequence_no','sequence_no'), from: text(r,'from_hub_id','hub_id'), to: text(r,'to_hub_id'), fromName: text(r,'from_hub_name','hub_name'), toName: text(r,'to_hub_name'), battery, startPct: number(r,'battery_pct_begin','battery_pct_after','installed_battery_pct'), actualStartPct: actualStartBatteryPct(r), at: validTime(text(r,'recorded_at','timestamp','leg_started_at')), departed: validTime(text(r,'leg_started_at','departed_at')), arrived: validTime(text(r,'leg_completed_at','arrived_at')), actor: text(r,'technician_id','user_id'), actorName: text(r,'technician_name'), action: action.includes('SWAP')?(!text(r,'removed_battery_id')||text(r,'removed_battery_id')===battery?'Battery used':'Battery swap'):'Battery installed'};
}
export function uniqueUses(items: BatteryUse[]): BatteryUse[] {
    const map = new Map<string,BatteryUse>();
    for (const e of items) { const key = JSON.stringify([e.mission,e.drone,e.leg||e.sequence||'',e.battery,e.at,e.action]); const prev = map.get(key); map.set(key, prev ? {...prev, actor:prev.actor||e.actor, actorName:prev.actorName||e.actorName, from:prev.from||e.from,to:prev.to||e.to, startPct:prev.startPct??e.startPct, actualStartPct:prev.actualStartPct??e.actualStartPct} : e); }
    return [...map.values()].sort((a,b)=>(a.sequence??Infinity)-(b.sequence??Infinity)||(Date.parse(a.at)||0)-(Date.parse(b.at)||0));
}
export async function droneUses(drone: string): Promise<ReadWindow<BatteryUse>> {return fleetUses(drone);}
// Filter by battery only after grouping full mission legs, so route and counts are not truncated.
export async function fleetUses(drone?: string, battery?: string): Promise<ReadWindow<BatteryUse>> {
    const result=await readAdminHistory('/admin/fleet/battery-history',['history','battery_history'],r=>JSON.stringify([text(r,'mission_id'),text(r,'drone_id'),text(r,'leg_id','leg_sequence_no'),text(r,'installed_battery_id'),text(r,'recorded_at'),text(r,'action')]),{drone_id:drone??''},500);
    const items=uniqueUses(result.items.map(v=>mapBatteryUse(v,drone)).filter((v):v is BatteryUse=>v!==null));
    const matching=new Set(items.filter(e=>e.battery===battery).map(e=>JSON.stringify([e.mission,e.drone])));
    return {items:battery?items.filter(e=>matching.has(JSON.stringify([e.mission,e.drone]))):items,partial:result.partial||result.items.some(v=>!mapBatteryUse(v,drone))};
}
export function groupUses(items: BatteryUse[]) {
    const groups=new Map<string,BatteryUse[]>();
    for(const e of items){const key=JSON.stringify([e.mission,e.drone]); groups.set(key,[...(groups.get(key)??[]),e]);}
    return [...groups.values()].map(v=>{const entries=uniqueUses(v), first=entries[0], last=entries.at(-1)!;return {id:first.mission,drone:first.drone,entries,at:first.departed||first.at,from:first.from,fromName:first.fromName,to:last.to,toName:last.toName,batteries:new Set(entries.map(e=>e.battery)).size,technicians:new Set(entries.map(e=>e.actor).filter(Boolean)).size,legs:new Set(entries.map(e=>e.leg||e.sequence).filter(Boolean)).size};});
}
export type BatteryGroup=ReturnType<typeof groupUses>[number];
export function missionLegUses(m:HistoryMission, uses:BatteryUse[]): BatteryUse[]{
    const actual=uniqueUses(uses.filter(e=>e.mission===m.id&&(!m.drone||!e.drone||e.drone===m.drone)).map(e=>{
        const exact=m.legs.find(l=>e.leg&&l.id===e.leg);
        const l=exact||m.legs.find(l=>e.sequence!==undefined&&l.sequence===e.sequence);
        // Do not transfer a takeoff percentage between different leg IDs or batteries.
        // Sequence matching may enrich presentation but is not proof of a matching snapshot.
        const sameBattery=Boolean(l?.battery&&l.battery===e.battery);
        const actualStartPct=exact&&sameBattery
            ? exact.actualStartPct??e.actualStartPct
            : !m.legs.length&&e.leg&&e.battery ? e.actualStartPct : undefined;
        return l?{...e,leg:e.leg||l.id,sequence:e.sequence??l.sequence,from:e.from||l.from,to:e.to||l.to,departed:e.departed||l.departed,arrived:e.arrived||l.arrived,startPct:e.startPct??l.startPct,actualStartPct}:{...e,actualStartPct};
    }));
    const missing=m.legs.filter(recordedLeg).filter(l=>!actual.some(e=>e.leg===l.id||(e.sequence!==undefined&&e.sequence===l.sequence)||(!e.leg&&e.from===l.from&&e.to===l.to))).map(l=>({mission:m.id,drone:m.drone,leg:l.id,sequence:l.sequence,from:l.from,to:l.to,fromName:'',toName:'',battery:l.battery,startPct:l.startPct,actualStartPct:l.actualStartPct,at:'',departed:l.departed,arrived:l.arrived,actor:'',actorName:'',action:''}));
    return uniqueUses([...actual,...missing]);
}
const stageLabels:Record<string,string>={PACKAGE_RECEIVED_AT_ORIGIN_HUB:'Package received',PACKAGE_LOADED_TO_DRONE:'Package loaded',PACKAGE_UNLOADED_FROM_DRONE:'Package unloaded',CUSTOMER_PICKUP_CONFIRMED:'Handed over',DRONE_CHECKIN_RELAY:'Check-in',DRONE_CHECKOUT_RELAY:'Check-out',BUNDLE_ORDERS:'Order bundling',ORDER_BUNDLING:'Order bundling',ORDERS_BUNDLED:'Order bundling'};
export function mapProof(value:unknown, mission:string):HistoryEvent[]{
    const envelope=record(value); if(text(envelope,'mission_id')&&text(envelope,'mission_id')!==mission)throw new Error('Mission identifier does not match.');
    return rows(value,['proof_images','order_proof_images','proof_images_json']).flatMap((v,i)=>{const r=record(v), stage=canonical(text(r,'stage','action'));
        if((text(r,'mission_id')&&text(r,'mission_id')!==mission)||!stageLabels[stage])return [];
        return [{id:i+1,order:text(r,'order_id'),mission,drone:text(r,'drone_id'),hub:text(r,'hub_id'),actor:text(r,'technician_name','technician_id'),at:validTime(text(r,'recorded_at','timestamp')),stage:stageLabels[stage],photos:imageUrls(r),checklist:r.checklist,note:text(r,'note'),details:r}];});
}
export async function missionImages(id:string):Promise<ReadWindow<HistoryEvent>>{return {items:mapProof(await adminRequest<unknown>(`/operator/missions/${encodeURIComponent(id)}/proof-images`),id),partial:false};}
export const sharedProof=(e:HistoryEvent)=>['DRONE_CHECKIN_RELAY','DRONE_CHECKOUT_RELAY'].includes(canonical(text(e.details,'stage')));
export function combineProof(events:HistoryEvent[]):HistoryEvent[]{
    const unique=new Map<string,HistoryEvent>();
    for(const e of events){const stage=canonical(text(e.details,'stage','action'));if(/BATTERY/.test(stage))continue;
        const leg=text(e.details,'leg_id','arrival_leg_id');const existing=[...unique].find(([,p])=>p.order===e.order&&p.hub===e.hub&&canonical(text(p.details,'stage','action'))===stage&&p.at===e.at&&(!p.mission||!e.mission||p.mission===e.mission)&&(!text(p.details,'leg_id','arrival_leg_id')||!leg||text(p.details,'leg_id','arrival_leg_id')===leg)&&p.photos.some(url=>e.photos.includes(url)));const key=existing?.[0]??JSON.stringify([e.mission,e.order,e.hub,stage||e.stage,e.at,leg,e.at?'':e.photos]);const prev=unique.get(key);unique.set(key,prev?{...prev,mission:prev.mission||e.mission,details:{...e.details,...prev.details,technician_name:text(prev.details,'technician_name')||text(e.details,'technician_name')},photos:[...new Set([...prev.photos,...e.photos])],actor:prev.actor||e.actor,note:prev.note||e.note,checklist:prev.checklist??e.checklist}:e);}
    return [...unique.values()].sort((a,b)=>(Date.parse(a.at)||0)-(Date.parse(b.at)||0)).map((e,i)=>({...e,id:i+1}));
}
export async function missionOrderImages(m:HistoryMission, includePickup = false):Promise<ReadWindow<HistoryEvent>>{
    const result=await limitedMap(m.orderIds,orderProofHistory);const ok=result.filter((r):r is PromiseFulfilledResult<Awaited<ReturnType<typeof orderProofHistory>>>=>r.status==='fulfilled');
    if(result.length&&!ok.length)throw (result[0] as PromiseRejectedResult).reason;
    const stage=(e:HistoryEvent)=>canonical(text(e.details,'stage'));
    const items=ok.flatMap(r=>{
        const history=r.value.items;
        return history.filter(e=>{
            if(stage(e)!=='CUSTOMER_PICKUP_CONFIRMED')return e.mission===m.id||(!e.mission&&stage(e)==='PACKAGE_RECEIVED_AT_ORIGIN_HUB');
            if(!includePickup||!m.orderIds.includes(e.order))return false;
            if(e.mission)return e.mission===m.id;
            // A pickup without a mission ID is safe to show only when the last
            // recorded unload for this order explicitly belongs to this mission.
            if(!e.hub||e.hub!==m.destination||!e.at)return false;
            const at=Date.parse(e.at);
            const unloads=history.filter(p=>p.order===e.order&&p.hub===e.hub&&stage(p)==='PACKAGE_UNLOADED_FROM_DRONE'&&p.at&&Date.parse(p.at)<=at);
            const latest=Math.max(...unloads.map(p=>Date.parse(p.at)));
            const anchors=unloads.filter(p=>Date.parse(p.at)===latest);
            return anchors.length>0&&anchors.every(p=>p.mission===m.id);
        });
    });
    return {items:combineProof(items),partial:ok.length!==result.length||ok.some(r=>r.value.partial)};
}
export async function getOrderDetail(id:string):Promise<RecordData>{
    const payload=record(await adminRequest<unknown>(`/operator/orders/${encodeURIComponent(id)}`));const r=record(payload.data??payload.order??payload);
    if(text(r,'id','order_id')!==id)throw new Error('Order identifier does not match.');return r;
}
/** The new package history endpoint contains receiver and order milestones. */
export async function getPackageHistoryRecord(id:string):Promise<RecordData>{
    const match=(r:RecordData)=>text(r,'order_id','id')===id;
    const result=await readAdminHistory('/admin/orders/package-history',['orders','package_history'],r=>text(r,'order_id','id'),{},100,match);
    return result.items.find(match)??{};
}
export function orderMilestones(r:RecordData,events:HistoryEvent[]){
    const milestones=record(r.milestones);
    const at=(stage:string,hub:string)=>events.filter(e=>canonical(text(e.details,'stage'))===stage&&(!hub||e.hub===hub)&&e.at).map(e=>e.at).sort((a,b)=>Date.parse(a)-Date.parse(b))[0]||'';
    const origin=text(r,'origin_hub_id')||text(record(r.origin_hub),'id'),destination=text(r,'destination_hub_id')||text(record(r.destination_hub),'id');
    const first=(...times:string[])=>times.map(validTime).find(Boolean)||'';
    return {
        received:first(text(milestones,'received_at_origin'),text(record(r.originPackage),'received_at'),text(r,'origin_received_at'),at('PACKAGE_RECEIVED_AT_ORIGIN_HUB',origin)),
        destination:first(text(milestones,'unloaded_from_drone'),text(r,'destination_received_at'),text(r,'arrival_confirmed_at'),destination?at('PACKAGE_UNLOADED_FROM_DRONE',destination):''),
        pickup:first(text(milestones,'customer_pickup'),text(r,'picked_up_at','customer_pickup_at','collected_at','recipient_collected_at'),at('CUSTOMER_PICKUP_CONFIRMED',destination)),
    };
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
