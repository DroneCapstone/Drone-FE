/** Admin UI checks only. The Backend remains authoritative for all resource writes. */
export const retirementKey = (v: unknown) => String(v ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
export const isRetiredDrone = (status: unknown) => retirementKey(status) === 'RETIRED';
export function droneActivationError(status: unknown, adminState: unknown, activate: boolean): string | null {
  const state = retirementKey(adminState), op = retirementKey(status);
  if (!['ACTIVE', 'INACTIVE', 'DEACTIVE', 'DEACTIVATED'].includes(state)) return 'Cannot verify drone activation status.';
  if (activate && isRetiredDrone(op)) return 'A retired drone cannot be activated again.';
  if (!activate && ['IN_FLIGHT', 'INFLIGHT', 'FLYING'].includes(op)) return 'Cannot deactivate a drone in flight.';
  if (!op) return 'Cannot verify drone operational status.';
  return null;
}
export function batteryRetirementError(battery: { id?: string; drone_id?: string | number | null; available_status?: string | null; lifecycle_status?: string | null; status?: string | null }): string | null {
  if (!battery.id) return 'Cannot verify battery identity.';
  const lifecycle = retirementKey(battery.lifecycle_status || battery.status);
  if (lifecycle !== 'ACTIVE' || ['RETIRED', 'REPLACED', 'EXPIRED', 'INACTIVE', 'DEACTIVE', 'DEACTIVATED'].includes(retirementKey(battery.status))) return 'Only an active battery can be deactivated.';
  if (!Object.prototype.hasOwnProperty.call(battery, 'drone_id')) return 'Cannot verify the battery drone assignment.';
  if (battery.drone_id != null && String(battery.drone_id).trim()) return 'Remove the assigned battery from the drone first.';
  if (!['READY', 'AVAILABLE', 'FULL', 'CHARGED'].includes(retirementKey(battery.available_status))) return 'Only an unassigned Ready battery can be deactivated. Finish any use or charging.';
  return null;
}
export const batteryRetirementConfirmed = (battery: { status?: string | null; lifecycle_status?: string | null }) => {
  const raw = retirementKey(battery.lifecycle_status || battery.status);
  return ['RETIRED', 'INACTIVE', 'DEACTIVE', 'DEACTIVATED'].includes(raw);
};
