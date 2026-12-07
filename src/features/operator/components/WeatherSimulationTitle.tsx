import { ChevronDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../../../components/ui/Popover';
import { Switch } from '../../../components/ui/Switch';
import { DropdownSelect } from '../../../components/ui/DropdownSelect';
import { isWeatherPreset, weatherPresetLabels, type WeatherSimulationConfig, type WeatherSimulationUpdate } from '../api/weatherSimulationApi';
import './weather-simulation-title.css';

type Props = {
  config?: WeatherSimulationConfig;
  loading: boolean;
  busy: boolean;
  disabled?: boolean;
  error?: string;
  onRetry: () => void;
  onUpdate: (payload: WeatherSimulationUpdate) => void;
};

export function WeatherSimulationTitle({ config, loading, busy, disabled, error, onRetry, onUpdate }: Props) {
  const simulated = config?.mode === 'simulated';
  return (
    <span className="mission-weather-title">
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className="mission-weather-title-trigger" aria-label="Choose flight route — Weather settings" title="Weather settings">
            Choose flight route <ChevronDown size={12} aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" sideOffset={8} className="mission-weather-settings-popover">
          <strong className="mission-weather-settings-heading">Weather settings</strong>
          {config ? <>
            <div className="mission-weather-settings-row">
              <span>Simulate weather</span>
              <Switch aria-label="Simulate weather" checked={config.enabled}
                disabled={busy || loading || disabled}
                onCheckedChange={enabled => onUpdate({ enabled })} />
            </div>
            {config.enabled && <div className="mission-weather-settings-field">
              <span>Weather preset</span>
              <DropdownSelect ariaLabel="Weather preset" value={config.preset}
                options={config.available_presets.map(value => ({ value, label: weatherPresetLabels[value] }))}
                disabled={busy || loading || disabled}
                onChange={value => { if (isWeatherPreset(value) && value !== config.preset) onUpdate({ preset: value }); }} />
            </div>}
            {/* <p className="mission-weather-settings-note">{simulated ? 'Simulated weather · System-wide testing.' : 'Live weather from Open-Meteo.'}</p>
            <p className="mission-weather-settings-note">Simulator only. Changes affect all simulated missions.</p> */}
          </> : <p className="mission-weather-settings-note">{loading ? 'Loading weather settings…' : 'Weather settings unavailable.'}</p>}
          {busy && <p className="mission-weather-settings-note" role="status">Updating weather and analyzing routes…</p>}
          {error && <p className="mission-weather-settings-error" role="alert">{error}</p>}
          {!config && !loading && !busy && <button type="button" className="mission-weather-settings-retry" onClick={onRetry}>Retry</button>}
        </PopoverContent>
      </Popover>
      {simulated && <span className="mission-weather-source" title={config ? weatherPresetLabels[config.preset] : undefined}>Simulated weather</span>}
    </span>
  );
}
