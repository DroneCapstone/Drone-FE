import { AdminSelect } from './AdminSelect';
import { Link } from "react-router-dom";
import { MapPin, Search, Plane, Plus, Minus, LocateFixed, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import "./HubDroneMap.css";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { OperatorPanel } from "../../operator/components/OperatorPanel";
import type { AdminDrone, AdminHub } from "../types";
import { droneTone, hubTone } from "../utils/adminDisplay";

maplibregl.setWorkerUrl(maplibreWorkerUrl);

type MapStyleChoice = "default" | "streets" | "satellite";

const MAPTILER_KEY = (import.meta.env.VITE_MAPTILER_API_KEY ?? "").trim();
const FALLBACK_CENTER: [number, number] = [106.7009, 10.7769];
const EXCLUDED_HUB_CODES = new Set(["HCM-04"]);
const DEFAULT_MAP_STYLE: MapStyleChoice = "streets";
const MARKER_GAP = 48;

type ScreenPoint = { x: number; y: number };
type HubGroup = { hubs: AdminHub[]; point: ScreenPoint };
type ScreenRect = { left: number; right: number; top: number; bottom: number };

// Group nearby markers in screen space, without changing any Hub coordinates.
function groupNearbyHubs(map: MapLibreMap, hubs: AdminHub[]): HubGroup[] {
  const groups: HubGroup[] = hubs.map((hub) => ({
    hubs: [hub],
    point: map.project([hub.longitude, hub.latitude]),
  }));
  for (;;) {
    let closest = MARKER_GAP;
    let pair: [number, number] | null = null;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i].point;
        const b = groups[j].point;
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (distance < closest) {
          closest = distance;
          pair = [i, j];
        }
      }
    }
    if (!pair) return groups;
    const [i, j] = pair;
    const a = groups[i];
    const b = groups[j];
    const total = a.hubs.length + b.hubs.length;
    groups[i] = {
      hubs: [...a.hubs, ...b.hubs],
      point: {
        x: (a.point.x * a.hubs.length + b.point.x * b.hubs.length) / total,
        y: (a.point.y * a.hubs.length + b.point.y * b.hubs.length) / total,
      },
    };
    groups.splice(j, 1);
  }
}

function rectanglesOverlap(a: ScreenRect, b: ScreenRect) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}


function mapStyleUrl(choice: MapStyleChoice) {
  const styleId = choice === "satellite" ? "hybrid-v4" : choice === "streets" ? "streets-v4" : "dataviz-v4-light";
  return `https://api.maptiler.com/maps/${styleId}/style.json?key=${encodeURIComponent(MAPTILER_KEY)}`;
}

function makeHubMarker(hub: AdminHub, droneCount: number, selected: boolean) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `admin-hub-network-marker${selected ? " is-selected" : ""}${hub.status !== "ACTIVE" ? " is-inactive" : ""}`;
  button.setAttribute("aria-label", `${hub.name}, ${droneCount} drones`);
  button.title = `${hub.code} · ${droneCount} drones`;

  const pin = document.createElement("span");
  pin.className = "admin-hub-network-marker__pin";
  pin.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 21s-6-5.4-6-10a6 6 0 1 1 12 0c0 4.6-6 10-6 10Z"></path>
      <circle cx="12" cy="11" r="2.5"></circle>
    </svg>
  `;

  const label = document.createElement("span");
  label.className = "admin-hub-network-marker__label";
  // Hub codes now come from Backend; do not interpolate them into innerHTML.
  label.append(document.createTextNode(`${hub.code} `));
  const count = document.createElement('span');
  count.textContent = `· ${droneCount}`;
  label.appendChild(count);

  button.append(pin, label);
  return button;
}

export function HubDroneMap({
  hubs,
  drones,
  onSelectHub,
}: {
  hubs: AdminHub[];
  drones: AdminDrone[];
  onSelectHub?: (hub: AdminHub) => void;
}) {
  const [selectedHubId, setSelectedHubId] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | AdminHub["status"]>("all");
  const [mapStyle, setMapStyle] = useState<MapStyleChoice>(DEFAULT_MAP_STYLE);
  const [mapReady, setMapReady] = useState(false);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const appliedStyleRef = useRef<MapStyleChoice>(DEFAULT_MAP_STYLE);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const visibleHubsRef = useRef<AdminHub[]>([]);

  const visibleHubs = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return hubs.filter((hub) => {
      if (EXCLUDED_HUB_CODES.has(hub.code)) return false;
      if (statusFilter !== "all" && hub.status !== statusFilter) return false;
      if (!keyword) return true;
      return `${hub.name} ${hub.code} ${hub.area} ${hub.address}`.toLowerCase().includes(keyword);
    });
  }, [hubs, query, statusFilter]);

  useEffect(() => {
    visibleHubsRef.current = visibleHubs;
    if (!selectedHubId || !visibleHubs.some((hub) => hub.id === selectedHubId)) {
      setSelectedHubId(visibleHubs[0]?.id ?? "");
    }
  }, [selectedHubId, visibleHubs]);

  const selectedHub = visibleHubs.find((hub) => hub.id === selectedHubId) ?? visibleHubs[0] ?? null;
  const selectedDrones = useMemo(
    () => (selectedHub ? drones.filter((drone) => drone.hubId === selectedHub.id) : []),
    [drones, selectedHub],
  );

  const fitVisibleHubs = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!visibleHubs.length) {
      map.flyTo({ center: FALLBACK_CENTER, zoom: 10, duration: 700 });
      return;
    }
    const bounds = new maplibregl.LngLatBounds();
    visibleHubs.forEach((hub) => bounds.extend([hub.longitude, hub.latitude]));
    map.fitBounds(bounds, { padding: 64, maxZoom: 13.4, duration: 700 });
  }, [visibleHubs]);

  const handleSelectHub = useCallback(
    (hub: AdminHub) => {
      setSelectedHubId(hub.id);
      onSelectHub?.(hub);
      const map = mapRef.current;
      if (map) {
        map.easeTo({ center: [hub.longitude, hub.latitude], zoom: Math.max(map.getZoom(), 12.6), duration: 500 });
      }
    },
    [onSelectHub],
  );

  useEffect(() => {
    if (!hostRef.current || mapRef.current || !MAPTILER_KEY) return;

    const map = new maplibregl.Map({
      container: hostRef.current,
      style: mapStyleUrl(DEFAULT_MAP_STYLE),
      center: FALLBACK_CENTER,
      zoom: 10,
      minZoom: 9,
      maxZoom: 18,
      attributionControl: false,
      cooperativeGestures: false,
    });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    mapRef.current = map;
    appliedStyleRef.current = DEFAULT_MAP_STYLE;

    // MapLibre tracks window resizes, not every change to its parent layout.
    let resizeFrame = 0;
    const resizeObserver = new ResizeObserver(() => {
      window.cancelAnimationFrame(resizeFrame);
      resizeFrame = window.requestAnimationFrame(() => {
        if (mapRef.current === map) map.resize();
      });
    });
    resizeObserver.observe(hostRef.current);

    const onLoad = () => {
      setMapReady(true);
      const seeded = visibleHubsRef.current;
      if (seeded.length) {
        const bounds = new maplibregl.LngLatBounds();
        seeded.forEach((hub) => bounds.extend([hub.longitude, hub.latitude]));
        map.fitBounds(bounds, { padding: 64, maxZoom: 13.4, duration: 0 });
      }
    };
    map.on("load", onLoad);

    return () => {
      resizeObserver.disconnect();
      window.cancelAnimationFrame(resizeFrame);
      map.remove();
      mapRef.current = null;
      markersRef.current.clear();
      setMapReady(false);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !MAPTILER_KEY || appliedStyleRef.current === mapStyle) return;
    appliedStyleRef.current = mapStyle;
    setMapReady(false);
    const onStyleLoad = () => setMapReady(true);
    map.once("style.load", onStyleLoad);
    map.setStyle(mapStyleUrl(mapStyle));
    return () => { map.off("style.load", onStyleLoad); };
  }, [mapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    let frame = 0;
    let clusterPopup: maplibregl.Popup | null = null;
    const clearMarkers = () => {
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current.clear();
    };
    const renderMarkers = () => {
      clearMarkers();
      const groups = groupNearbyHubs(map, visibleHubs);
      const labels: { element: HTMLElement; point: ScreenPoint; selected: boolean }[] = [];
      const occupied: ScreenRect[] = groups.map(({ point }) => ({
        left: point.x - 22, right: point.x + 22,
        top: point.y - 22, bottom: point.y + 22,
      }));

      groups.forEach(({ hubs: group, point }) => {
        const selected = group.some((hub) => hub.id === selectedHub?.id);
        if (group.length === 1) {
          const hub = group[0];
          const droneCount = drones.filter((drone) => drone.hubId === hub.id).length;
          const element = makeHubMarker(hub, droneCount, selected);
          element.addEventListener("click", () => {
            clusterPopup?.remove();
            handleSelectHub(hub);
          });
          const marker = new maplibregl.Marker({ element, anchor: "center" })
            .setLngLat([hub.longitude, hub.latitude])
            .addTo(map);
          markersRef.current.set(hub.id, marker);
          const label = element.querySelector<HTMLElement>(".admin-hub-network-marker__label");
          if (label) labels.push({ element: label, point, selected });
          return;
        }

        const center = map.unproject([point.x, point.y]);
        const element = document.createElement("button");
        element.type = "button";
        element.className = `admin-hub-network-marker admin-hub-network-cluster${selected ? " is-selected" : ""}`;
        element.setAttribute("aria-label", `${group.length} hubs. Zoom in to view hubs.`);
        element.title = group.map((hub) => hub.code).join(", ");
        const pin = document.createElement("span");
        pin.className = "admin-hub-network-marker__pin";
        pin.textContent = String(group.length);
        element.appendChild(pin);
        element.addEventListener("click", (event) => {
          event.stopPropagation();
          clusterPopup?.remove();
          if (map.getZoom() < map.getMaxZoom() - 0.1) {
            map.easeTo({ center, zoom: Math.min(map.getZoom() + 2, map.getMaxZoom()), duration: 450 });
            return;
          }
          // Co-located Hubs remain selectable even at maximum zoom.
          const list = document.createElement("div");
          list.className = "admin-hub-network-cluster__list";
          group.forEach((hub) => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = hub.code;
            button.addEventListener("click", () => {
              clusterPopup?.remove();
              handleSelectHub(hub);
            });
            list.appendChild(button);
          });
          clusterPopup = new maplibregl.Popup({ offset: 24, maxWidth: "240px" })
            .setLngLat(center).setDOMContent(list).addTo(map);
        });
        const marker = new maplibregl.Marker({ element, anchor: "center" }).setLngLat(center).addTo(map);
        markersRef.current.set(`cluster:${group.map((hub) => hub.id).join(",")}`, marker);
      });

      // Keep labels from covering other pins/labels. Prefer the selected Hub.
      labels.sort((a, b) => Number(b.selected) - Number(a.selected));
      const { clientWidth, clientHeight } = map.getContainer();
      labels.forEach(({ element, point }) => {
        const width = element.offsetWidth;
        const height = element.offsetHeight;
        const rect = {
          left: point.x - width / 2 - 3, right: point.x + width / 2 + 3,
          top: point.y + 26, bottom: point.y + 26 + height + 3,
        };
        const fits = rect.left >= 0 && rect.top >= 0 && rect.right <= clientWidth && rect.bottom <= clientHeight;
        const show = fits && !occupied.some((other) => rectanglesOverlap(rect, other));
        element.classList.toggle("is-hidden", !show);
        if (show) occupied.push(rect);
      });
    };
    const scheduleMarkers = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(renderMarkers);
    };
    map.on("moveend", scheduleMarkers);
    map.on("resize", scheduleMarkers);
    scheduleMarkers();
    return () => {
      window.cancelAnimationFrame(frame);
      map.off("moveend", scheduleMarkers);
      map.off("resize", scheduleMarkers);
      clusterPopup?.remove();
      clearMarkers();
    };
  }, [drones, handleSelectHub, mapReady, selectedHub?.id, visibleHubs]);

  useEffect(() => {
    if (!mapReady) return;
    fitVisibleHubs();
  }, [fitVisibleHubs, mapReady, visibleHubs.length]);

  const resetFilters = () => {
    setQuery("");
    setStatusFilter("all");
    setMapStyle(DEFAULT_MAP_STYLE);
    window.requestAnimationFrame(() => fitVisibleHubs());
  };

  return (
    <OperatorPanel title="Hub network map" eyebrow="NETWORK MAP">
      <div className="admin-hub-network-map">
        <div className="admin-hub-network-map__toolbar">
          <div className="admin-hub-network-map__search">
            <Search size={16} aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search hub ID or area..."
              aria-label="Search hub"
            />
          </div>

          <AdminSelect
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
            aria-label="Filter hub status"
          >
            <option value="all">All hubs</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </AdminSelect>

          <AdminSelect
            value={mapStyle}
            onChange={(event) => setMapStyle(event.target.value as MapStyleChoice)}
            aria-label="Map type"
          >
            <option value="default">Default map</option>
            <option value="streets">Streets</option>
            <option value="satellite">Satellite</option>
          </AdminSelect>

          <div className="admin-hub-network-map__controls">
            <button type="button" onClick={() => mapRef.current?.zoomIn({ duration: 250 })} aria-label="Zoom in" title="Zoom in">
              <Plus size={16} />
            </button>
            <button type="button" onClick={() => mapRef.current?.zoomOut({ duration: 250 })} aria-label="Zoom out" title="Zoom out">
              <Minus size={16} />
            </button>
            <button type="button" onClick={fitVisibleHubs} aria-label="Fit all visible hubs" title="Fit all visible hubs">
              <LocateFixed size={16} />
            </button>
            <button type="button" onClick={resetFilters} aria-label="Reset map filters" title="Reset map filters">
              <RotateCcw size={16} />
            </button>
          </div>
        </div>

        <div className="admin-hub-network-map__body">
          <div className="admin-hub-network-map__map-panel">
            {MAPTILER_KEY ? (
              <div ref={hostRef} className="admin-hub-network-map__canvas" />
            ) : (
              <div className="admin-hub-network-map__canvas admin-hub-network-map__canvas--empty">
                <p>Map is currently unavailable.</p>
              </div>
            )}
            {MAPTILER_KEY && !visibleHubs.length ? (
              <div className="admin-hub-network-map__empty-state">{query.trim() || statusFilter !== "all" ? "No hubs match the current filters." : "No hubs available on the map."}</div>
            ) : null}
          </div>

          <aside className="admin-hub-network-map__detail">
            {selectedHub ? (
              <>
                <div className="admin-hub-network-map__detail-header">
                  <div>
                    <span className="admin-hub-network-map__eyebrow">SELECTED HUB</span>
                    <h3>{selectedHub.name}</h3>
                  </div>
                  <StatusBadge tone={hubTone(selectedHub.status)}>{selectedHub.status}</StatusBadge>
                </div>

                <div className="admin-hub-network-map__address-row">
                  <MapPin size={15} aria-hidden="true" />
                  <span>{selectedHub.address}</span>
                </div>

                <div className="admin-hub-network-map__stats">
                  <div>
                    <span>Assigned drones</span>
                    <strong>{selectedDrones.length}</strong>
                  </div>
                  <div>
                    <span>Hub capacity</span>
                    <strong>{selectedHub.capacity} <small>slots</small></strong>
                  </div>
                </div>

                <div className="admin-hub-network-map__list-header">
                  <strong>Assigned drones</strong>
                  <span>{selectedDrones.length} drones</span>
                </div>

                <div className="admin-hub-network-map__drone-list">
                  {selectedDrones.length ? (
                    selectedDrones.map((drone) => (
                      <div key={drone.id} className="admin-hub-network-map__drone-item">
                        <span className="admin-hub-network-map__drone-icon" aria-hidden="true">
                          <Plane size={14} />
                        </span>
                        <div className="admin-hub-network-map__drone-copy">
                          <strong>{drone.id}</strong>
                          <div>{drone.name}</div>
                          <small>{drone.model}</small>
                        </div>
                        <div className="admin-hub-network-map__drone-meta">
                          <StatusBadge tone={drone.isActive ? droneTone(drone.status) : "neutral"}>
                            {drone.isActive ? drone.status.replaceAll("_", " ") : "INACTIVE"}
                          </StatusBadge>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="admin-hub-network-map__empty-copy">No drones assigned to this hub.</p>
                  )}
                </div>

                <Link className="admin-hub-network-map__detail-link" to={`/admin/network/hubs/${selectedHub.id}`}>
                  View Hub Detail
                </Link>
              </>
            ) : (
              <p className="admin-hub-network-map__empty-copy">{query.trim() || statusFilter !== "all" ? "Try a different search or reset the filters." : "No hub details available."}</p>
            )}
          </aside>
        </div>
      </div>
    </OperatorPanel>
  );
}
