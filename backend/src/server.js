import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const port = Number(process.env.PORT || 8080);

const influxUrl = process.env.INFLUX_URL || "http://localhost:8086";
const influxDb = process.env.INFLUX_DB || "sungrow";
const influxUser = process.env.INFLUX_USER || "";
const influxPass = process.env.INFLUX_PASS || "";
const influxToken = process.env.INFLUX_AUTH_TOKEN || "";
const pollMs = Number(process.env.POLL_MS || 4000);
const influxTimeoutMs = Number(process.env.INFLUX_TIMEOUT_MS || 5000);

const QUERIES = {
  pv_w:
    "SELECT SUM(last_total_dc_power) FROM (SELECT last(total_dc_power) as last_total_dc_power FROM sungather GROUP BY serial fill(previous))",
  battery_w:
    "SELECT SUM(net_battery_load) FROM (SELECT (LAST(battery_power) * (LAST(state_battery_charging) - LAST(state_battery_discharging))) AS net_battery_load FROM sungather GROUP BY serial)",
  grid_w:
    "SELECT SUM(last_export_power_hybrid) FROM (SELECT last(export_power_hybrid) as last_export_power_hybrid FROM sungather GROUP BY serial fill(previous))",
  battery_soc:
    "SELECT MAX(last_battery_level) FROM (SELECT last(battery_level) as last_battery_level FROM sungather GROUP BY serial fill(previous))"
};

const toNumber = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};

const queryInflux = async (query) => {
  const url = new URL("/query", influxUrl);
  url.searchParams.set("db", influxDb);
  url.searchParams.set("q", query);

  const headers = {};
  if (influxToken) {
    headers.Authorization = `Token ${influxToken}`;
  }

  if (influxUser && influxPass) {
    url.searchParams.set("u", influxUser);
    url.searchParams.set("p", influxPass);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), influxTimeoutMs);

  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Influx error ${res.status}`);
    }
    return res.json();
  } finally {
    clearTimeout(timeout);
  }
};

const extractValue = (data) => {
  const series = data?.results?.[0]?.series?.[0];
  const row = series?.values?.[0];
  if (!row || row.length < 2) return 0;
  return toNumber(row[1]);
};

const buildSummary = async () => {
  const [pvData, batteryData, gridData, socData] = await Promise.all([
    queryInflux(QUERIES.pv_w),
    queryInflux(QUERIES.battery_w),
    queryInflux(QUERIES.grid_w),
    queryInflux(QUERIES.battery_soc)
  ]);

  const pv_w = extractValue(pvData);
  const battery_w = extractValue(batteryData);
  const grid_w = extractValue(gridData);
  const battery_soc = (() => {
    const soc = extractValue(socData);
    return Number.isFinite(soc) ? soc : null;
  })();

  const house_w = pv_w - grid_w - battery_w;
  const inverter_w = pv_w;

  return {
    timestamp: new Date().toISOString(),
    pv_w,
    battery_w,
    grid_w,
    house_w,
    battery_soc,
    inverter_w,
    status: "normal"
  };
};

app.get("/api/summary", async (_req, res) => {
  try {
    const summary = await buildSummary();
    res.json(summary);
  } catch (error) {
    res.status(503).json({
      timestamp: new Date().toISOString(),
      pv_w: 0,
      battery_w: 0,
      grid_w: 0,
      house_w: 0,
      battery_soc: null,
      inverter_w: 0,
      status: "offline",
      error: error instanceof Error ? error.message : "Influx unavailable"
    });
  }
});

app.get("/api/stream", async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  let closed = false;

  const send = async () => {
    try {
      const summary = await buildSummary();
      res.write(`data: ${JSON.stringify(summary)}\n\n`);
    } catch {
      res.write(
        `data: ${JSON.stringify({
          timestamp: new Date().toISOString(),
          pv_w: 0,
          battery_w: 0,
          grid_w: 0,
          house_w: 0,
          battery_soc: null,
          inverter_w: 0,
          status: "offline"
        })}\n\n`
      );
    }
  };

  const interval = setInterval(() => {
    if (!closed) send();
  }, pollMs);

  req.on("close", () => {
    closed = true;
    clearInterval(interval);
  });

  await send();
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const staticDir = process.env.STATIC_DIR || path.join(__dirname, "..", "..", "frontend", "dist");

app.use(express.static(staticDir));

app.get("*", (_req, res) => {
  res.sendFile(path.join(staticDir, "index.html"));
});

app.listen(port, () => {
  console.log(`pv-ui backend listening on ${port}`);
});
