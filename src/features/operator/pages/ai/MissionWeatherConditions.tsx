import { useEffect, useState } from 'react';
import { DropdownSelect } from '../../../../components/ui/DropdownSelect';
import type { RouteOption, RouteWeatherConditions } from '../../types/operator';
import './mission-weather-conditions.css';
import './mission-analysis-evidence-extra.css';
import { getHubForecasts } from './missionAnalysisEvidence';

interface MissionWeatherConditionsProps {
  route: RouteOption;
  /** Analyze has not finished fetching the selected route yet. */
  isLoading?: boolean;
  rawRoute?: unknown;
  plannedDeparture?: string | Date;
}

function formatWeather(value: number | undefined, unit: string, decimals = 1): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? `${value.toFixed(decimals)}${unit}`
    : '—';
}

function weatherSignature(item: RouteWeatherConditions | undefined): string {
  if (!item) return 'missing';
  return JSON.stringify({
    temperatureC: item.temperatureC,
    windSpeedMs: item.windSpeedMs,
    windGustMs: item.windGustMs,
    humidityPct: item.humidityPct,
    precipitationMm: item.precipitationMm,
    conditionLabel: item.conditionLabel,
    warningMessage: item.warningMessage,
  });
}

/** Weather is part of the Analyze response, not a second API request.
 * This panel never spins indefinitely after Analyze completes without weather. */
function LegacyLegWeather({ route, isLoading = false }: MissionWeatherConditionsProps) {
  const [legIndex, setLegIndex] = useState(0);
  useEffect(() => setLegIndex(0), [route.id]);

  const legs = [...(route.legDetails ?? [])].sort((a, b) =>
    (a.sequence_no ?? 0) - (b.sequence_no ?? 0),
  );
  const perLegWeather = legs.map((leg) => leg.weather);
  const hasDistinctLegWeather = legs.length > 1 &&
    perLegWeather.some((item) => weatherSignature(item) !== weatherSignature(perLegWeather[0]));

  // Prefer the selected leg's own forecast, then the route's common forecast.
  // If Analyze only supplies leg weather, default to its first available leg.
  const activeLeg = legs[Math.min(legIndex, Math.max(legs.length - 1, 0))];
  const weather = activeLeg?.weather ?? route.weather ?? perLegWeather.find(Boolean);
  const hasValues = weather && [
    weather.temperatureC, weather.windSpeedMs, weather.windGustMs,
    weather.humidityPct, weather.precipitationMm, weather.conditionLabel,
    weather.weatherSummary,
  ].some((value) => value !== undefined && value !== '');

  return (
    <section className="mission-ai-evidence-weather mission-weather-panel" aria-label="Weather Conditions">
      <div className="mission-weather-panel-heading">
        <h2>Weather Conditions</h2>
        {hasDistinctLegWeather && (
          <DropdownSelect
            ariaLabel="View weather for flight leg"
            value={String(Math.min(legIndex, legs.length - 1))}
            options={legs.map((leg, index) => ({
              value: String(index),
              label: `Leg ${leg.sequence_no ?? index + 1}`,
            }))}
            onChange={(value) => setLegIndex(Number(value))}
            className="mission-weather-select"
          />
        )}
      </div>

      {!hasValues ? (
        isLoading ? (
          <div className="mission-weather-panel-loading" role="status" aria-live="polite">
            <span className="mission-weather-panel-spinner" aria-hidden="true" />
            <span>Loading weather conditions…</span>
          </div>
        ) : (
          <p className="mission-weather-panel-unavailable" role="status">
            Weather data was not provided by the Analyze response.
          </p>
        )
      ) : (
        <>
          <div className="mission-weather-panel-primary">
            <strong>{formatWeather(weather?.temperatureC, '°C')}</strong>
            {weather?.conditionLabel && <span title={weather.weatherSummary}>{weather.conditionLabel}</span>}
          </div>
          <div className="mission-weather-panel-grid">
            <div><small>Wind speed</small><strong>{formatWeather(weather?.windSpeedMs, ' m/s')}</strong></div>
            <div><small>Wind gust</small><strong>{formatWeather(weather?.windGustMs, ' m/s')}</strong></div>
            <div><small>Humidity</small><strong>{formatWeather(weather?.humidityPct, '%', 0)}</strong></div>
            <div><small>Precipitation</small><strong>{formatWeather(weather?.precipitationMm, ' mm', 2)}</strong></div>
          </div>
          {weather?.warningMessage && <p className="mission-weather-panel-warning">{weather.warningMessage}</p>}
          {!weather?.conditionLabel && weather?.weatherSummary && (
            <p className="mission-weather-panel-summary">{weather.weatherSummary}</p>
          )}
        </>
      )}
    </section>
  );
}

/** Hub forecasts are rendered only when supplied for this exact route. */
export function MissionWeatherConditions({ route, rawRoute, plannedDeparture, isLoading = false }: MissionWeatherConditionsProps) {
  const [selected, setSelected] = useState(0);
  useEffect(() => setSelected(0), [route.id]);
  const hubs = getHubForecasts(rawRoute);
  if (!hubs.length) return <LegacyLegWeather route={route} isLoading={isLoading} />;
  const index = Math.min(selected, hubs.length - 1);
  const hub = hubs[index];
  const w = hub.weather;
  const available = w && [w.temperatureC, w.conditionLabel, w.windSpeedMs, w.windGustMs,
  w.humidityPct, w.precipitationMm].some(v => v !== undefined);
  const offset = hub.offset;
  const parseDate = (value: string | Date | undefined) => {
    if (!value) return undefined;
    // Reject timezone-less timestamps rather than silently interpreting them in the browser zone.
    if (typeof value === 'string' && !/(Z|[+-]\d{2}:?\d{2})$/i.test(value)) return undefined;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isFinite(date.getTime()) ? date : undefined;
  };
  const origin = offset === 0 && index === 0;
  const explicitTime = parseDate(origin ? hub.estimatedDepartureAt : hub.estimatedArrivalAt);
  const start = parseDate(plannedDeparture);
  const estimate = explicitTime ?? (start && offset !== undefined
    ? new Date(start.getTime() + offset * 60_000) : undefined);
  const dateTime = (date: Date) => new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date);
  const validAt = parseDate(hub.forecastValidAt);
  const timeText = estimate ? dateTime(estimate) : offset === undefined ? '—' : offset === 0 ? 'Departure' : `+${Number(offset.toFixed(1))} min`;
  const timeLabel = estimate ? origin ? 'Planned departure' : explicitTime ? 'Estimated arrival' : 'Flight-only ETA' : origin ? 'Route start' : 'Flight-time offset';
  const timeHint = estimate && !explicitTime && !origin ? 'Calculated from planned departure and flight-time offset; excludes unconfirmed ground stops.' : undefined;
  const source = hub.isForecast === true ? 'Analysis forecast' : hub.isForecast === false ? 'Current data' : 'Weather data';
  const sourceHint = validAt ? `Forecast valid at ${dateTime(validAt)} (UTC+7).` : 'Weather from the Analyze response; forecast time for the planned schedule is not verified.';
  return <section className="mission-ai-evidence-weather mission-weather-panel mission-weather-by-hub" aria-label="Weather Conditions">
    <div className="mission-weather-panel-heading">
      <h2>Weather Conditions</h2>
      <DropdownSelect
        ariaLabel="View weather for hub"
        value={String(index)}
        options={hubs.map((item, i) => ({ value: String(i), label: item.name }))}
        onChange={(value) => setSelected(Number(value))}
        className="mission-weather-select"
      />
    </div>
    <div className="mission-weather-offset" title={timeHint}><span>{timeLabel}</span><strong>{timeText}</strong></div>
    {available ? <>
      <div className="mission-weather-panel-primary"><strong>{formatWeather(w?.temperatureC, '°C')}</strong>
        {w?.conditionLabel && <span title={w.weatherSummary}>{w.conditionLabel}</span>}<span className="mission-weather-source" title={sourceHint}>{source}</span></div>
      <div className="mission-weather-panel-grid">
        <div><small>Wind speed</small><strong>{formatWeather(w?.windSpeedMs, ' m/s')}</strong></div>
        <div><small>Wind gust</small><strong>{formatWeather(w?.windGustMs, ' m/s')}</strong></div>
        <div><small>Humidity</small><strong>{formatWeather(w?.humidityPct, '%', 0)}</strong></div>
        <div><small>Precipitation</small><strong>{formatWeather(w?.precipitationMm, ' mm', 2)}</strong></div>
      </div>

    </> : <p className="mission-weather-panel-unavailable">Weather data is not available for this hub.</p>}
  </section>;
}
