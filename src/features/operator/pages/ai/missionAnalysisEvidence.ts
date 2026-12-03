/** Read the original Analyze payload retained by MissionPlanningAnalysis.raw.
 * Keep the shared API mapper untouched; never infer hub weather from a leg. */
export function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'string') {
    try { return record(JSON.parse(value)); } catch { return undefined; }
  }
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}
export function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
export function bool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}
export function findRawRoute(payload: unknown, id: string): Record<string, unknown> | undefined {
  const root = record(payload);
  if (!root) return undefined;
  for (const key of ['routes', 'route_options', 'routeOptions', 'options', 'recommendations']) {
    const routes = root[key];
    if (!Array.isArray(routes)) continue;
    const match = routes.map(record).find(r => r && (r.routeId ?? r.route_id ?? r.id) === id);
    if (match) return match;
  }
  const candidates = [root.recommended_route ?? root.recommendedRoute,
    ...(Array.isArray(root.alternatives) ? root.alternatives : [])];
  const match = candidates.map(record).find(r => r && (r.routeId ?? r.route_id ?? r.id) === id);
  if (match) return match;
  for (const key of ['data', 'result', 'mission', 'summary']) {
    const child = root[key];
    if (child !== undefined && child !== payload) {
      const found = findRawRoute(child, id);
      if (found) return found;
    }
  }
  return undefined;
}
export function getHubForecasts(rawRoute: unknown) {
  const route = record(rawRoute);
  const rows = route?.hub_weather_forecast ?? route?.hubWeatherForecast;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((item, index) => {
    const hub = record(item);
    const name = text(hub?.hub_name ?? hub?.hubName);
    if (!hub || !name) return [];
    const w = record(hub.weather);
    const offset = number(hub.arrival_offset_min ?? hub.arrivalOffsetMin);
    return [{ key: `${String(hub.hub_id ?? hub.hubId ?? name)}-${index}`, name,
      offset: offset !== undefined && offset >= 0 ? offset : undefined,
      isForecast: bool(hub.is_forecast ?? hub.isForecast),
      estimatedArrivalAt: text(hub.estimated_arrival_at ?? hub.estimatedArrivalAt),
      estimatedDepartureAt: text(hub.estimated_departure_at ?? hub.estimatedDepartureAt),
      forecastValidAt: text(w?.forecast_valid_at ?? w?.forecastValidAt),
      weather: w ? {
        temperatureC: number(w.temperature_c ?? w.temperatureC),
        windSpeedMs: number(w.wind_speed_ms ?? w.windSpeedMs),
        windGustMs: number(w.wind_gust_ms ?? w.windGustMs),
        humidityPct: number(w.humidity_pct ?? w.humidityPct),
        precipitationMm: number(w.precipitation_mm ?? w.precipitationMm),
        conditionLabel: text(w.condition_label ?? w.conditionLabel),
        weatherSummary: text(w.weather_summary ?? w.weatherSummary) ?? text(hub.weather_summary ?? hub.weatherSummary),
        warningMessage: text(w.warning_message ?? w.warningMessage),
        isBadWeather: bool(w.is_bad_weather ?? w.isBadWeather),
      } : undefined }];
  });
}
