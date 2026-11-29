/** Presentation helpers for Admin history. No planned route data is used. */
export function splitIncidentDescription(value: string): {details:string; checklist:string} {
    const normalized=value
        .replace(/[^\S\r\n]+(?=(?:Order|Drone|Defect Type|Location|Landing Hub|Weather(?: \([^)]*\))?|Inspection Checklist):)/gi,'\n')
        .replace(/[^\S\r\n]+(?=✓)/g,'\n');
    const marker=/(?:^|\n)\s*Inspection Checklist\s*:\s*/i.exec(normalized);
    if(!marker)return {details:normalized.trim(),checklist:''};
    return {details:normalized.slice(0,marker.index).trim(),checklist:normalized.slice(marker.index+marker[0].length).trim()};
}

type Fix={time:number;lat:number;lon:number};
function finite(value:unknown):number|undefined{
    if(typeof value!=='number'&&typeof value!=='string')return undefined;
    if(typeof value==='string'&&!value.trim())return undefined;
    const n=Number(value);return Number.isFinite(n)?n:undefined;
}
function fixOf(value:unknown):Fix|undefined{
    if(!value||typeof value!=='object'||Array.isArray(value))return undefined;
    const r=value as Record<string,unknown>;
    const lat=finite(r.latitude??r.lat),lon=finite(r.longitude??r.lng??r.lon);
    const raw=r.timestamp??r.recorded_at??r.recordedAt??r.created_at??r.time;
    const time=typeof raw==='string'?Date.parse(raw):NaN;
    if(lat===undefined||lon===undefined||Math.abs(lat)>90||Math.abs(lon)>180||!Number.isFinite(time))return undefined;
    return {time,lat,lon};
}
function segmentKm(a:Fix,b:Fix):number{
    const rad=Math.PI/180;
    const h=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
    return 6371*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
}
/** Sum straight-line segments between observed fixes only. Sparse logs are
 * explicitly an estimate, not a reconstructed or planned flight path. */
export function recordedDistance(raw:unknown[],sampleOnly=false):{km:number;estimated:boolean}|undefined{
    const sorted=raw.map(fixOf).filter((x):x is Fix=>x!==undefined).sort((a,b)=>a.time-b.time);
    // Multiple records at the same instant cannot establish movement.
    const points=sorted.filter((p,i)=>i===0||p.time!==sorted[i-1].time);
    if(points.length<2)return undefined;
    let km=0,estimated=sampleOnly;
    for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i];
        if(b.time-a.time>30000)estimated=true;
        km+=segmentKm(a,b);
    }
    return Number.isFinite(km)?{km,estimated}:undefined;
}
