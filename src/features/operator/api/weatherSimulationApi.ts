import { operatorApiRequest } from './orderApi';

const PATH = '/operator/missions/weather/simulation';
export type WeatherPreset = 'clear' | 'breezy' | 'rainy';
export interface WeatherSimulationConfig {
  enabled: boolean;
  mode: 'live' | 'simulated';
  preset: WeatherPreset;
  available_presets: WeatherPreset[];
  simulated_weather: {
    temperature: number | null;
    humidity: number | null;
    wind_speed: number | null;
    wind_gust: number | null;
    wind_direction: number | null;
    precipitation: number | null;
    pressure: number | null;
    cloud_cover: number | null;
    weather_code: number | null;
    condition_label: string;
  };
}
export type WeatherSimulationUpdate = { enabled?: boolean; preset?: WeatherPreset };

export const weatherPresetLabels: Record<WeatherPreset, string> = {
  clear: 'Clear sky', breezy: 'Breezy', rainy: 'Heavy rain',
};

export function isWeatherPreset(value: unknown): value is WeatherPreset {
  return value === 'clear' || value === 'breezy' || value === 'rainy';
}

export function readWeatherSimulation(payload: unknown): WeatherSimulationConfig {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid weather configuration.');
  const raw = payload as Record<string, unknown>;
  const config = (raw.config ?? raw) as Partial<WeatherSimulationConfig>;
  if (!config || typeof config.enabled !== 'boolean' ||
      config.mode !== (config.enabled ? 'simulated' : 'live') || !isWeatherPreset(config.preset) ||
      !Array.isArray(config.available_presets) || !config.available_presets.every(isWeatherPreset) ||
      !config.available_presets.includes(config.preset) || !config.simulated_weather ||
      typeof config.simulated_weather.condition_label !== 'string') {
    throw new Error('Invalid weather configuration returned by the server.');
  }
  return config as WeatherSimulationConfig;
}

export async function getWeatherSimulationApi(): Promise<WeatherSimulationConfig> {
  return readWeatherSimulation(await operatorApiRequest<unknown>(PATH));
}

export async function updateWeatherSimulationApi(payload: WeatherSimulationUpdate): Promise<WeatherSimulationConfig> {
  const result = await operatorApiRequest<unknown>(PATH, { method: 'PATCH', body: JSON.stringify(payload) });
  const config = readWeatherSimulation(result);
  if ((payload.enabled !== undefined && config.enabled !== payload.enabled) ||
      (payload.preset !== undefined && config.preset !== payload.preset)) {
    throw new Error('Server did not confirm the requested weather setting.');
  }
  return config;
}

/** Start new planning visits with authoritative live weather. A same-draft
 * return from AI details can keep its explicitly chosen source, but only if
 * BE still reports the identical configuration. Never infer mode from preset.
 */
export async function preparePlanningWeather(preserve?: WeatherSimulationConfig): Promise<{
  config: WeatherSimulationConfig;
  resumed: boolean;
}> {
  const current = await getWeatherSimulationApi();
  const sameSettings = preserve && current.enabled === preserve.enabled &&
    current.mode === preserve.mode && current.preset === preserve.preset &&
    (Object.keys(current.simulated_weather) as Array<keyof WeatherSimulationConfig['simulated_weather']>)
      .every(key => current.simulated_weather[key] === preserve.simulated_weather[key]);
  if (sameSettings) return { config: current, resumed: true };
  const config = current.enabled ? await updateWeatherSimulationApi({ enabled: false }) : current;
  return { config, resumed: false };
}
