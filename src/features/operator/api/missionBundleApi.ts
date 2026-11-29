import { OperatorApiError, operatorApiRequest } from './orderApi';

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function unwrap(value: unknown): Record<string, unknown> {
  let current = asObject(value);
  for (let index = 0; index < 3 && current; index += 1) {
    const child = asObject(current.data) ?? asObject(current.result);
    if (!child) break;
    current = child;
  }
  return current ?? {};
}

function textValue(object: Record<string, unknown>, ...fields: string[]): string {
  for (const key of fields) {
    const value = object[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function finiteValue(object: Record<string, unknown>, ...fields: string[]): number | undefined {
  for (const key of fields) {
    const value = object[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return undefined;
}

/** Post-Analyze checks the confirmed route and returns BE per-leg bundle energy.
 * Create Mission still owns final resource reservation and validation. */
export interface PostAnalyzeBundleCandidatesInput {
  orderId: string;
  droneId: string;
  routeId: string;
}

export interface BundleLegEnergy {
  sequence: number;
  fromHubId: string;
  toHubId: string;
  distanceKm: number;
  pickedUpKg: number;
  payloadKg: number;
  energyWh: number;
  batteryEnergyWh: number;
  safeLimitWh: number;
  remainingBatteryPct: number;
  isSafe: boolean;
}

export interface BundleEnergyAnalysis {
  routeId: string;
  totalEnergyWh: number;
  minRemainingBatteryPct: number;
  legs: BundleLegEnergy[];
}

function mapBundleEnergy(value: unknown, routeId: string): BundleEnergyAnalysis | undefined {
  const root = asObject(value);
  if (!root || !routeId || !Array.isArray(root.per_leg_energy) || !root.per_leg_energy.length) return;
  const totalEnergyWh = finiteValue(root, 'bundled_total_energy_wh');
  const minRemainingBatteryPct = finiteValue(root, 'min_remaining_battery_pct');
  if (totalEnergyWh === undefined || minRemainingBatteryPct === undefined) return;
  const legs: BundleLegEnergy[] = [];
  for (const row of root.per_leg_energy) {
    const leg = asObject(row);
    if (!leg) return;
    const sequence = finiteValue(leg, 'leg_sequence');
    const fromHubId = textValue(leg, 'from_hub_id');
    const toHubId = textValue(leg, 'to_hub_id');
    const distanceKm = finiteValue(leg, 'distance_km');
    const pickedUpKg = finiteValue(leg, 'picked_up_kg');
    const payloadKg = finiteValue(leg, 'leg_payload_kg');
    const energyWh = finiteValue(leg, 'bundled_energy_wh');
    const batteryEnergyWh = finiteValue(leg, 'battery_energy_wh');
    const safeLimitWh = finiteValue(leg, 'safe_limit_wh');
    const remainingBatteryPct = finiteValue(leg, 'remaining_battery_pct');
    if (sequence === undefined || !fromHubId || !toHubId || distanceKm === undefined || pickedUpKg === undefined ||
      payloadKg === undefined || energyWh === undefined || batteryEnergyWh === undefined || safeLimitWh === undefined ||
      remainingBatteryPct === undefined || typeof leg.is_safe !== 'boolean') return;
    legs.push({ sequence, fromHubId, toHubId, distanceKm, pickedUpKg, payloadKg, energyWh,
      batteryEnergyWh, safeLimitWh, remainingBatteryPct, isSafe: leg.is_safe });
  }
  return { routeId, totalEnergyWh, minRemainingBatteryPct, legs };
}

export interface PostAnalyzeBundleCandidate {
  orderId: string;
  payloadKg?: number;
  originHubId?: string;
  destinationHubId?: string;
  deliveryMode?: string;
  canFitInRemainingCapacity?: boolean;
  canPassEnergyCheck?: boolean;
  isEligibleToBundle?: boolean;
  energyAnalysis?: BundleEnergyAnalysis;
}

export interface PostAnalyzeBundleCandidates {
  candidates: PostAnalyzeBundleCandidate[];
}

export async function getPostAnalyzeBundleCandidatesApi(
  input: PostAnalyzeBundleCandidatesInput,
): Promise<PostAnalyzeBundleCandidates> {
  const response = await operatorApiRequest<unknown>('/operator/missions/bundle/candidates-post-analyze', {
    method: 'POST',
    body: JSON.stringify({ orderId: input.orderId, droneId: input.droneId, routeId: input.routeId }),
  });
  const root = unwrap(response);
  const responseRouteId = textValue(root, 'route_id', 'routeId');
  const responseOrderId = textValue(asObject(root.primary_order) ?? {}, 'order_id', 'orderId');
  const responseDroneId = textValue(asObject(root.drone) ?? {}, 'id', 'drone_id');
  if ((responseRouteId && responseRouteId !== input.routeId) || (responseOrderId && responseOrderId !== input.orderId) ||
    (responseDroneId && responseDroneId !== input.droneId)) {
    throw new OperatorApiError('The bundle response does not match the confirmed route and resources.', 502, response);
  }
  const rows = Array.isArray(response) ? response : root.available_bundle_candidates ?? root.availableBundleCandidates ?? root.candidate_orders ?? root.candidateOrders ?? root.candidates ?? root.data;
  if (!Array.isArray(rows)) {
    throw new OperatorApiError('The post-analyze consolidation API did not return available_bundle_candidates or a supported candidate list.', 502, response);
  }

  const seen = new Set<string>();
  const candidates: PostAnalyzeBundleCandidate[] = [];
  for (const row of rows) {
    const item = asObject(row);
    if (!item) continue;
    const candidateId = textValue(item, 'order_id', 'orderId', 'id');
    if (!candidateId || candidateId === input.orderId || seen.has(candidateId)) continue;
    seen.add(candidateId);
    candidates.push({
      orderId: candidateId,
      energyAnalysis: mapBundleEnergy(item.energy_analysis, responseRouteId),
      payloadKg: finiteValue(item, 'payload_kg', 'payloadKg'),
      originHubId: textValue(item, 'pickup_relay_hub_id', 'pickupRelayHubId', 'origin_hub_id', 'originHubId') || undefined,
      destinationHubId: textValue(item, 'destination_hub_id', 'destinationHubId') || undefined,
      deliveryMode: textValue(item, 'delivery_mode', 'deliveryMode') || undefined,
      canFitInRemainingCapacity: typeof (item.can_fit_in_remaining_capacity ?? item.canFitInRemainingCapacity) === 'boolean'
        ? (item.can_fit_in_remaining_capacity ?? item.canFitInRemainingCapacity) as boolean : undefined,
      canPassEnergyCheck: typeof (item.can_pass_energy_check ?? item.canPassEnergyCheck) === 'boolean'
        ? (item.can_pass_energy_check ?? item.canPassEnergyCheck) as boolean : undefined,
      isEligibleToBundle: typeof (item.is_eligible_to_bundle ?? item.isEligibleToBundle) === 'boolean'
        ? (item.is_eligible_to_bundle ?? item.isEligibleToBundle) as boolean : undefined,
    });
  }
  return { candidates };
}
