// Map data (public/data/*.json, written by scripts/site_data.py) and the map's color encoding.
import type { Feature, FeatureCollection, Geometry } from "geojson";

export interface CountyProps {
  key: string;
  name: string;
  state: string;
  requests: number; // requests filed in the county in the five years before the entry date
  share: number | null; // share of those already withdrawn (null when there were none)
}
export interface StateProps {
  state: string;
  name: string;
  covered: boolean;
}
export type CountyFeature = Feature<Geometry, CountyProps>;
export type StateFeature = Feature<Geometry, StateProps>;

export interface MapData {
  counties: FeatureCollection<Geometry, CountyProps>;
  states: FeatureCollection<Geometry, StateProps>;
  byKey: Map<string, CountyProps>;
}

// One hue, pale peach to deep ember: share of nearby requests already withdrawn. Ember is the
// withdrawn colour, so the redder a county, the more of its requests have withdrawn. Checked as an
// ordered scale on the dark panel (monotone lightness, visible steps, one hue) with the dataviz
// palette validator. The home page's globe lights use the same scale.
export const RAMP = ["#FCE0C4", "#F0C0A3", "#E3A082", "#D58162", "#C66041", "#B53D1C"];
export const NO_DATA = "#1C273A";

export const rgb = (hex: string, a = 255): [number, number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
  a,
];

export function rampColor(share: number | null): string {
  if (share === null) return NO_DATA;
  return RAMP[Math.min(Math.floor(share * RAMP.length), RAMP.length - 1)];
}

let loading: Promise<MapData> | null = null;

export function loadMapData(): Promise<MapData> {
  loading ??= Promise.all([
    fetch("/data/counties.json").then((r) => r.json()),
    fetch("/data/states.json").then((r) => r.json()),
  ]).then(([counties, states]) => ({
    counties,
    states,
    byKey: new Map(
      (counties as MapData["counties"]).features.map((f) => [f.properties.key, f.properties]),
    ),
  }));
  return loading;
}

/** Center of a state's outline (bounding box), for flying the map to it. */
export function stateCenter(states: MapData["states"], code: string): [number, number] | null {
  const f = states.features.find((s) => s.properties.state === code);
  if (!f) return null;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") {
      const [x, y] = c as number[];
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  walk((f.geometry as { coordinates: unknown }).coordinates);
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}
