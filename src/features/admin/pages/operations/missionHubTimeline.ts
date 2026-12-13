import type { HistoryEvent, HistoryMission, RecordData } from '../../api/adminHistoryApi';

// Dispatch and final-arrival requests also create per-order proof records. The
// timeline represents physical operations, not the number of proof records.
const LOAD = new Set(['PACKAGE_LOADED_TO_DRONE', 'PACKAGE_LOADED', 'LOAD_PACKAGE', 'LOADED_ONTO_DRONE', 'BUNDLED_PACKAGE_LOADED', 'DISPATCH']);
const OUT = new Set(['DRONE_CHECKOUT_RELAY', 'CHECK_OUT', 'CHECKOUT']);
const IN = new Set(['DRONE_CHECKIN_RELAY', 'CHECK_IN', 'CHECKIN', 'CONFIRM_ARRIVAL', 'CONFIRM_RELAY_ARRIVAL']);
const UNLOAD = new Set(['PACKAGE_UNLOADED_FROM_DRONE', 'PACKAGE_UNLOADED', 'UNLOAD_PACKAGE']);
const BUNDLE = new Set(['ORDERS_BUNDLED', 'BUNDLE_ORDERS', 'ORDER_BUNDLING']);
const PICKUP = new Set(['CUSTOMER_PICKUP_CONFIRMED', 'CONFIRM_PICKUP', 'PACKAGE_PICKED_UP', 'HANDOVER']);
// Separate proof writes for the same operation can be a few seconds apart.
const WRITE_WINDOW_MS = 10_000;
function field(r: RecordData, ...keys: string[]): string {
    for (const k of keys) {
        const v = r[k];
        if ((typeof v === 'string' || typeof v === 'number') && String(v).trim()) return String(v).trim();
    }
    return '';
}
const type = (e: HistoryEvent) => (field(e.details, 'stage', 'action') || e.stage).trim().toUpperCase().replace(/[\s-]+/g, '_');
const time = (e: HistoryEvent) => Date.parse(e.at);
const close = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= WRITE_WINDOW_MS;
const legRef = (e: HistoryEvent) => field(e.details, 'leg_id', 'mission_leg_id');
const recoveryProof = (e: HistoryEvent) => /\bcrash recovery proof image\b/i.test(e.note || field(e.details, 'note'));
const arrivalRef = (e: HistoryEvent) => field(e.details, 'arrival_leg_id', 'incoming_leg_id');
const sharedPhoto = (a: HistoryEvent, b: HistoryEvent) => a.photos.some(url => b.photos.includes(url));
const sameMission = (a: HistoryEvent, b: HistoryEvent, m: HistoryMission) => a.mission === m.id && b.mission === m.id && (!a.drone || !b.drone || a.drone === b.drone);
function compatibleLeg(a: HistoryEvent, b: HistoryEvent, m: HistoryMission, dispatch = false): boolean {
    const ai = arrivalRef(a), bi = arrivalRef(b), al = legRef(a), bl = legRef(b);
    if (ai && bi && ai !== bi) return false;
    if (!al || !bl || al === bl) return true;
    // A relay dispatch may reference either the incoming or outgoing leg.
    if (!dispatch) return false;
    const x = m.legs.find(l => l.id === al), y = m.legs.find(l => l.id === bl);
    return Boolean(x && y && x.sequence !== undefined && y.sequence !== undefined &&
        ((x.to === y.from && x.sequence + 1 === y.sequence) || (y.to === x.from && y.sequence + 1 === x.sequence)));
}
function uniqueHub(hubs: string[]): string {
    const ids = [...new Set(hubs.filter(Boolean))];
    return ids.length === 1 ? ids[0] : '';
}

/** Fix only the presentation hub of dispatch proof, using a recorded departure
 * or an unambiguous checkout. Do not use the order origin or technician name
 * as a location, and never change the raw evidence object. */
function dispatchHub(e: HistoryEvent, items: HistoryEvent[], m: HistoryMission): string {
    if (e.mission !== m.id || !Number.isFinite(time(e))) return e.hub;
    const leg = legRef(e), incoming = arrivalRef(e);
    const actualHubs = m.legs.filter(l => l.from && close(time(e), Date.parse(l.departed)) &&
        (!leg || l.id === leg || m.legs.some(p => p.id === leg && p.to === l.from && p.sequence !== undefined && l.sequence === p.sequence + 1)) &&
        (!incoming || m.legs.some(p => p.id === incoming && p.to === l.from && p.sequence !== undefined && l.sequence === p.sequence + 1)))
        .map(l => l.from);
    if (actualHubs.length) return uniqueHub(actualHubs) || e.hub;
    const candidates = items.filter(p => OUT.has(type(p)) && p.hub && sameMission(e, p, m) &&
        compatibleLeg(e, p, m, true) && close(time(e), time(p)));
    // Prefer an exact timestamp when two departures are unusually close.
    const exact = candidates.filter(p => time(e) === time(p));
    const matching = exact.length ? exact : candidates;
    return uniqueHub(matching.map(p => p.hub)) || e.hub;
}

export function missionHubTimeline(source: HistoryEvent[], mission: HistoryMission): HistoryEvent[] {
    // Correct dispatch proof before grouping by hub. A per-order copy can carry
    // an old hub ID even though it belongs to the next leg's checkout.
    // Legacy recovery-labelled unload proof is not a normal hub operation.
    // Exclude it only from this mission timeline; leave raw proof and explicit
    // incident/recovery stages available in their original histories.
    const visible = source.filter(e => !(e.mission === mission.id && UNLOAD.has(type(e)) && recoveryProof(e)));
    const corrected = visible.map(e => LOAD.has(type(e)) ? { ...e, hub: dispatchHub(e, visible, mission) } : e);
    // Mission membership is not the payload manifest for every leg. The
    // operator's bundle-selection flow only accepts orders from relay hubs.
    // On initial departure, retain only the primary order's proof; do not
    // carry a secondary-only proof's photos into the primary checkout.
    const primary = field(mission.raw ?? {}, 'order_id', 'orderId');
    const bundled = mission.raw?.bundled_order_ids ?? mission.raw?.bundledOrderIds;
    const secondary = new Set(Array.isArray(bundled)
        ? bundled.filter((id): id is string => typeof id === 'string' && id !== primary)
        : primary && mission.orderIds.includes(primary) ? mission.orderIds.filter(id => id !== primary) : []);
    const departures = mission.legs.filter(l => l.from === mission.origin).sort((a,b) => (a.sequence ?? Infinity) - (b.sequence ?? Infinity));
    const firstDeparture = departures[0];
    const laterDepartures = departures.slice(1);
    const initialDispatch = (e: HistoryEvent) => {
        if (e.mission !== mission.id || e.hub !== mission.origin || !(OUT.has(type(e)) || LOAD.has(type(e)))) return false;
        // If the route revisits the origin, do not restrict that later visit.
        const leg = legRef(e);
        if (laterDepartures.some(l => (leg && l.id === leg) || close(time(e), Date.parse(l.departed)))) return false;
        if (laterDepartures.length && !((leg && firstDeparture?.id === leg) || close(time(e), Date.parse(firstDeparture?.departed ?? mission.departed)))) return false;
        return true;
    };
    const items = corrected.flatMap(e => {
        if (!secondary.size || !initialDispatch(e)) return [e];
        const ids = e.order.split(' · ').filter(Boolean);
        if (!ids.some(id => secondary.has(id))) return [e];
        const allowed = ids.filter(id => !secondary.has(id));
        // A mixed-order record can be a shared physical proof. Keep it for
        // the valid order, but never claim the secondary order was onboard.
        return allowed.length ? [{ ...e, order: allowed.join(' · ') }] : [];
    });
    const used = new Set<HistoryEvent>();
    const result: HistoryEvent[] = [];
    const sameVisit = (a: HistoryEvent, b: HistoryEvent, dispatch = false) => sameMission(a, b, mission) &&
        Boolean(a.hub) && a.hub === b.hub && compatibleLeg(a, b, mission, dispatch);
    const exactEvidence = (a: HistoryEvent, b: HistoryEvent) => {
        const aActor = field(a.details, 'technician_id') || a.actor;
        const bActor = field(b.details, 'technician_id') || b.actor;
        return sameVisit(a, b) && (!aActor || !bActor || aActor === bActor) &&
            Number.isFinite(time(a)) && time(a) === time(b) && sharedPhoto(a, b);
    };
    const collect = (anchor: HistoryEvent, aliases: Set<string>, label: string, match: (a: HistoryEvent, b: HistoryEvent) => boolean, dispatch = false) => {
        if (used.has(anchor)) return;
        const group = [anchor, ...items.filter(e => e !== anchor && !used.has(e) && aliases.has(type(e)) && match(anchor, e))];
        group.forEach(e => used.add(e));
        // A leg checkout is the canonical dispatch evidence. A load proof
        // written by the same technician at the exact same timestamp is its
        // per-order mirror (often uploaded URL vs inline base64). Do not add
        // that mirror to the mission gallery. Keep independent load evidence,
        // other checkout records, and all photos when the anchor has none.
        const actor = field(anchor.details, 'technician_id') || anchor.actor;
        const photoGroup = dispatch && anchor.photos.length && legRef(anchor) && actor
            ? group.filter(e => e === anchor || !LOAD.has(type(e)) ||
                time(e) !== time(anchor) ||
                (field(e.details, 'technician_id') || e.actor) !== actor ||
                Boolean(e.note || field(e.details, 'note')))
            : group;
        result.push({ ...anchor, stage: label,
            order: [...new Set(group.flatMap(e => e.order.split(' · ')).filter(Boolean))].join(' · '),
            photos: [...new Set(photoGroup.flatMap(e => e.photos))],
            note: [...new Set(group.map(e => e.note).filter(Boolean))].join(' · '),
            checklist: anchor.checklist ?? group.find(e => e.checklist != null)?.checklist,
        });
    };
    const chronological = [...items].sort((a, b) => (time(a) || 0) - (time(b) || 0));
    // A dispatch creates one checkout and potentially one load proof per order.
    // URL equality is not required: each order can have a separate photo.
    const dispatchMatch = (a: HistoryEvent, b: HistoryEvent) => sameVisit(a, b, true) && close(time(a), time(b));
    for (const e of chronological) if (OUT.has(type(e))) collect(e, new Set([...OUT, ...LOAD]), 'Check-out', dispatchMatch, true);
    // At the destination the confirm-arrival API writes UNLOAD proof. Collapse
    // these copies and explicit check-in into one arrival, retaining all photos.
    // Legacy recovery-labelled unload proofs were excluded above.
    const finalMatch = (a: HistoryEvent, b: HistoryEvent) => sameVisit(a, b) && close(time(a), time(b)) && !recoveryProof(b);
    for (const e of chronological) if (e.hub === mission.destination && !recoveryProof(e) && (IN.has(type(e)) || UNLOAD.has(type(e))))
        collect(e, new Set([...IN, ...UNLOAD]), 'Check-in', finalMatch);
    // Leave the relay check-in and explicit consolidation behaviour unchanged.
    for (const e of chronological) if (IN.has(type(e))) collect(e, IN, 'Check-in', exactEvidence);
    for (const e of chronological) if (BUNDLE.has(type(e))) collect(e, BUNDLE, 'Package consolidated', exactEvidence);
    for (const e of chronological) {
        if (used.has(e)) continue;
        if (PICKUP.has(type(e))) { result.push({ ...e, stage: 'Customer pickup' }); continue; }
        // Without a checkout anchor keep a genuine standalone loading event,
        // but collapse duplicate endpoint copies of the same order and proof.
        if (LOAD.has(type(e))) {
            collect(e, LOAD, e.stage, (a, b) => a.order === b.order && exactEvidence(a, b));
            continue;
        }
        result.push(e);
    }
    return result.sort((a, b) => (time(a) || 0) - (time(b) || 0)).map((e, i) => ({ ...e, id: i + 1 }));
}
