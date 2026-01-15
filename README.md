# pv-ui

Minimal dashboard for visualizing real-time energy flow from Sungrow hybrid inverters via InfluxDB 1.8.

## Local dev

Frontend:

```bash
cd frontend
npm install
npm run dev
```

Backend:

```bash
cd backend
npm install
INFLUX_URL=http://localhost:8086 INFLUX_DB=sungrow npm run dev
```

## Docker

```bash
docker build -t pv-ui .
docker run -p 8080:8080 \
  -e INFLUX_URL=http://<your-influx-host>:8086 \
  -e INFLUX_DB=sungrow \
  -e INFLUX_USER= \
  -e INFLUX_PASS= \
  -e INFLUX_AUTH_TOKEN= \
  pv-ui
```

## API

- `GET /api/summary` -> latest aggregated data
- `GET /api/stream` -> server-sent events updates
