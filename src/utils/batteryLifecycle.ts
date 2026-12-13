/** Display normalization only: preserve the actual API value for audit and writes. */
export function lifecycleStatusLabel(value?: string | null): string {
  const raw = value?.trim();
  if (!raw) return '—';
  const key = raw.toUpperCase().replace(/[\s-]+/g, '_');
  if (key === 'ACTIVE') return 'Active';
  if (['INACTIVE', 'DEACTIVE', 'DEACTIVATED', 'RETIRED', 'REPLACED'].includes(key)) return 'Inactive';
  return raw;
}

export function isKnownLifecycleStatus(value?: string | null): boolean {
  return ['Active', 'Inactive'].includes(lifecycleStatusLabel(value));
}
