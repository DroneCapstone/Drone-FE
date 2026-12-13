import { useEffect, useState } from 'react';
import { adminOperationsApi } from '../api/adminOperationsApi';
import { canonical, fleetWorkOrders, limitedMap, mapWork, text, type HistoryWork } from '../api/adminHistoryApi';

export type AssetKind = 'battery' | 'drone';
export type TestAssignment = { workOrderId: string; droneId: string; batteryId: string };
export type TestAssignmentResult = { assignments: TestAssignment[]; partial: boolean };
const isInProgress = (work: HistoryWork) => canonical(work.status) === 'IN_PROGRESS';
const batteryIdOf = (work: HistoryWork) => text(work.raw, 'test_battery_id', 'battery_id');
const droneIdOf = (work: HistoryWork) => text(work.raw, 'drone_id');

/** A Work Order is a temporary assignment, not proof of physical installation. */
export async function loadTestAssignments(kind: AssetKind, id: string): Promise<TestAssignmentResult> {
  const list = await fleetWorkOrders(kind === 'drone' ? id : '');
  let partial = list.partial;
  const candidates = list.items.filter(work => {
    if (!work.id || !isInProgress(work)) return false;
    const known = kind === 'battery' ? batteryIdOf(work) : droneIdOf(work);
    return !known || known === id;
  });
  // The list can omit asset IDs; read only relevant active records, with bounded concurrency.
  const results = await limitedMap(candidates, async work => {
    if (batteryIdOf(work) && droneIdOf(work)) return work;
    const detail = mapWork(await adminOperationsApi.workOrderDetail(work.id));
    if (detail.id !== work.id) throw new Error('Work order identifier does not match.');
    // A detail's explicit null must not revive a historical/list assignment.
    return detail;
  });
  const unique = new Map<string, TestAssignment>();
  for (const result of results) {
    if (result.status === 'rejected') { partial = true; continue; }
    const work = result.value;
    if (!isInProgress(work)) continue;
    const batteryId = batteryIdOf(work), droneId = droneIdOf(work);
    if (!batteryId || !droneId) continue;
    if ((kind === 'battery' ? batteryId : droneId) !== id) continue;
    unique.set(work.id, { workOrderId: work.id, batteryId, droneId });
  }
  return { assignments: [...unique.values()], partial };
}

export function useTestAssignments(kind: AssetKind, id: string | undefined, enabled: boolean, snapshot: object | null) {
  const [result, setResult] = useState<(TestAssignmentResult & { snapshot: object; id: string; kind: AssetKind }) | null>(null);
  useEffect(() => {
    setResult(null);
    if (!enabled || !id || !snapshot) return;
    let live = true;
    void loadTestAssignments(kind, id).then(data => {
      if (live) setResult({ ...data, snapshot, id, kind });
    }).catch(() => {
      if (live) setResult({ assignments: [], partial: true, snapshot, id, kind });
    });
    return () => { live = false; };
  }, [kind, id, enabled, snapshot]);
  if (!enabled || !id || !snapshot) return { assignments: [], partial: false, loading: false };
  if (!result || result.snapshot !== snapshot || result.id !== id || result.kind !== kind) return { assignments: [], partial: false, loading: true };
  return { assignments: result.assignments, partial: result.partial, loading: false };
}
