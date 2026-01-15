# pv-ui implementation plan

## Goal
Create a lightweight web app that visualizes real-time energy flows for a Sungrow hybrid inverter + batteries, similar to the iSolarCloud plant view. Data comes from an InfluxDB 1.8 instance fed by Modbus.

## Architecture overview
- Frontend and backend are separate projects; the backend serves the built frontend in production.
- Backend proxies InfluxDB to avoid exposing credentials and handles aggregation across multiple inverter serials.
- Frontend consumes a small summary API plus an SSE stream for live updates.
- Single container deployment to a Docker host where InfluxDB is reachable.

## Technology choices
- Frontend: React + Vite + TypeScript
- Backend: Node.js + Express
- Data access: InfluxDB 1.8 HTTP API (InfluxQL)
- Realtime: Server-Sent Events (SSE)
- Packaging: Docker multi-stage build

## Data contract
Summary payload used by the UI:
- `timestamp` (ISO string)
- `pv_w` (number)
- `battery_w` (number, negative = discharge, positive = charge)
- `grid_w` (number, positive = export, negative = import)
- `house_w` (number, derived)
- `battery_soc` (number | null)
- `inverter_w` (number)
- `status` ("normal" | "offline" | "warning")

## InfluxQL queries
Aggregated across inverter serials:
- PV: `SELECT SUM(last_total_dc_power) FROM (SELECT last(total_dc_power) as last_total_dc_power FROM sungather GROUP BY serial fill(previous))`
- Battery net load: `SELECT SUM(net_battery_load) FROM (SELECT (LAST(battery_power) * (LAST(state_battery_charging) - LAST(state_battery_discharging))) AS net_battery_load FROM sungather GROUP BY serial)`
- Grid: `SELECT SUM(last_export_power_hybrid) FROM (SELECT last(export_power_hybrid) as last_export_power_hybrid FROM sungather GROUP BY serial fill(previous))`
- Battery SOC: `SELECT MAX(last_battery_level) FROM (SELECT last(battery_level) as last_battery_level FROM sungather GROUP BY serial fill(previous))`
- Household: derived as `pv_w - grid_w - battery_w`

## Energy flow logic
Compute directional flows from summary values:
- PV to house/battery/grid
- Grid to house/battery
- Battery to house/grid
Flow directions follow sign conventions for battery and grid.

## Project structure
- `frontend/` React UI
- `backend/` API + SSE server
- `Dockerfile`, `docker-compose.yml`
- `README.md`, `PLANS.md`

## Implementation plan
1) Scaffold frontend/backend projects and dev scripts
2) Implement backend Influx aggregation, summary endpoint, and SSE stream
3) Build the UI layout with animated energy beams and status badges
4) Wire real-time data into the UI and validate flow directions
5) Package with Docker and document deployment

## Deployment plan
- Build Docker image locally or via CI
- Run container on Docker host with env vars:
  - `INFLUX_URL`, `INFLUX_DB`, `INFLUX_USER`, `INFLUX_PASS` or `INFLUX_AUTH_TOKEN`
  - `POLL_MS` (optional)
- Reverse proxy (optional) for TLS and custom domain
