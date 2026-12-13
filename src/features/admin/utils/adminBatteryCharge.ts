/** Display only real, valid state-of-charge values supplied by the Backend. */
export function validBatteryChargeLevel(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}
