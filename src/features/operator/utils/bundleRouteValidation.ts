import type { MissionPlanningAnalysis } from '../api/missionApi';
import type { PostAnalyzeBundleCandidate } from '../api/missionBundleApi';
import type { RouteOption } from '../types/operator';
import { getEnergyFeasibility } from './droneEligibility';

export function isEligibleRelayBundle(candidate: PostAnalyzeBundleCandidate, primaryId: string,
  relayIds: string[], destinationId: string, primaryKg: number, maxKg: number): boolean {
  return !!candidate.orderId && !candidate.orderId.startsWith('DEMO-') && candidate.orderId !== primaryId && !!candidate.originHubId && relayIds.includes(candidate.originHubId) &&
    candidate.destinationHubId === destinationId && candidate.canFitInRemainingCapacity === true &&
    candidate.canPassEnergyCheck !== false && candidate.isEligibleToBundle !== false &&
    typeof candidate.payloadKg === 'number' && Number.isFinite(candidate.payloadKg) && candidate.payloadKg > 0 &&
    Number.isFinite(primaryKg) && Number.isFinite(maxKg) && primaryKg + candidate.payloadKg <= maxKg + 0.0001;
}

/** Accept only BE-reanalyzed legs on the exact selected path, with load added at the relay. */
export function verifiedBundleRoute(analysis: MissionPlanningAnalysis | undefined, primary: RouteOption | undefined,
  candidate: PostAnalyzeBundleCandidate | undefined, primaryKg: number): RouteOption | undefined {
  if (!analysis || !primary || !candidate?.originHubId || candidate.payloadKg === undefined ||
    analysis.bundledOrderIds?.length !== 1 || analysis.bundledOrderIds[0] !== candidate.orderId) return;
  const total = primaryKg + candidate.payloadKg;
  const near = (a: number | undefined, b: number) => typeof a === 'number' && Number.isFinite(a) && Math.abs(a-b) <= 0.0001;
  if (!near(analysis.totalPayloadKg, total)) return;
  const route = analysis.routes.find(item => item.id === primary.id);
  if (!route || !getEnergyFeasibility(route).feasible || !route.routeString ||
    !Number.isFinite(route.predictedEnergyWh) || route.predictedEnergyWh <= 0 ||
    !Number.isFinite(route.predictedDurationMin) || route.predictedDurationMin <= 0 ||
    !Number.isFinite(route.distanceKm) || route.distanceKm <= 0) return;
  const before = primary.legDetails ?? [];
  const after = route.legDetails ?? [];
  if (!before.length || before.length !== after.length) return;
  let loaded = false;
  let deliveryLegBeforePickup = false;
  for (let i = 0; i < after.length; i++) {
    const a = after[i], b = before[i];
    if (a.from_hub_id == null || a.to_hub_id == null || a.from_hub_id !== b.from_hub_id || a.to_hub_id !== b.to_hub_id) return;
    const dispatch = a.is_dispatch === true || a.leg_type?.toUpperCase() === 'DISPATCH';
    const oldDispatch = b.is_dispatch === true || b.leg_type?.toUpperCase() === 'DISPATCH';
    if (dispatch !== oldDispatch) return;
    if (!dispatch && String(a.from_hub_id) === candidate.originHubId) loaded = true;
    if (!dispatch && !loaded) deliveryLegBeforePickup = true;
    if (!near(a.payload_kg, dispatch ? 0 : loaded ? total : primaryKg) ||
      typeof a.energy_wh !== 'number' || !Number.isFinite(a.energy_wh) || a.energy_wh <= 0) return;
  }
  return loaded && deliveryLegBeforePickup && String(after[after.length-1].to_hub_id) === candidate.destinationHubId ? route : undefined;
}

/** Compare material plan fields, not changing weather text or UI metadata. */
export function bundlePlanSignature(route: RouteOption): string {
  return JSON.stringify([route.routeString, route.flightSpeedMps, route.batteryPlanId,
    route.legDetails?.map(leg => [leg.from_hub_id, leg.to_hub_id, leg.is_dispatch, leg.leg_type,
      leg.payload_kg, leg.distance_km, leg.battery_id, leg.battery_charge_pct, leg.battery_energy_wh,
      leg.energy_wh, leg.battery_consumption_pct, leg.remaining_battery_pct])]);
}
