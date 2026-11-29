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

/** Reuse BE's energy result for the confirmed route, not a new route search.
 * Preserve original geometry and battery allocations. Reject incomplete or mismatched checks. */
export function verifiedBundleRoute(primary: RouteOption | undefined,
  candidate: PostAnalyzeBundleCandidate | undefined, primaryKg: number): RouteOption | undefined {
  const analysis = candidate?.energyAnalysis;
  if (!primary || !candidate?.originHubId || candidate.payloadKg === undefined || !analysis ||
    candidate.canFitInRemainingCapacity !== true || candidate.canPassEnergyCheck !== true || candidate.isEligibleToBundle !== true ||
    analysis.routeId !== primary.id || !getEnergyFeasibility(primary).feasible || !primary.routeString ||
    !Number.isFinite(primary.predictedDurationMin) || primary.predictedDurationMin <= 0 ||
    !Number.isFinite(primary.distanceKm) || primary.distanceKm <= 0) return;
  const before = primary.legDetails ?? [];
  if (!before.length || before.length !== analysis.legs.length) return;
  const near = (a: number, b: number, tolerance = 0.0001) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) <= tolerance;
  const total = primaryKg + candidate.payloadKg;
  if (!(primaryKg > 0 && candidate.payloadKg > 0 && Number.isFinite(total))) return;
  let loaded = false;
  let deliveryLegBeforePickup = false;
  const updated = [];
  for (let i = 0; i < before.length; i++) {
    const leg = before[i], energy = analysis.legs[i];
    if (energy.sequence !== i + 1 || String(leg.from_hub_id) !== energy.fromHubId || String(leg.to_hub_id) !== energy.toHubId ||
      !near(leg.distance_km, energy.distanceKm, 0.05) || energy.distanceKm <= 0) return;
    const dispatch = leg.is_dispatch === true || leg.leg_type?.toUpperCase() === 'DISPATCH';
    const pickup = !dispatch && !loaded && energy.fromHubId === candidate.originHubId;
    if (pickup) loaded = true;
    if (!dispatch && !loaded) deliveryLegBeforePickup = true;
    if (!near(energy.pickedUpKg, pickup ? candidate.payloadKg : 0) ||
      !near(energy.payloadKg, dispatch ? 0 : loaded ? total : primaryKg) ||
      !energy.isSafe || energy.energyWh <= 0 || energy.batteryEnergyWh <= 0 || energy.safeLimitWh <= 0 ||
      energy.energyWh > energy.safeLimitWh + 0.01 || energy.safeLimitWh > energy.batteryEnergyWh * 0.8 + 0.01 ||
      energy.remainingBatteryPct < 20 || energy.remainingBatteryPct > 100 ||
      (leg.battery_energy_wh !== undefined && !near(leg.battery_energy_wh, energy.batteryEnergyWh, 0.1))) return;
    // The API reports per-leg remaining SOC; retain the actual allocated battery
    // and its starting SOC, rather than applying whole-route consumption to one pack.
    const start = leg.battery_charge_pct;
    const consumption = start !== undefined ? start - energy.remainingBatteryPct : energy.energyWh / energy.batteryEnergyWh * 100;
    if (!Number.isFinite(consumption) || consumption < 0 || consumption > 100) return;
    updated.push({ ...leg, payload_kg: energy.payloadKg, energy_wh: energy.energyWh,
      battery_energy_wh: energy.batteryEnergyWh, remaining_battery_pct: energy.remainingBatteryPct,
      battery_consumption_pct: consumption });
  }
  const last = analysis.legs[analysis.legs.length - 1];
  if (!loaded || !deliveryLegBeforePickup || last.toHubId !== candidate.destinationHubId ||
    !near(analysis.totalEnergyWh, analysis.legs.reduce((sum, leg) => sum + leg.energyWh, 0), 0.05) ||
    !near(analysis.minRemainingBatteryPct, Math.min(...analysis.legs.map(leg => leg.remainingBatteryPct)), 0.1)) return;
  const legs = updated.map(leg => {
    const original = primary.legs?.find(item => item.fromHubId === String(leg.from_hub_id) && item.toHubId === String(leg.to_hub_id));
    return { ...original, fromHubId: String(leg.from_hub_id), toHubId: String(leg.to_hub_id),
      predictedEnergyWh: leg.energy_wh, endingSocPct: leg.remaining_battery_pct,
      batteryId: leg.battery_id ?? original?.batteryId, batteryModel: leg.battery_model ?? original?.batteryModel,
      batteryChargePct: leg.battery_charge_pct ?? original?.batteryChargePct,
      batteryEnergyWh: leg.battery_energy_wh, batteryConsumptionPct: leg.battery_consumption_pct, feasible: true };
  });
  return { ...primary, legDetails: updated, legs, predictedEnergyWh: analysis.totalEnergyWh };
}

/** Compare material plan fields, not changing weather text or UI metadata. */
export function bundlePlanSignature(route: RouteOption): string {
  return JSON.stringify([route.routeString, route.flightSpeedMps, route.batteryPlanId,
    route.legDetails?.map(leg => [leg.from_hub_id, leg.to_hub_id, leg.is_dispatch, leg.leg_type,
      leg.payload_kg, leg.distance_km, leg.battery_id, leg.battery_charge_pct, leg.battery_energy_wh,
      leg.energy_wh, leg.battery_consumption_pct, leg.remaining_battery_pct])]);
}
