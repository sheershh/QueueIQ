"use client";

// The 3D county map (same encoding as the Streamlit map, decisions D-059): in the covered states
// each county is raised by the requests filed there in the five years before 2026 (square-root
// scale) and colored by the share of them already withdrawn. Click a county to choose it.
import { FlyToInterpolator, MapView, type MapViewState, type PickingInfo } from "@deck.gl/core";
import { GeoJsonLayer } from "@deck.gl/layers";
import DeckGL from "@deck.gl/react";
import { useMemo, useState } from "react";
import { shareText } from "@/lib/format";
import {
  type CountyFeature,
  type MapData,
  rampColor,
  rgb,
  type StateFeature,
  stateCenter,
} from "@/lib/geo";
import { C } from "@/lib/palette";

const METERS_PER_SQRT_REQUEST = 12_000;
const HOME: MapViewState = { longitude: -95.5, latitude: 38.6, zoom: 3.25, pitch: 45, bearing: -8 };
// Phones: further out and less tilted, so the whole covered area fits a narrow box.
const PHONE_HOME: MapViewState = { longitude: -97, latitude: 39.5, zoom: 2.05, pitch: 25, bearing: -4 };
const home = () => (typeof window !== "undefined" && window.innerWidth < 640 ? PHONE_HOME : HOME);
const SELECTED = rgb(C.ink);
const HOVER = rgb("#FFFFFF", 150);

interface Props {
  data: MapData;
  state: string;
  county: string | null; // selected county key; null = the state's busiest county is assumed
  assumedKey: string | null;
  onSelect: (key: string, state: string) => void;
}

export default function MapPicker({ data, state, county, assumedKey, onSelect }: Props) {
  // Open on every covered state; phones start further out so the whole area fits.
  const [view, setView] = useState<MapViewState>(home);
  const reduce = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  // Fly to a state chosen from the list (the map's own clicks are already in view).
  const [shownState, setShownState] = useState(state);
  if (state !== shownState) {
    setShownState(state);
    const c = stateCenter(data.states, state);
    if (c && Math.hypot(view.longitude - c[0], view.latitude - c[1]) > 4) {
      setView({
        ...view,
        longitude: c[0],
        latitude: c[1],
        zoom: Math.max(view.zoom, 4.6),
        transitionDuration: reduce ? 0 : 1100,
        transitionInterpolator: new FlyToInterpolator(),
      });
    }
  }

  const shown = county ?? assumedKey;
  const layers = [
    new GeoJsonLayer<StateFeature["properties"]>({
      id: "states",
      data: data.states,
      filled: true,
      stroked: true,
      getFillColor: (f) => (f.properties.covered ? rgb("#111B2E") : rgb("#0A1120")),
      getLineColor: rgb("#2C3A52"),
      lineWidthMinPixels: 0.8,
    }),
    new GeoJsonLayer<CountyFeature["properties"]>({
      id: "counties",
      data: data.counties,
      extruded: true,
      filled: true,
      stroked: false,
      pickable: true,
      autoHighlight: true,
      highlightColor: HOVER,
      getElevation: (f) => Math.sqrt(f.properties.requests) * METERS_PER_SQRT_REQUEST,
      getFillColor: (f) => (f.properties.key === shown ? SELECTED : rgb(rampColor(f.properties.share))),
      material: { ambient: 0.6, diffuse: 0.55, shininess: 12, specularColor: [40, 40, 40] },
      updateTriggers: { getFillColor: [shown] },
      onClick: (info: PickingInfo<CountyFeature>) => {
        if (info.object) onSelect(info.object.properties.key, info.object.properties.state);
      },
    }),
  ];

  const zoom = (by: number) =>
    setView((v) => ({ ...v, zoom: Math.min(9, Math.max(2.5, v.zoom + by)), transitionDuration: reduce ? 0 : 250 }));

  return (
    <div className="relative h-full w-full overflow-hidden rounded-lg bg-panel">
      <DeckGL
        views={new MapView({ repeat: false })}
        viewState={view}
        onViewStateChange={({ viewState }) => setView(viewState as MapViewState)}
        controller={{ scrollZoom: false, dragRotate: true, touchRotate: true, keyboard: true }}
        layers={layers}
        getCursor={({ isHovering, isDragging }) => (isDragging ? "grabbing" : isHovering ? "pointer" : "grab")}
        getTooltip={(info: PickingInfo) => {
          const p = (info.object as CountyFeature | undefined)?.properties;
          if (!p) return null;
          return {
            text:
              `${p.name} County, ${p.state}\n` +
              `${p.requests.toLocaleString("en-US")} request${p.requests === 1 ? "" : "s"} filed in the five years before 2026` +
              (p.share === null ? "" : `, ${shareText(p.share)} already withdrawn`),
            style: {
              background: C.panel,
              color: C.ink,
              border: `1px solid ${C.rule}`,
              fontFamily: "var(--font-manrope), sans-serif",
              fontSize: "14px",
              lineHeight: "1.4",
              padding: "8px 10px",
              borderRadius: "6px",
              whiteSpace: "pre-line",
              maxWidth: "260px",
            },
          };
        }}
      />
      <div className="absolute right-3 bottom-3 flex flex-col overflow-hidden rounded-md border border-rule bg-panel text-[18px] leading-none shadow-sm">
        <button type="button" aria-label="Zoom in" className="px-3 py-2 hover:bg-ink/10" onClick={() => zoom(0.6)}>
          +
        </button>
        <button type="button" aria-label="Zoom out" className="border-t border-rule px-3 py-2 hover:bg-ink/10" onClick={() => zoom(-0.6)}>
          −
        </button>
        <button
          type="button"
          className="border-t border-rule px-2 py-2 text-[13px] hover:bg-ink/10"
          onClick={() => setView({ ...home(), transitionDuration: reduce ? 0 : 900, transitionInterpolator: new FlyToInterpolator() })}
        >
          Reset
        </button>
      </div>
    </div>
  );
}
