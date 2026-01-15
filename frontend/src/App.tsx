import React, { useEffect, useMemo, useState } from "react";

type Summary = {
  timestamp: string;
  pv_w: number;
  battery_w: number;
  grid_w: number;
  house_w: number;
  battery_soc: number | null;
  inverter_w: number;
  status: "normal" | "offline" | "warning";
};

type Flow = {
  id: string;
  from: "pv" | "grid" | "battery";
  to: "house" | "grid" | "battery";
  value: number;
};

const INITIAL_SUMMARY: Summary = {
  timestamp: new Date().toISOString(),
  pv_w: 0,
  battery_w: 0,
  grid_w: 0,
  house_w: 0,
  battery_soc: null,
  inverter_w: 0,
  status: "normal"
};

const formatPower = (watts: number) => {
  const abs = Math.abs(watts);
  if (abs >= 1000) {
    return `${(watts / 1000).toFixed(2)} kW`;
  }
  return `${Math.round(watts)} W`;
};

const clampToZero = (value: number) => (Number.isFinite(value) ? value : 0);

const computeFlows = (summary: Summary): Flow[] => {
  const pv = Math.max(0, summary.pv_w);
  const battery = clampToZero(summary.battery_w);
  const grid = clampToZero(summary.grid_w);
  const house = Math.max(0, summary.house_w);

  const batteryCharge = Math.max(0, battery);
  const batteryDischarge = Math.max(0, -battery);
  const gridExport = Math.max(0, grid);
  const gridImport = Math.max(0, -grid);

  let pvRemaining = pv;
  let houseRemaining = house;
  let batteryChargeRemaining = batteryCharge;
  let gridExportRemaining = gridExport;

  const pvToHouse = Math.min(pvRemaining, houseRemaining);
  pvRemaining -= pvToHouse;
  houseRemaining -= pvToHouse;

  const pvToBattery = Math.min(pvRemaining, batteryChargeRemaining);
  pvRemaining -= pvToBattery;
  batteryChargeRemaining -= pvToBattery;

  const pvToGrid = Math.min(pvRemaining, gridExportRemaining);
  pvRemaining -= pvToGrid;
  gridExportRemaining -= pvToGrid;

  const batteryToHouse = Math.min(batteryDischarge, houseRemaining);
  houseRemaining -= batteryToHouse;
  let batteryDischargeRemaining = batteryDischarge - batteryToHouse;

  const batteryToGrid = Math.min(batteryDischargeRemaining, gridExportRemaining);
  batteryDischargeRemaining -= batteryToGrid;
  gridExportRemaining -= batteryToGrid;

  const gridToHouse = Math.min(gridImport, houseRemaining);
  houseRemaining -= gridToHouse;
  let gridImportRemaining = gridImport - gridToHouse;

  const gridToBattery = Math.min(gridImportRemaining, batteryChargeRemaining);
  gridImportRemaining -= gridToBattery;
  batteryChargeRemaining -= gridToBattery;

  return [
    { id: "pv-house", from: "pv", to: "house", value: pvToHouse },
    { id: "pv-battery", from: "pv", to: "battery", value: pvToBattery },
    { id: "pv-grid", from: "pv", to: "grid", value: pvToGrid },
    { id: "grid-house", from: "grid", to: "house", value: gridToHouse },
    { id: "grid-battery", from: "grid", to: "battery", value: gridToBattery },
    { id: "battery-house", from: "battery", to: "house", value: batteryToHouse },
    { id: "battery-grid", from: "battery", to: "grid", value: batteryToGrid }
  ];
};

const useSummary = () => {
  const [summary, setSummary] = useState<Summary>(INITIAL_SUMMARY);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let canceled = false;
    const controller = new AbortController();

    const load = async () => {
      try {
        const res = await fetch("/api/summary", { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as Summary;
        if (!canceled) {
          setSummary(data);
          setConnected(true);
        }
      } catch {
        if (!canceled) setConnected(false);
      }
    };

    load();

    let eventSource: EventSource | null = null;
    try {
      eventSource = new EventSource("/api/stream");
      eventSource.onmessage = (event) => {
        const data = JSON.parse(event.data) as Summary;
        if (!canceled) {
          setSummary(data);
          setConnected(true);
        }
      };
      eventSource.onerror = () => {
        if (!canceled) setConnected(false);
      };
    } catch {
      setConnected(false);
    }

    const fallback = window.setInterval(load, 8000);

    return () => {
      canceled = true;
      controller.abort();
      if (eventSource) eventSource.close();
      window.clearInterval(fallback);
    };
  }, []);

  return { summary, connected };
};

const FlowLine: React.FC<{
  d: string;
  color: string;
  value: number;
  reverse?: boolean;
}> = ({ d, color, value, reverse }) => {
  const active = value > 10;
  return (
    <path
      d={d}
      className={`flow ${active ? "flow--active" : ""} ${
        reverse ? "flow--reverse" : ""
      }`}
      style={{ stroke: color }}
    />
  );
};

export default function App() {
  const { summary, connected } = useSummary();
  const flows = useMemo(() => computeFlows(summary), [summary]);

  const statusLabel = connected ? "Normal" : "Offline";
  const statusClass = connected ? "status--ok" : "status--warn";

  const flowMap = Object.fromEntries(flows.map((flow) => [flow.id, flow]));

  return (
    <div className="app">
      <header className="topbar">
        <div className="status">
          <span className={`status-pill ${statusClass}`}>{statusLabel}</span>
          <span className="status-sub">Last update {new Date(summary.timestamp).toLocaleTimeString()}</span>
        </div>
        <div className="metrics">
          <div>
            <div className="metric-label">Inverter Power</div>
            <div className="metric-value">{formatPower(summary.inverter_w)}</div>
          </div>
          <div>
            <div className="metric-label">Installed Power</div>
            <div className="metric-value">23.80 kWp</div>
          </div>
        </div>
      </header>

      <section className="diagram">
        <svg className="flows" viewBox="0 0 900 520" aria-hidden="true">
          <FlowLine
            d="M450 120 C450 180 450 200 450 230"
            color="var(--pv)"
            value={flowMap["pv-house"]?.value ?? 0}
          />
          <FlowLine
            d="M450 230 C380 240 330 260 300 290"
            color="var(--pv)"
            value={flowMap["pv-battery"]?.value ?? 0}
          />
          <FlowLine
            d="M450 230 C520 240 570 260 600 290"
            color="var(--pv)"
            value={flowMap["pv-grid"]?.value ?? 0}
          />
          <FlowLine
            d="M270 350 C340 360 390 370 430 380"
            color="var(--battery)"
            value={flowMap["battery-house"]?.value ?? 0}
            reverse
          />
          <FlowLine
            d="M630 350 C560 360 510 370 470 380"
            color="var(--grid)"
            value={flowMap["grid-house"]?.value ?? 0}
          />
          <FlowLine
            d="M270 350 C320 410 360 440 420 460"
            color="var(--battery)"
            value={flowMap["battery-grid"]?.value ?? 0}
            reverse
          />
          <FlowLine
            d="M630 350 C580 410 540 440 480 460"
            color="var(--grid)"
            value={flowMap["grid-battery"]?.value ?? 0}
          />
        </svg>

        <div className="node node--pv">
          <div className="node-icon">PV</div>
          <div className="node-value">{formatPower(summary.pv_w)}</div>
          <div className="node-label">Solar</div>
        </div>

        <div className="node node--house">
          <div className="node-icon">HOME</div>
          <div className="node-value">{formatPower(summary.house_w)}</div>
          <div className="node-label">Home</div>
        </div>

        <div className="node node--battery">
          <div className="node-icon">BAT</div>
          <div className="node-value">{formatPower(summary.battery_w)}</div>
          <div className="node-label">
            Battery {summary.battery_soc === null ? "" : `${summary.battery_soc.toFixed(0)}%`}
          </div>
        </div>

        <div className="node node--grid">
          <div className="node-icon">GRID</div>
          <div className="node-value">{formatPower(summary.grid_w)}</div>
          <div className="node-label">Grid</div>
        </div>
      </section>
    </div>
  );
}
