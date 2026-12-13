/** Assigned capacity, not real-time physical occupancy or incoming-flight reservations. */
export function assignedDroneCount(hub: { assigned_drones?: { id: string }[]; drones_count?: number; drones?: number }): number | null {
  const counts = [hub.drones_count, hub.drones].filter((n): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0);
  if (Array.isArray(hub.assigned_drones)) counts.push(new Set(hub.assigned_drones.map(d => d.id)).size);
  return counts.length ? Math.max(...counts) : null;
}
export function remainingHubSlots(capacity: number, assigned: number | null): number | null {
  return Number.isSafeInteger(capacity) && capacity >= 0 && assigned !== null ? Math.max(0, capacity - assigned) : null;
}
export function capacityError(capacity: number, assigned: number | null, previous: number): string {
  if (!Number.isSafeInteger(capacity) || capacity < 1) return 'Capacity must be a positive whole number.';
  if (capacity !== previous && assigned !== null && capacity < assigned) return `Capacity cannot be lower than the ${assigned} assigned drones.`;
  if (assigned === null && capacity < previous) return 'Cannot reduce capacity while the assigned drone count is unavailable.';
  return '';
}
