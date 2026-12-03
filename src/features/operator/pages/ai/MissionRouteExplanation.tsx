import type { RouteOption, RoutePlanningExplanation } from '../../types/operator';
import { formatBackendLabel, formatHubName } from '../../utils/displayEnglish';
import { bool, number, record, text } from './missionAnalysisEvidence';
import './mission-analysis-evidence-extra.css';

const fmt = (n: number, digits = 2) => Number(n.toFixed(digits)).toLocaleString('en-US', { maximumFractionDigits: digits });
const title = (r: RouteOption) => formatBackendLabel((r.displayTitle || r.speedProfileLabel || r.name).split('(')[0].trim());
/** Resolve backend route references for display only; keep IDs used by planning unchanged. */
function formatExplanationRouteNames(message: string, routes: RouteOption[]): string {
  const names = new Map(routes.filter(r => r.id && title(r)).map(r => [r.id, title(r)]));
  if (!names.size) return message;
  const ids = [...names.keys()].sort((a, b) => b.length - a.length)
    .map(id => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`(^|[^A-Za-z0-9_-])(${ids.join('|')})(?![A-Za-z0-9_-])`, 'g');
  return message.replace(pattern, (_, prefix: string, id: string) => prefix + (names.get(id) ?? id));
}

/** Keep the route-specific objective from the backend reason, without repeating
 * the resource plan, weather summary and metrics already shown in this panel. */
function routePurpose(rawRoute: unknown, route: RouteOption, lowestEnergy: boolean): string | undefined {
  const raw = record(rawRoute);
  const reason = text(raw?.reason);
  if (!reason) return undefined;
  const objective = reason.split(/\s+(?=Origin battery:|Intermediate battery swap plan:|Weather:)/i)[0].trim();
  const strategy = (text(raw?.strategy_code ?? raw?.strategyCode) ?? route.strategyCode ?? '').toUpperCase();
  if (strategy === 'ECO' && lowestEnergy && /lowest energy consumption/i.test(objective)) {
    return `${title(route)} has the lowest predicted energy consumption among the feasible routes shown.`;
  }
  // Preserve the actual alternate-corridor purpose; omit its repeated metric suffix.
  const alternatePurpose = objective.match(/(?:Reserved as an alternate corridor|Provides an alternative corridor)[^(]*?(?=\s*\(|\.\s*$|$)/i)?.[0].trim();
  if (alternatePurpose) {
    const purpose = alternatePurpose.replace(/^(?:Reserved as an alternate corridor|Provides an alternative corridor)/i, `${title(route)} provides an alternative corridor`);
    return `${purpose.replace(/[.\s]+$/, '')}.`;
  }
  return objective || undefined;
}

const finite = (n: number) => Number.isFinite(n);
const allowed = (r: RouteOption) => r.feasible === true && r.isSelectable !== false;

export function MissionRouteExplanation({ route, routes, decision, rawRoute, deliveryMode }: {
  route: RouteOption; routes: RouteOption[]; decision?: RoutePlanningExplanation;
  rawRoute?: unknown; deliveryMode?: string;
}) {
  const recommended = routes.find(r => r.id === decision?.selectedId) ?? routes.find(r => r.recommended);
  const isRecommended = recommended?.id === route.id;
  const alternatives = routes.filter(r => r.id !== route.id && allowed(r));
  const comparable = alternatives.filter(r => finite(r.predictedDurationMin) && r.predictedDurationMin > 0);
  const duration = route.predictedDurationMin;
  const energy = route.predictedEnergyWh;
  const energyAlternatives = alternatives.filter(r => finite(r.predictedEnergyWh) && r.predictedEnergyWh > 0);
  const fastest = allowed(route) && finite(duration) && duration > 0 && comparable.length > 0 && comparable.every(r => duration <= r.predictedDurationMin);
  const lowestEnergy = allowed(route) && finite(energy) && energy > 0 && energyAlternatives.length > 0 && energyAlternatives.every(r => energy <= r.predictedEnergyWh);
  const mode = deliveryMode?.toLowerCase();
  const alternativeReason = decision?.whyNotOthers.find(r => r.id === route.id)?.reason;
  const purpose = routePurpose(rawRoute, route, lowestEnergy);
  // "Not selected" in the BE explanation means not AI-recommended, not
  // that the Operator has rejected the route. Keep that distinction clear.
  const reason = alternativeReason?.replace(/^\s*Not selected\s*:\s*/i, '').trim();
  const slowerThanRecommended = recommended && recommended.id !== route.id
    && finite(duration) && duration > 0 && finite(recommended.predictedDurationMin)
    && recommended.predictedDurationMin > 0 && duration > recommended.predictedDurationMin;
  const expressPriority = mode === 'express' || /Express delivery SLA/i.test(reason ?? '');
  const durationReason = reason && /\bslower transit duration\b/i.test(reason);
  const alternativeSummary = reason && durationReason && slowerThanRecommended && recommended && allowed(route)
    ? `${purpose ? 'However, it' : title(route)} takes ${fmt(duration - recommended.predictedDurationMin)} minutes longer than ${title(recommended)}${expressPriority ? ', so the AI recommends the faster route for this Express order' : ', which explains the AI preference for the faster route'}.`
    : reason
      ? `${recommended && recommended.id !== route.id ? `The AI recommends ${title(recommended)} instead. ` : ''}${reason}`
      : `${title(route)} is ${recommended ? 'an alternative to ' + title(recommended) : 'a route option'}.`;
  const summary = isRecommended
    ? (mode === 'express' && fastest ? `${title(route)} is recommended for Express delivery because it has the shortest estimated duration among the feasible routes shown.`
      : mode === 'normal' && lowestEnergy ? `${title(route)} is recommended for Normal delivery and has the lowest predicted energy consumption among the feasible routes shown.`
      : decision?.reasonsSelected[0] || decision?.summary || `${title(route)} is the backend-recommended route.`)
    : alternativeSummary;
  // Express/Normal recommendation sentences already describe the objective.
  // Alternatives also need their own benefit, not just the rejection reason.
  const summaryIncludesObjective = isRecommended && ((mode === 'express' && fastest) || (mode === 'normal' && lowestEnergy));
  const displaySummary = purpose && !summaryIncludesObjective && !summary.includes(purpose) && !purpose.includes(summary)
    ? `${purpose.replace(/[.\s]+$/, '')}. ${summary}`
    : summary;
  const comparisons = comparable.map(r => {
    const delta = r.predictedDurationMin - duration;
    return delta === 0 ? `the same duration as ${title(r)}` : `${fmt(Math.abs(delta))} min ${delta > 0 ? 'faster' : 'slower'} than ${title(r)}`;
  });
  const energyReference = isRecommended
    ? [...energyAlternatives].sort((a,b) => a.predictedEnergyWh-b.predictedEnergyWh)[0]
    : recommended && recommended.id !== route.id && finite(recommended.predictedEnergyWh) && recommended.predictedEnergyWh > 0 ? recommended : undefined;
  const energyDelta = energyReference ? energy - energyReference.predictedEnergyWh : undefined;
  const legs = route.legDetails ?? [];
  const reserves = legs.map(l => l.remaining_battery_pct);
  const minReserve = reserves.length && reserves.every((x): x is number => typeof x === 'number' && finite(x)) ? Math.min(...reserves) : undefined;
  const swaps = legs.slice(0,-1).filter((l,i) => l.battery_id && legs[i+1].battery_id && l.battery_id !== legs[i+1].battery_id).map(l => formatHubName(l.to_hub_name || l.to_hub_code));
  const br = record(record(rawRoute)?.business_rule_check ?? record(rawRoute)?.businessRuleCheck);
  const buffer = number(br?.safety_buffer_pct ?? br?.safetyBufferPct);
  const weatherSafe = bool(br?.weather_safe ?? br?.weatherSafe);
  const rows = [
    { label: 'Delivery priority', value: finite(duration) && duration > 0 ? `Estimated mission duration is ${fmt(duration)} min${comparisons.length ? ` — ${comparisons.join(' and ')}` : ''}.` : 'Mission duration is not available.' },
    { label: 'Energy consumption', value: finite(energy) && energy > 0 ? `Estimated consumption is ${fmt(energy)} Wh${energyReference && energyDelta !== undefined ? energyDelta === 0 ? `, equal to ${title(energyReference)}` : `, ${fmt(Math.abs(energyDelta))} Wh ${energyDelta > 0 ? 'more' : 'less'} than ${title(energyReference)}` : ''}.` : 'Energy estimate is not available.' },
    { label: 'Battery feasibility', value: [swaps.length ? `Requires ${swaps.length} battery swap${swaps.length === 1 ? '' : 's'} at ${swaps.join(', ')}.` : '', minReserve !== undefined ? `Minimum predicted reserve across all legs is ${fmt(minReserve)}%${buffer !== undefined ? ` (required ${fmt(buffer)}%)` : ''}.` : '', !allowed(route) ? route.infeasibleReason || route.unselectableReason || '' : ''].filter(Boolean).join(' ') || 'See the battery plan below for available leg-level evidence.' },
    { label: 'Weather assessment', value: weatherSafe === true ? 'Weather checks pass for the analyzed route.' : weatherSafe === false ? 'The route does not pass the backend weather checks.' : 'Route-level weather checks are not confirmed by the response.' },
  ];
  return <section className="mission-ai-route-explanation" aria-label="Route explanation">
    <div className="mission-ai-route-explanation-heading"><h2>Route explanation</h2>{isRecommended && <span>AI Recommended</span>}</div>
    <p className="mission-ai-route-explanation-summary">{formatExplanationRouteNames(displaySummary, routes)}</p>
    <div className="mission-ai-route-explanation-grid">{rows.map(row => <div key={row.label}><strong>{row.label}</strong><p>{row.value}</p></div>)}</div>
  </section>;
}
