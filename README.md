# ArchSync

**Real-Time Collaborative System Architecture Whiteboard & Live Traffic Simulator**

ArchSync lets engineers drag and drop distributed system components (Clients, Edge CDNs, Load Balancers, API Gateways, Microservices, Redis Caches, Message Queues, PostgreSQL Databases), connect topologies, collaborate simultaneously with live multiplayer cursors, and run real-time discrete-event traffic simulations to uncover bottlenecks, queuing latency spikes, and cascading failures.

---

## Architecture Highlights

### Frontend (React 19 + Vite + Non-React 60fps Canvas Engine)
- **Zero-Re-Render 60fps Spatial Engine** (`client/src/engine/`): High-frequency camera pan/zoom (`translate3d(x, y, 0) scale(z)`), node dragging, edge Bézier updates, and remote cursor tracking live outside React state inside direct DOM-bound stores and `requestAnimationFrame` loops.
- **Viewport Culling with Overscan Buffer** (`culling.js`): Only nodes whose bounding boxes intersect the visible viewport (+ overscan buffer) mount to the DOM, keeping 500+ node topologies smooth at 60fps.
- **LERP Remote Cursors** (`cursorLerp.js`): Frame-rate-independent exponential smoothing (`1 - exp(-18 * dt)`) interpolates throttled WebSocket cursor packets smoothly across screens.
- **Spring-Physics Magnetic Alignment** (`snapping.js`): Detects center and edge axis alignments while dragging, rendering dashed guide lines and applying damped harmonic spring snapping (`stiffness: 400`, `damping: 30`).
- **Live Traffic Packets & Node Heatmaps** (`packetAnimator.js`, `NodeCard.jsx`): Cubic Bézier SVG edges animate glowing particles via `SVGPathElement.getPointAtLength()`, shifting speed and color (emerald -> amber -> crimson) by load. Nodes exceeding 85% utilization trigger a GPU-accelerated radial pulse ring and render an inline SVG latency sparkline.
- **Command Pattern Undo/Redo** (`commandHistory.js`): Immutable `past`/`future` command stacks (`ADD_NODE`, `MOVE_NODE`, `UPDATE_NODE`, `CONNECT_EDGE`, `DELETE_NODE`, `DELETE_EDGE`, `REPLACE_GRAPH`) with `Ctrl+Z` / `Ctrl+Y` and live WebSocket delta broadcast.
- **Accessible Command Palette (`Ctrl+K`)** (`CommandPalette.jsx`): Fuzzy-search action palette with keyboard navigation, focus trap, and ARIA combobox/listbox semantics.
- **Shared-Element Inspector Transitions** (`InspectorDrawer.jsx`): Powered by Framer Motion `layoutId` transitions when inspecting components or switching Load Balancer algorithms (`round-robin`, `least-connections`, `weighted`, `ip-hash`).

### Backend (Node.js Modular Monolith)
- **Modular Structure** (`server/src/modules/`): Cleanly separated `auth`, `workspace`, and `simulation` modules (`routes` -> `controller` -> `service` -> `repository`), keeping business logic out of route handlers.
- **Horizontal WebSocket Layer** (`server/src/realtime/socketGateway.js`): Socket.io paired with `@socket.io/redis-adapter` for multi-instance room broadcasting and volatile cursor telemetry.
- **Redis Write-Behind Persistence** (`server/src/realtime/writeBehindCache.js`): Active room state lives in Redis for sub-millisecond reads/writes and flushes debounced snapshots (`5000ms` or immediately on room idle / shutdown) to PostgreSQL via Drizzle ORM.
- **Per-Property LWW Conflict Resolution** (`server/src/realtime/lwwEngine.js`): Logical timestamp (`Lamport clock` + `clientId`) conflict resolution per property path prevents concurrent edits (e.g., moving coordinates vs. updating config) from clobbering one another, with delete tombstones to prevent stale resurrections.
- **Offloaded `worker_threads` Simulation Pool** (`server/src/modules/simulation/workerPool.js`, `server/src/workers/trafficSimulator.worker.js`): Discrete-event M/M/c queuing theory and Monte Carlo P50/P95/P99 latency calculations run in a dedicated worker thread pool so the main Event Loop stays responsive.
- **Production Hardening**:
  - Stateless JWT access tokens + HTTP-only refresh token rotation with **token-family reuse detection** (`auth.service.js`).
  - Redis Sorted-Set **sliding-window rate limiter** (`rateLimiter.js`).
  - Structured JSON logging via **Pino** with `AsyncLocalStorage` correlation IDs (`X-Correlation-Id`) and `/health` checking PostgreSQL + Redis connectivity.

---

## Project Structure

```text
ArchSync/
├── client/                         # React + Vite frontend
│   └── src/
│       ├── engine/                 # Non-React 60fps logic (camera, culling, lerp, snapping, packetAnimator)
│       ├── components/
│       │   ├── canvas/             # InfiniteViewport, NodeCard, AnimatedEdge, LiveCursor, Minimap
│       │   └── ui/                 # TopToolbar, ComponentPalette, CommandPalette, InspectorDrawer, SimulationHUD
│       ├── store/                  # Zustand store + Command Pattern history + Architecture blueprints
│       ├── hooks/                  # useAuth, useWebSocket, useKeyboardShortcuts
│       └── styles/                 # CSS tokens & GPU-accelerated keyframes
├── server/                         # Node.js Modular Monolith (ESM)
│   └── src/
│       ├── modules/                # auth/, workspace/, simulation/
│       ├── realtime/               # socketGateway, presenceManager, writeBehindCache, lwwEngine
│       ├── workers/                # trafficSimulator.worker.js
│       ├── middleware/             # authGuard, rateLimiter, correlationId, errorHandler
│       └── config/                 # env validation, db (Drizzle/Postgres), redis, pino logger
└── docker-compose.yml              # One-command Postgres + Redis + Server + Client stack
```

---

## Quick Start

### Option 1: Full Docker Stack (PostgreSQL 16 + Redis 7 + Server + Client)
```bash
docker compose up --build
```
- Frontend: `http://localhost:5173`
- Backend API & Health: `http://localhost:4000/health`

### Option 2: Local Development (Zero-Docker Embedded Mode)
```bash
npm install
npm run dev
```
> By default, `npm run dev` sets `EMBEDDED_DEV_STORE=true` using in-process `@electric-sql/pglite` (WASM PostgreSQL) and an embedded Redis adapter so you can run, test, and collaborate immediately without installing Docker or external services. To point local dev at external Postgres/Redis instances, copy `.env.example` to `.env` with `EMBEDDED_DEV_STORE=false`.

### Running Tests & Build
```bash
npm test          # Runs Node server integration/unit tests + Vitest client engine tests
npm run build     # Builds production Vite bundle
```

---

## Keyboard Shortcuts
- `Ctrl+K` / `Cmd+K` — Open Fuzzy Command Palette
- `Ctrl+Z` / `Cmd+Z` — Undo
- `Ctrl+Y` / `Ctrl+Shift+Z` — Redo
- `Ctrl+Enter` — Toggle Live Traffic Simulation
- `F` / `Ctrl+0` — Fit Diagram to Screen
- `Space + Drag` or `Drag Canvas` — Pan Viewport
- `Mouse Wheel` — Zoom Toward Cursor
- `Delete` / `Backspace` — Delete Selected Node or Edge
