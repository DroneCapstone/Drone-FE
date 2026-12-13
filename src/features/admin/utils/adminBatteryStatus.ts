import { isKnownLifecycleStatus, lifecycleStatusLabel } from '../../../utils/batteryLifecycle';
/** Shared display/filter normalization. Never infer charging from charge level. */
type BatteryStatusFields = {
  available_status?: string | null;
  lifecycle_status?: string | null;
  status?: string | null;
  drone_id?: string | number | null;
};
export const statusKey = (status: string) => status.trim().toUpperCase().replace(/[\s-]+/g, '_');
export const inUseStatuses = ['IN_USE', 'INUSE', 'INSTALLED', 'TESTING', 'IN_USE_FOR_TEST', 'TEST_IN_USE', 'USED_FOR_TEST'];
export const readyStatuses = ['READY', 'AVAILABLE', 'FULL', 'CHARGED'];
export function operationalFilterKey(status: string) {
  const key = statusKey(status);
  if (readyStatuses.includes(key)) return 'READY';
  if (inUseStatuses.includes(key)) return 'IN_USE';
  return key;
}
export function batteryOperationalStatus(battery: BatteryStatusFields): string {
  if (batteryLifecycleStatus(battery) === 'Inactive') return '—';
  const available = battery.available_status?.trim();
  const legacy = battery.status?.trim();
  const raw = available || (battery.drone_id != null ? 'Installed' : legacy && !isKnownLifecycleStatus(legacy) ? legacy : '—');
  const key = operationalFilterKey(raw);
  if (isKnownLifecycleStatus(key)) return '—';
  return ({ READY: 'Ready', IN_USE: 'In Use', CHARGING: 'Charging', MAINTENANCE: 'Maintenance' } as Record<string, string>)[key] ?? raw;
}
export function batteryLifecycleStatus(battery: BatteryStatusFields): string {
  const explicit = battery.lifecycle_status?.trim();
  const legacy = battery.status?.trim();
  if (statusKey(explicit || legacy || '') === 'EXPIRED') return 'Inactive';
  if (explicit) return lifecycleStatusLabel(explicit);
  return isKnownLifecycleStatus(legacy) ? lifecycleStatusLabel(legacy) : '—';
}
