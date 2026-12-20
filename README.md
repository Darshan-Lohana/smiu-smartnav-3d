# AI-Powered Smart Uni Assistant — SMIU 3D Campus Navigator

An interactive Vue 3 and Three.js web app that models the Sindh Madressatul Islam University (SMIU) campus in 3D, formulates campus navigation as a classical **state-space search problem**, and animates **BFS, DFS, UCS, Greedy Best-First and A\*** step by step. When a search finishes, a 3D student avatar walks the path in third-person view, including the stairs and the elevator in the IT Tower.

> The campus is a **stylised, scaled model** built for an AI lab. Building positions, rooms and coordinates are approximations, not an official SMIU map. Every coordinate lives in `js/campusData.js`, so you can adjust it to a real site plan.

## Room tour

Use the arrows at the top of a tour to move between stops. Drag to frame a view and press the camera button to save a JPEG postcard on your device. Press T to try different lighting before taking a picture.

Use **Interior tour** in the left panel to visit one of 27 views. Each stop changes the starting position and opens the first-person camera. Drag to look around and use WASD to move. Press C or Esc to bring back Mission Control, 1 to follow the student and 2 for an overhead view.

The rooms use original procedural 3D geometry inspired by the reference boards. Wall openings and their collision bounds share coordinates. The nearby objects are checked in an 8 m grid. The third-person camera pulls in when blocked. Fine details are grouped in instances and culled by distance and floor.

Open `/tests/walkthrough.test.html` on the Vite server for 3D route, door, stair and room checks. WebGL 2 is needed to load this test page.

## Graphics

The navigator starts in **Lite** mode for older laptops. It limits the 3D view to 30 fps and a maximum of 691,200 rendered pixels while keeping menus and labels at screen resolution. Click **⚡ Lite** in the top bar to switch to **High** for dynamic shadows, reflections and bloom. Click **✨ High** to switch back.

The first view follows the student from the Main Gate. The **Route** tab shows your position in blue and the destination in pink. Run a search to see the green path on both maps. Press **G** for the full search graph, **1** for third person, **2** for drone, **3** for first person and **C** for a clear view.

## Run it

Extract the entire ZIP to a fresh folder. Open the top-level `index.html` using Chrome or Edge, or double-click `START.bat` on Windows. No server or internet connection is needed. The same offline build is in `dist/index.html` in the project. If WebGL 2 is unavailable the navigator uses a 2D map. Use the Map button or append `?map=1` to the served URL to start in 2D.

### Edit in VS Code

Open the repository root containing `package.json`. For live source edits, install Node.js 22.12+ or 24 LTS, then use the terminal.

```sh
npm ci
npm run dev
```

Use the address printed by the terminal and keep it open. In Windows PowerShell use `npm.cmd` if scripts are blocked. Open `/tests/algorithms.test.html` on the Vite server to run the algorithm tests.

Without an install, `npm run dev` and `npm start` use the packaged build. Run `npm run build` after installing dependencies to regenerate the editable project's `dist/index.html`. Live Server in that project opens the latest local build.

## Walkthrough controls

Press **1** for third-person follow and the close indoor camera, **2** for
orbit, or **V** for first person. Use **WASD** in the walkable corridors or
select **Walk Path** to follow a planned route, including elevator rides.
Press **L** or use **Labels ON/OFF** to toggle street signs and floating labels.
Press **C** for a clean campus view with the interface and graph hidden, and **Esc** to bring it back.

The site model retains the original campus bounds and upper-floor IT Tower
destinations. The stair geometry and avatar use the same graph flight coordinates.

## Class demonstration

Open **Class demo scenarios** under Mission Control. First run **Main Gate → AI Lab**
to see the search and route. Next run **AI Lab via elevator**, where the Directions
tab shows the route through the modeled entrance ramp and elevator. Finally run
**Step-free with elevator outage** to see A* report an unreachable upper floor.
Turn off the outage in Event Simulator to watch the route recalculate.
Use **Benchmark → Run all 5 on current route** to compare path cost, expanded
nodes, and optimality on the same scenario.

For an indoor-outdoor test, run **IT-201 → Jinnah Museum**. Use **1** to
follow the avatar downstairs, through the lobby, across campus and into
the museum. To walk back, select **IT-201** as the goal and run the search
again from the current location.

## Features

| Area | What you get |
|---|---|
| **3D campus** | 1880s Victorian-Gothic Main Building (red-brick and buff-sandstone arcades, clock tower with moving hands, corner pavilions, terracotta hip roofs, courtyard), colonial Talpur House (two-storey colonnaded veranda, green shutters), 6-level glass IT Tower (concrete fins, visible stair core, working panoramic elevator), Auxiliary Building (vaulted Sir Shahnawaz Bhutto Auditorium and SMIU Library), Cafeteria pavilion, lawns, fountain, palm and neem trees, walkways generated from the graph, perimeter wall with main and staff gates, signage, road traffic and a city backdrop. All geometry and textures are procedural. |
| **Lighting** | Day / Golden Hour / Night with smooth transitions, PCF soft shadows, sky-based IBL, glowing streetlamps (real point lights plus light pools), lit IT-Tower windows, clock-tower floodlights, bloom. |
| **AI formulation HUD** | Live S₀, S_G, G = (V, E), A(s) with costs, T(s,a) → s′ with g updates and coordinates, a c(s,a,s′) breakdown, h(n) with an admissibility/consistency check, the frontier in pop order, and the closed set. |
| **Algorithms** | Generator (`function*`) implementations that yield after every expansion. Play, pause, single-step, or set the speed (1–40 steps/s or instant). |
| **3D visualisation** | Cyan S₀ · magenta/gold S_G · amber frontier · crimson explored · white current · neon-emerald final path with travelling light pulses. CSS2D labels show live g/h/f. Glows stay visible through walls. |
| **Search tree** | Canvas panel growing in sync with the search: expansion order, replaced (superseded) nodes dashed, pan/zoom, and hover tooltips. |
| **Avatar & cameras** | Procedurally animated student (idle, walk, run, stair climbing) with slerped heading, look-ahead steering and elevator rides. WASD/arrow keys with collision. Third-person spring-arm, drone (OrbitControls) and first-person cameras with eased transitions. Occluding buildings fade out, and there is an X-ray mode. |
| **Smart assistant** | Natural-language and voice commands (Web Speech API), turn-by-turn directions, building info, optional spoken replies. |
| **Benchmark** | Nodes expanded, generated, max frontier, path cost, hops, averaged execution time and optimality versus the UCS optimum. Includes a per-run chart and CSV export. |
| **Event simulator** | Convocation crowd (animated graduates), lunch rush, rain (particles, wet ground, muddy lawns) and elevator outage. Edge weights change and the active route is re-planned live. |

## The state-space model

* **States S**: gates, plazas, corridor junctions, doorway thresholds, rooms, stair landings and elevator stops. Each doorway uses the same path in both directions.
* **Initial state S₀ / goal S_G**: chosen in the UI, by clicking in 3D, or by the assistant (default S₀ is the avatar's nearest node).
* **Actions A(s)**: `MoveTo(n)`, `TakeStairs↑/↓(floor)`, `BoardElevator(floor)`, `TakeElevator(floor)`.
* **Transition T(s,a) → s′**: deterministic move to the neighbour, updating g(n) and the (x, y, z) position.
* **Path cost**: `c(s,a,s′) = segment length × terrain × events (+ 8 m-equivalent elevator boarding wait)`, where terrain is paved 1.0, lawn 1.15, steps 1.1, stairs 2.5 and elevator 1.0. Step-free mode closes stair and entrance-step edges. The modeled IT Tower entrance ramp stays available.
* **Heuristic**: `h(n) = √((x−x_G)² + (y−y_G)² + (z−z_G)²)`. The waypoint segment is at least as long as the straight-line distance and every multiplier is ≥ 1, so `c(s,a,s′) ≥ d₃(s,s′)`, which makes h **admissible and consistent**. The HUD checks this live.

| Algorithm | Frontier | Order | Goal test | Optimal? |
|---|---|---|---|---|
| BFS | FIFO queue | depth | on generation | only for equal step costs (fewest hops) |
| DFS | LIFO stack | deepest first | on expansion | no |
| UCS | min-priority queue | g(n) | on expansion | yes |
| Greedy | min-priority queue | h(n) | on expansion | no |
| A\* | min-priority queue | g(n)+h(n) | on expansion | yes |

UCS, Greedy and A\* share one best-first graph-search core with frontier replacement (lazy deletion). Replaced nodes show dashed in the tree.

## Assistant examples

* "Take me to my AI Lab in IT-201"
* "Where is Sir Shahnawaz Bhutto Auditorium?"
* "Find fastest route from Talpur House to IT-201 avoiding stairs"
* "Compare A\* vs BFS to Library" · "Run all algorithms to the Cafeteria"
* "Use DFS to go to Jinnah Museum" · "Night mode" · "Start rain" · "Convocation crowd on" · "Elevator out of service" · "Where am I?"

## Controls

`1` `2` `3` switch cameras · `W A S D` / arrows walk · `Shift` run · `Space` pause/resume · `N` step · `R` reset · `G` graph · `L` labels · `X` X-ray · `T` time of day · `Enter` chat · `H` help. Click any glowing node or building to set S₀ or S_G, or to navigate there.

## Project structure

```
index.html              layout, glass HUD, assistant bar, drawers
style.css               dark glassmorphism theme
js/campusData.js        nodes (x,y,z), edges, buildings, events, CampusGraph + cost function
js/searchAlgorithms.js  BFS / DFS / UCS / Greedy / A* generators, priority queue, benchmark
js/campusBuilder.js     Main Building, Talpur House, IT Tower, Auditorium/Library, Cafeteria
js/campusGrounds.js     lawns, walkways, foliage, lamps, walls, signage, traffic, city, crowds
js/builderKit.js        geometry helpers (merged batches, hip roofs, Gothic arches, stairs)
js/textures.js          procedural canvas textures (sandstone, brick, terracotta, glass…)
js/environment.js       sky, sun/moon, time of day, fog, IBL, rain
js/graphOverlay.js      3D beacons, edge tubes, labels, path pulses, ghost paths
js/searchTreeView.js    live 2D search-tree canvas
js/characterController.js  avatar, path following, manual control, camera rig
js/assistant.js         NL intent parser, directions, speech
js/ui.js                HUD rendering, benchmark table, chat, menus
js/main.js              bootstrap, scene loop, search playback, picking, events
tests/algorithms.test.html  all-pairs test suite (A*/UCS optimal for all pairs, BFS min hops…)
tests/preview.html      scene-only render preview
```

Open `/tests/algorithms.test.html` on the Vite URL to run the algorithm test-suite in the browser.
