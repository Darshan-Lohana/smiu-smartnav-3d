/**
 * campusData.js
 * ---------------------------------------------------------------------------
 * The single source of truth for the SMIU campus model:
 *   • 3D coordinates of every walkable node (state)         -> NODES
 *   • Undirected adjacency with terrain types                -> EDGES
 *   • Building metadata + footprints used by the 3D builder  -> BUILDINGS
 *   • Dynamic events that re-weight edges                    -> EVENTS
 *   • CampusGraph: the weighted state-space graph G = (V, E) with the
 *     path-cost function c(s, a, s') used by every search algorithm.
 *
 * Coordinate system (metres):  +x = East, +z = South (North = -z), +y = Up.
 * The layout is a stylised, scaled model of the ~8-acre SMIU campus for an
 * AI-search lab. Adjust coordinates here and the whole app (3D builder,
 * overlay, search, directions) follows automatically.
 *
 * This module has NO three.js dependency, so it can be unit-tested anywhere.
 */

export const CAMPUS_BOUNDS = { x0: -90, x1: 90, z0: -72, z1: 72 };

export const STAIR_STEPS_PER_FLOOR = 28;
export function stairTreadCount(a, b, floorHeight) {
  const rise = Math.abs(b.y - a.y);
  return rise < 1e-6 ? 0 : Math.max(1, Math.round(STAIR_STEPS_PER_FLOOR * rise / floorHeight));
}

/* Floor heights (y of the walkable floor surface) ------------------------- */
const MB_G = 0.6, MB_1 = 6.0;          // Main Building (raised heritage plinth)
const TH_G = 0.5, TH_1 = 5.5;          // Talpur House
const IT_BASE = 0.45, IT_FLOOR_H = 4.2; // IT Tower: 6 levels (G + 5)
const AUX_G = 0.3, CAF_G = 0.2;
export const itFloorY = (k) => +(IT_BASE + IT_FLOOR_H * k).toFixed(2);

export function floorName(f) {
  if (!f) return 'Ground Floor';
  const sfx = f === 1 ? 'st' : f === 2 ? 'nd' : f === 3 ? 'rd' : 'th';
  return `${f}${sfx} Floor`;
}

/* ------------------------------------------------------------------------- */
/* Terrain / edge types and their cost modifiers (all factors >= 1 so the    */
/* straight-line heuristic stays admissible AND consistent).                 */
/* ------------------------------------------------------------------------- */
export const TERRAIN = {
  path:          { label: 'Paved walkway',          factor: 1.0,  outdoor: true },
  lawn:          { label: 'Lawn footpath',          factor: 1.15, outdoor: true },
  steps:         { label: 'Entrance steps',  factor: 1.1,  outdoor: true },
  ramp:          { label: 'Entrance ramp',          factor: 1.1,  outdoor: true },
  indoor:        { label: 'Indoor corridor',        factor: 1.0,  outdoor: false },
  stairs:        { label: 'Staircase (vertical effort)', factor: 2.5, outdoor: false },
  elevator:      { label: 'Elevator shaft',         factor: 1.0,  outdoor: false },
  elevator_door: { label: 'Elevator boarding',      factor: 1.0,  outdoor: false, boardPenalty: 8 },
};
/** Accessibility mode multiplies staircase edges by this factor ("avoid stairs"). */


/* ------------------------------------------------------------------------- */
/* Buildings                                                                  */
/* ------------------------------------------------------------------------- */
export const BUILDINGS = {
  MB: {
    id: 'MB', name: 'Main Building', subtitle: 'Victorian-Gothic heritage block · 1880s',
    footprint: { x0: -36, x1: 36, z0: -60, z1: -22 },
    courtyard: { x0: -26, x1: 26, z0: -50, z1: -32 },
    baseY: MB_G, floors: 2, floorH: 5.4, entryNode: 'MB_ENTRANCE',
    aliases: ['main building', 'heritage building', 'old building', 'clock tower', 'main block'],
    info: 'The historic heart of Sindh Madressatul Islam (founded 1885 by Hassanally Effendi). ' +
      'Arcaded red-and-buff stone verandas, terracotta roofs, a clock tower and a central courtyard ' +
      'reflect the Victorian colonial architecture of old Karachi.',
  },
  TH: {
    id: 'TH', name: 'Talpur House', subtitle: 'Colonial stone academic hub',
    footprint: { x0: 46, x1: 78, z0: -36, z1: -18 },
    baseY: TH_G, floors: 2, floorH: 5.0, entryNode: 'TALPUR_HALL',
    aliases: ['talpur house', 'talpur building', 'talpur'],
    info: 'A colonial-era stone building with deep verandas and a hipped roof beside the central lawn, ' +
      'housing laboratories and faculty offices.',
  },
  IT: {
    id: 'IT', name: 'IT Tower', subtitle: 'Modern glass & concrete · 6 levels',
    footprint: { x0: -77, x1: -55, z0: -62, z1: -42 },
    baseY: IT_BASE, floors: 6, floorH: IT_FLOOR_H, entryNode: 'IT_LOBBY',
    aliases: ['it tower', 'it building', 'it block', 'tower'],
    info: 'A multi-storey glass-and-concrete block with computing labs, lecture rooms and the incubation ' +
      'center — a deliberate contrast to the 19th-century heritage blocks. Stairs and an elevator link all floors.',
  },
  AUX: {
    id: 'AUX', name: 'Auxiliary Building', subtitle: 'Auditorium · Library',
    footprint: { x0: -84, x1: -46, z0: 26, z1: 62 },
    baseY: AUX_G, floors: 2, floorH: 5.5, entryNode: 'AUX_FOYER',
    aliases: ['auxiliary building', 'aux building', 'auxiliary block'],
    info: 'Houses the Sir Shahnawaz Bhutto Auditorium (convocations, seminars, cultural events) and the SMIU Library.',
  },
  CAF: {
    id: 'CAF', name: 'Cafeteria', subtitle: 'Student dining pavilion',
    footprint: { x0: -64, x1: -48, z0: -8, z1: 8 },
    baseY: CAF_G, floors: 1, floorH: 4.5, entryNode: 'CAFETERIA',
    aliases: ['cafeteria pavilion'],
    info: 'The campus cafeteria with an outdoor seating terrace — busiest at lunchtime.',
  },
};

/* ------------------------------------------------------------------------- */
/* Nodes (states). kind: gate | plaza | junction | threshold | entrance | room | stairs | elevator */
/* key = important destination (shown in dropdowns / labels by default).      */
/* ------------------------------------------------------------------------- */
const N = (id, name, short, x, y, z, kind, extra = {}) =>
  ({ id, name, short, x, y, z, kind, building: null, floor: 0, key: false, aliases: [], info: '', ...extra });

export const NODES = [
  // ---- Grounds ------------------------------------------------------------
  N('GATE', 'Main Gate', 'Main Gate', 0, 0, 68, 'gate', { key: true,
    aliases: ['main gate', 'gate', 'front gate', 'campus gate', 'main entrance', 'entrance gate'],
    info: 'Main entrance from Aiwan-e-Tijarat Road, a short walk from I.I. Chundrigar Road.' }),
  N('GATE_PLAZA', 'Gate Plaza & Security', 'Gate Plaza', 0, 0, 58, 'plaza', { aliases: ['security', 'gate plaza', 'reception', 'guard room'] }),
  N('AVENUE_S', 'Avenue South Junction', 'Avenue S', 0, 0, 42, 'junction', { aliases: ['avenue', 'central avenue'] }),
  N('CENTRAL_PLAZA', 'Central Plaza', 'Central Plaza', 0, 0, 14, 'plaza', { key: true,
    aliases: ['central plaza', 'plaza', 'campus center', 'campus centre', 'central lawn', 'lawn', 'monument'],
    info: 'The heart of the central lawn, with the 1885 foundation monument.' }),
  N('MB_FORECOURT', 'Main Building Forecourt', 'Forecourt', 0, 0, -12, 'plaza', { aliases: ['forecourt'] }),
  N('LAWN_W', 'West Lawn Junction', 'West Lawn', -22, 0, 14, 'junction', { aliases: ['west lawn', 'fountain'] }),
  N('LAWN_E', 'East Lawn Junction', 'East Lawn', 22, 0, 14, 'junction', { aliases: ['east lawn'] }),
  N('WEST_WALK', 'West Walkway', 'West Walk', -44, 0, 14, 'junction', { aliases: ['west walkway', 'west walk'] }),
  N('EAST_WALK', 'East Walkway', 'East Walk', 44, 0, 14, 'junction', { aliases: ['east walkway', 'east walk'] }),
  N('NW_JUNCTION', 'North-West Junction', 'NW Junction', -44, 0, -12, 'junction', { aliases: ['north west junction', 'nw junction'] }),
  N('NE_JUNCTION', 'North-East Junction', 'NE Junction', 44, 0, -12, 'junction', { aliases: ['north east junction', 'ne junction'] }),
  N('SE_JUNCTION', 'South-East Junction', 'SE Junction', 44, 0, 42, 'junction', { aliases: ['south east junction', 'se junction'] }),
  N('AUX_PLAZA', 'Auditorium Plaza', 'Aux Plaza', -38, 0, 44, 'plaza', { aliases: ['auditorium plaza', 'aux plaza'] }),
  N('IT_PLAZA', 'IT Tower Plaza', 'IT Plaza', -66, 0, -32, 'plaza', { aliases: ['it plaza'] }),
  N('MB_SIDE_W', 'Main Building West Lane', 'West Lane', -44, 0, -38, 'junction', { aliases: ['west lane'] }),
  N('MB_SIDE_E', 'Main Building East Lane', 'East Lane', 41, 0, -40, 'junction', { aliases: ['east lane'] }),
  N('TALPUR_COURTYARD', 'Talpur Courtyard', 'Talpur Ctyd', 62, 0, -8, 'plaza', { key: true, building: null,
    aliases: ['talpur courtyard', 'talpur house', 'talpur', 'talpur building'],
    info: 'Shaded stone courtyard in front of Talpur House, a favourite student meeting spot.' }),
  N('PARKING', 'Visitor Parking', 'Parking', 66, 0, 50, 'plaza', { key: true, aliases: ['parking', 'car park', 'parking lot'] }),
  N('STAFF_GATE', 'Staff Gate (East)', 'Staff Gate', 86, 0, 44, 'gate', { key: true, aliases: ['staff gate', 'east gate', 'back gate'] }),

  // ---- Main Building --------------------------------------------------------
  N('MB_ENTRANCE', 'Main Building Entrance (Clock Tower Porch)', 'MB Entrance', 0, MB_G, -20, 'entrance', { building: 'MB', key: true,
    aliases: ['main building', 'clock tower', 'heritage building', 'old building', 'main block'],
    info: 'Grand arched porch beneath the clock tower — the ceremonial entrance of the heritage block.' }),
  N('ADMIN', 'Admin Office', 'Admin', -18, MB_G, -27.2, 'room', { building: 'MB', key: true,
    aliases: ['admin', 'admin office', 'administration', 'registrar', 'admissions', 'accounts', 'fee office'],
    info: 'Administrative offices — admissions, registrar and student facilitation.' }),
  N('JINNAH_MUSEUM', 'Jinnah Museum', 'Jinnah Museum', 18, MB_G, -27.2, 'room', { building: 'MB', key: true,
    aliases: ['jinnah museum', 'museum', 'quaid museum', 'quaid e azam museum', 'jinnah gallery'],
    info: 'Heritage gallery commemorating Quaid-e-Azam Muhammad Ali Jinnah, who studied at Sindh Madressah as a boy.' }),
  N('MB_COURTYARD', 'Main Building Courtyard', 'MB Courtyard', 0, MB_G, -41, 'plaza', { building: 'MB', key: true,
    aliases: ['courtyard', 'quadrangle', 'main courtyard', 'mb courtyard'],
    info: 'Cloistered central courtyard (quadrangle) of the heritage block.' }),
  N('MB_WEST_HALL', 'West Stair Hall', 'W Stair Hall', -31, MB_G, -36, 'stairs', { building: 'MB', aliases: ['west stair hall'] }),
  N('MB_STAIRS_1', 'Main Building 1st-Floor Landing', 'MB 1F Landing', -31, MB_1, -44, 'stairs', { building: 'MB', floor: 1 }),
  N('CR_A02', 'Classroom CR-A02', 'CR-A02', -22, MB_1, -55, 'room', { building: 'MB', floor: 1, key: true,
    aliases: ['cr a02', 'cr a2', 'a02', 'a 02', 'classroom a02', 'cr-a02'],
    info: 'Heritage classroom on the first floor of the Main Building (reached by the west staircase).' }),
  N('MB_EAST_HALL', 'East Hall', 'E Hall', 31, MB_G, -40, 'junction', { building: 'MB', aliases: ['east hall'] }),

  // ---- Talpur House ---------------------------------------------------------
  N('TALPUR_HALL', 'Talpur House Entrance Hall', 'Talpur Hall', 62, TH_G, -23.3, 'entrance', { building: 'TH', aliases: ['talpur hall'] }),
  N('ENV_LAB', 'Environmental Science Lab', 'Env Sci Lab', 52, TH_G, -29, 'room', { building: 'TH', key: true,
    aliases: ['environmental science lab', 'environmental lab', 'environment lab', 'env lab', 'env sci lab', 'es lab'],
    info: 'Environmental Science laboratory — water, soil and air-quality analysis.' }),
  N('TALPUR_STAIRS_G', 'Talpur Staircase (Ground)', 'TH Stairs G', 72, TH_G, -23, 'stairs', { building: 'TH' }),
  N('TALPUR_STAIRS_1', 'Talpur Staircase (1st Floor)', 'TH Stairs 1F', 72, TH_1, -31, 'stairs', { building: 'TH', floor: 1 }),
  N('FACULTY_ROOMS', 'Faculty Rooms', 'Faculty Rooms', 58, TH_1, -30, 'room', { building: 'TH', floor: 1, key: true,
    aliases: ['faculty rooms', 'faculty room', 'faculty offices', 'faculty', 'teachers', 'professors'],
    info: 'Faculty offices on the first floor of Talpur House — check office hours before visiting.' }),

  // ---- IT Tower -------------------------------------------------------------
  N('IT_LOBBY', 'IT Tower Lobby', 'IT Lobby', -66, IT_BASE, -46, 'entrance', { building: 'IT', key: true,
    aliases: ['it tower', 'it building', 'it block', 'it lobby', 'tower'],
    info: 'Double-height lobby of the IT Tower with the stair core and elevator.' }),
  N('INCUBATION', 'Incubation Center', 'Incubation', -59, itFloorY(1), -47, 'room', { building: 'IT', floor: 1, key: true,
    aliases: ['incubation center', 'incubation centre', 'incubation', 'startup center', 'startup centre'],
    info: 'Innovation & incubation space where student start-ups are mentored.' }),
  N('IT_201', 'IT-201 (AI & CS Lab)', 'IT-201', -72, itFloorY(2), -47, 'room', { building: 'IT', floor: 2, key: true,
    aliases: ['it 201', 'it201', 'ai lab', 'cs lab', 'ai cs lab', 'ai and cs lab', 'ai lab in it 201', 'computer lab', 'my ai lab', '201'],
    info: 'AI & Computer Science Lab — GPU workstations for AI, machine-learning and programming labs.' }),
  N('IT_301', 'IT-301 (Lecture Hall)', 'IT-301', -60, itFloorY(3), -47, 'room', { building: 'IT', floor: 3, key: true,
    aliases: ['it 301', 'it301', 'lecture hall', '301'], info: 'Tiered lecture hall on the 3rd floor.' }),
  N('IT_401', 'IT-401 (Data Science Lab)', 'IT-401', -72, itFloorY(4), -47, 'room', { building: 'IT', floor: 4, key: true,
    aliases: ['it 401', 'it401', 'data science lab', '401'], info: 'Data-science & analytics lab on the 4th floor.' }),
  N('IT_501', 'IT-501 (Seminar Room)', 'IT-501', -66, itFloorY(5), -47, 'room', { building: 'IT', floor: 5, key: true,
    aliases: ['it 501', 'it501', 'seminar room', '501'], info: 'Top-floor seminar room with a view over the heritage campus.' }),

  // ---- Auxiliary Building & Cafeteria ----------------------------------------
  N('AUX_FOYER', 'Auxiliary Building Foyer', 'Aux Foyer', -51, AUX_G, 44, 'entrance', { building: 'AUX',
    aliases: ['auxiliary building', 'aux building', 'aux foyer', 'foyer'] }),
  N('LIBRARY', 'SMIU Library', 'Library', -54, AUX_G, 33, 'room', { building: 'AUX', key: true,
    aliases: ['smiu library', 'library', 'lib', 'reading hall', 'books'],
    info: 'Central library — reading halls, reference collection and digital resources.' }),
  N('AUDITORIUM', 'Sir Shahnawaz Bhutto Auditorium', 'Auditorium', -70, AUX_G, 50, 'room', { building: 'AUX', key: true,
    aliases: ['sir shahnawaz bhutto auditorium', 'shahnawaz bhutto auditorium', 'bhutto auditorium', 'shahnawaz', 'auditorium', 'convocation hall'],
    info: 'Sir Shahnawaz Bhutto Auditorium — venue for convocations, seminars and cultural events.' }),
  N('CAFETERIA', 'Cafeteria', 'Cafeteria', -56, CAF_G, 0, 'room', { building: 'CAF', key: true,
    aliases: ['cafeteria', 'cafe', 'canteen', 'food court', 'food', 'lunch', 'dhaba'],
    info: 'Campus cafeteria with an outdoor terrace — expect queues at lunchtime.' }),
];

// IT Tower vertical core: one stair landing + one elevator stop per level.
for (let k = 0; k <= 5; k++) {
  const fl = k === 0 ? 'Ground' : floorName(k).replace(' Floor', '');
  NODES.push(N(`IT_S${k}`, `IT Stairwell – ${floorName(k)}`, `Stairs ${fl}`, -72, itFloorY(k), -56, 'stairs', { building: 'IT', floor: k }));
  NODES.push(N(`IT_E${k}`, `IT Elevator – ${floorName(k)}`, `Lift ${fl}`, -61, itFloorY(k), -56.5, 'elevator', { building: 'IT', floor: k }));
}

/* ------------------------------------------------------------------------- */
/* Edges: [a, b, type, via?, options?]  (undirected; `via` = intermediate 3D points    */
/* used only for drawing / walking, ordered from a -> b)                     */
/* ------------------------------------------------------------------------- */
const RAW_EDGES = [
  // Central avenue & cross paths
  ['GATE', 'GATE_PLAZA', 'path'],
  ['GATE_PLAZA', 'AVENUE_S', 'path'],
  ['AVENUE_S', 'CENTRAL_PLAZA', 'path'],
  ['CENTRAL_PLAZA', 'MB_FORECOURT', 'path'],
  ['WEST_WALK', 'LAWN_W', 'path'],
  ['LAWN_W', 'CENTRAL_PLAZA', 'path'],
  ['CENTRAL_PLAZA', 'LAWN_E', 'path'],
  ['LAWN_E', 'EAST_WALK', 'path'],
  ['AUX_PLAZA', 'AVENUE_S', 'path'],
  ['AVENUE_S', 'SE_JUNCTION', 'path'],
  ['NW_JUNCTION', 'MB_FORECOURT', 'path'],
  ['MB_FORECOURT', 'NE_JUNCTION', 'path'],
  ['NW_JUNCTION', 'WEST_WALK', 'path'],
  ['WEST_WALK', 'AUX_PLAZA', 'path'],
  ['NE_JUNCTION', 'EAST_WALK', 'path'],
  ['EAST_WALK', 'SE_JUNCTION', 'path'],
  ['AVENUE_S', 'LAWN_W', 'lawn'],
  ['AVENUE_S', 'LAWN_E', 'lawn'],
  ['NW_JUNCTION', 'IT_PLAZA', 'path'],
  ['IT_PLAZA', 'MB_SIDE_W', 'path'],
  ['MB_SIDE_W', 'NW_JUNCTION', 'path'],
  ['NE_JUNCTION', 'MB_SIDE_E', 'path'],
  ['NE_JUNCTION', 'TALPUR_COURTYARD', 'path'],
  ['EAST_WALK', 'TALPUR_COURTYARD', 'path'],
  ['SE_JUNCTION', 'PARKING', 'path'],
  ['PARKING', 'STAFF_GATE', 'path'],
  // Main Building interior
  ['MB_WEST_HALL', 'MB_STAIRS_1', 'stairs'],
  // Talpur House interior
  ['TALPUR_HALL', 'ENV_LAB', 'indoor'],
  ['TALPUR_HALL', 'TALPUR_STAIRS_G', 'indoor'],
  ['TALPUR_STAIRS_G', 'TALPUR_STAIRS_1', 'stairs'],
  ['TALPUR_STAIRS_1', 'FACULTY_ROOMS', 'indoor'],
  // Auxiliary Building interior
  // IT Tower lobby -> core
  ['IT_LOBBY', 'IT_S0', 'indoor', [[-72, IT_BASE, -52]]],
];

// Doorway samples sit 1.8 m on either side of the centre of the opening.
const DOOR_APPROACH = 1.8;
const nodeById = new Map(NODES.map((node) => [node.id, node]));
function doorway(id, from, to, type, center, inward, before = [], after = [], entryY = nodeById.get(from).y) {
  const a = nodeById.get(from), b = nodeById.get(to);
  const [x, z] = center, [dx, dz] = inward;
  const prefix = id.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const beforeId = `${prefix}_BEFORE`, afterId = `${prefix}_AFTER`;
  NODES.push(
    N(beforeId, `${id} Approach`, `${id} Approach`, x - DOOR_APPROACH * dx, entryY, z - DOOR_APPROACH * dz,
      'threshold', { building: a.building, floor: a.floor }),
    N(afterId, `${id} Threshold`, `${id} Threshold`, x + DOOR_APPROACH * dx, b.y, z + DOOR_APPROACH * dz,
      'threshold', { building: b.building, floor: b.floor }),
  );
  // Approach terrain and opening remain distinct from the connecting hall.
  RAW_EDGES.push(
    [from, beforeId, !a.building && !entryY ? 'path' : type, before, { doorApproach: true }],
    [beforeId, afterId, type, [], { doorway: true }],
    [afterId, to, 'indoor', after],
  );
}

doorway('Main Porch', 'MB_FORECOURT', 'MB_ENTRANCE', 'steps', [0, -17.7], [0, -1]);
doorway('Main Passage', 'MB_ENTRANCE', 'MB_COURTYARD', 'indoor', [0, -24], [0, -1]);
doorway('West Stair Door', 'MB_SIDE_W', 'MB_WEST_HALL', 'steps', [-36, -36], [1, 0], [[-39, 0, -36]]);
doorway('East Hall Door', 'MB_SIDE_E', 'MB_EAST_HALL', 'steps', [36, -40], [-1, 0]);
doorway('West Courtyard Arch', 'MB_COURTYARD', 'MB_WEST_HALL', 'indoor', [-26, -37], [-1, 0], [[-20, MB_G, -37]]);
doorway('East Courtyard Arch', 'MB_COURTYARD', 'MB_EAST_HALL', 'indoor', [26, -38], [1, 0], [[20, MB_G, -38]]);

doorway('Admin Front Door', 'MB_ENTRANCE', 'ADMIN', 'indoor', [-18, -25], [0, -1], [[-4.9, MB_G, -20], [-18, MB_G, -20.78]]);
doorway('Museum Front Door', 'MB_ENTRANCE', 'JINNAH_MUSEUM', 'indoor', [18, -25], [0, -1], [[4.9, MB_G, -20], [18, MB_G, -20.78]]);
doorway('Admin Rear Door', 'ADMIN', 'MB_WEST_HALL', 'indoor', [-30, -32], [0, -1], [[-19.4, MB_G, -29.3]]);
doorway('Museum Rear Door', 'JINNAH_MUSEUM', 'MB_EAST_HALL', 'indoor', [30, -32], [0, -1], [[19.4, MB_G, -29.3]]);
doorway('CR-A02 Door', 'MB_STAIRS_1', 'CR_A02', 'indoor', [-22, -50], [0, -1], [[-22, MB_1, -44]]);

doorway('Talpur Veranda Door', 'TALPUR_COURTYARD', 'TALPUR_HALL', 'steps', [62, -21], [0, -1],
  [[62, 0, -16.3], [62, TH_G, -18.5]], [], TH_G);
doorway('Environment Lab Side Door', 'MB_SIDE_E', 'ENV_LAB', 'steps', [46, -29], [1, 0], [[43.2, 0, -29]]);
doorway('Foyer Entrance', 'AUX_PLAZA', 'AUX_FOYER', 'steps', [-46.2, 44], [-1, 0]);
doorway('Library North Door', 'WEST_WALK', 'LIBRARY', 'steps', [-51.1, 26], [0, 1]);
doorway('Library Foyer Door', 'AUX_FOYER', 'LIBRARY', 'indoor', [-52.1, 40.12], [0, -1]);
doorway('Auditorium Door', 'AUX_FOYER', 'AUDITORIUM', 'indoor', [-58.12, 46.2], [-1, 0], [], [[-70, AUX_G, 46.2]]);
doorway('Cafeteria North Door', 'NW_JUNCTION', 'CAFETERIA', 'steps', [-49.7, -7.8], [0, 1]);
doorway('Cafeteria East Door', 'WEST_WALK', 'CAFETERIA', 'steps', [-48.2, 4.5], [-1, 0]);
doorway('IT Tower Entrance', 'IT_PLAZA', 'IT_LOBBY', 'ramp', [-66, -42], [0, -1],
  [[-59.8, 0, -35.2], [-59.8, IT_BASE, -40.2]], [], IT_BASE);

function connectElevator(from, floor) {
  const y = itFloorY(floor);
  const approach = `IT_LIFT_APPROACH_${floor}`;
  NODES.push(N(approach, `Lift Approach · ${floorName(floor)}`, 'Lift Approach',
    -61, y, -52.9, 'threshold', { building: 'IT', floor }));
  RAW_EDGES.push(
    [from, approach, 'indoor'],
    [approach, `IT_E${floor}`, 'elevator_door', [], { doorway: true }],
  );
}
connectElevator('IT_LOBBY', 0);

// IT Tower core: switch-back stair flights + elevator shaft + room connections.
const IT_ROOMS = { 1: 'INCUBATION', 2: 'IT_201', 3: 'IT_301', 4: 'IT_401', 5: 'IT_501' };
for (let k = 0; k < 5; k++) {
  const y = itFloorY(k), x = -72, z = -56, half = IT_FLOOR_H / 2;
  // two half-flights side by side, turning at a half-landing to the north
  const via = [[x - 0.8, y, z - 0.5], [x - 0.8, y + half, z - 3.6], [x - 0.8, y + half, z - 4.2], [x + 0.8, y + half, z - 4.2], [x + 0.8, y + half, z - 3.6], [x + 0.8, y + IT_FLOOR_H, z - 0.5]];
  RAW_EDGES.push([`IT_S${k}`, `IT_S${k + 1}`, 'stairs', via]);
  RAW_EDGES.push([`IT_E${k}`, `IT_E${k + 1}`, 'elevator']);
}
for (const [k, room] of Object.entries(IT_ROOMS)) {
  RAW_EDGES.push([room, `IT_S${k}`, 'indoor']);
  connectElevator(room, Number(k));
}

/* ------------------------------------------------------------------------- */
/* Dynamic events (edge re-weighting). Zone factors apply to edges whose      */
/* midpoint lies inside the zone; terrain factors to all edges of that type. */
/* ------------------------------------------------------------------------- */
export const EVENTS = {
  convocation: {
    id: 'convocation', name: 'Convocation Crowd at Auditorium', icon: '🎓',
    desc: 'Graduates & families pack the Auditorium Plaza (×4 cost) and the south path (×2.2).',
    zones: [{ x: -46, z: 44, r: 17, factor: 4.0 }, { x: -16, z: 42, r: 12, factor: 2.2 }],
    crowd: { count: 150, kind: 'graduates' },
  },
  lunchRush: {
    id: 'lunchRush', name: 'Lunch Rush at Cafeteria', icon: '🍛',
    desc: 'Queues spill out of the cafeteria onto the west walkways (×3.2 cost).',
    zones: [{ x: -50, z: 2, r: 15, factor: 3.2 }],
    crowd: { count: 70, kind: 'students' },
  },
  rain: {
    id: 'rain', name: 'Rainy Weather', icon: '🌧️',
    desc: 'Outdoor walkways ×1.5, entrance steps ×1.3, lawns become muddy ×2.6. Indoor routes unaffected.',
    terrain: { path: 1.5, steps: 1.3, ramp: 1.3, lawn: 2.6 },
  },
  elevatorOutage: {
    id: 'elevatorOutage', name: 'Elevator Out of Service', icon: '⚠️',
    desc: 'IT Tower lift closed for maintenance — only the stairs connect floors.',
    disable: ['elevator', 'elevator_door'],
  },
};

/* ------------------------------------------------------------------------- */
/* CampusGraph — weighted state-space graph G = (V, E)                         */
/* ------------------------------------------------------------------------- */
export class CampusGraph {
  constructor(nodes = NODES, rawEdges = RAW_EDGES) {
    this.nodes = new Map(nodes.map((n) => [n.id, n]));
    this.edges = [];
    this.adj = new Map(nodes.map((n) => [n.id, []]));
    rawEdges.forEach(([a, b, type, via = [], options = {}], i) => {
      if (!this.nodes.has(a) || !this.nodes.has(b)) throw new Error(`Edge ${a}-${b}: unknown node`);
      if (!TERRAIN[type]) throw new Error(`Edge ${a}-${b}: unknown type ${type}`);
      const edge = { id: i, a, b, type, via, doorway: Boolean(options.doorway), doorApproach: Boolean(options.doorApproach) };
      const points = this.edgePolyline(edge);
      edge.length = points.slice(1).reduce((length, point, index) => {
        const from = points[index];
        return length + Math.hypot(point.x - from.x, point.y - from.y, point.z - from.z);
      }, 0);
      this.edges.push(edge);
      this.adj.get(a).push({ to: b, edge });
      this.adj.get(b).push({ to: a, edge });
    });
    this.activeEvents = new Set();
    this.avoidStairs = false;
    this.version = 0;
  }

  node(id) { return this.nodes.get(id); }
  get nodeList() { return [...this.nodes.values()]; }

  /** Straight-line 3D Euclidean distance between two nodes (also h(n)). */
  dist(a, b) {
    const p = this.nodes.get(a), q = this.nodes.get(b);
    return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  }

  /** Update dynamic conditions (events / accessibility). Bumps `version`. */
  setConditions({ activeEvents, avoidStairs } = {}) {
    if (activeEvents) this.activeEvents = new Set(activeEvents);
    if (typeof avoidStairs === 'boolean') this.avoidStairs = avoidStairs;
    this.version++;
  }

  edgeMidpoint(edge) {
    const p = this.nodes.get(edge.a), q = this.nodes.get(edge.b);
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 };
  }

  isDisabled(edge) {
    if (this.avoidStairs && ['stairs', 'steps'].includes(edge.type)) return true;
    for (const id of this.activeEvents) {
      const ev = EVENTS[id];
      if (ev?.disable?.includes(edge.type)) return true;
    }
    return false;
  }

  /** Combined multiplier from active events (>= 1). Returns {factor, notes}. */
  eventFactor(edge) {
    let factor = 1;
    const notes = [];
    const m = this.edgeMidpoint(edge);
    for (const id of this.activeEvents) {
      const ev = EVENTS[id];
      if (!ev) continue;
      if (ev.terrain && ev.terrain[edge.type]) {
        factor *= ev.terrain[edge.type];
        notes.push(`${ev.icon} ×${ev.terrain[edge.type]}`);
      }
      if (ev.zones) {
        let zf = 1;
        for (const zn of ev.zones) {
          if (Math.hypot(m.x - zn.x, m.z - zn.z) <= zn.r) zf = Math.max(zf, zn.factor);
        }
        if (zf > 1) { factor *= zf; notes.push(`${ev.icon} ×${zf}`); }
      }
    }
    return { factor, notes };
  }

  /**
   * Path-cost function c(s, a, s'):
   *   Walkable polyline length × terrainFactor × eventFactors (+ elevator boarding wait)
   *   Staircase edges are closed in step-free mode.
   * Every factor is >= 1, so c(s,a,s') >= d3(s,s') and h(n) remains consistent.
   */
  costBreakdown(edge, from, to) {
    const t = TERRAIN[edge.type];
    if (this.isDisabled(edge)) {
      return { total: Infinity, base: edge.length, terrain: t.factor, event: 1, penalty: 0, notes: ['⛔ closed'] };
    }
    const ev = this.eventFactor(edge);
    let total = edge.length * t.factor * ev.factor;
    const notes = [...ev.notes];
    let penalty = 0;
    if (edge.type === 'elevator_door' && this.nodes.get(to).kind === 'elevator') {
      penalty = t.boardPenalty;
      total += penalty;
      notes.push(`⏱ +${penalty} wait`);
    }
    return { total, base: edge.length, terrain: t.factor, event: ev.factor, penalty, notes };
  }

  edgeCost(edge, from, to) { return this.costBreakdown(edge, from, to).total; }

  /** Human-readable action name for moving along `edge` from -> to. */
  actionName(edge, from, to) {
    const t = this.nodes.get(to);
    if (edge.type === 'stairs') {
      const up = t.y > this.nodes.get(from).y;
      return `TakeStairs${up ? '↑' : '↓'}(${floorName(t.floor)})`;
    }
    if (edge.type === 'elevator') return `TakeElevator(${floorName(t.floor)})`;
    if (edge.type === 'elevator_door' && t.kind === 'elevator') return `BoardElevator(${floorName(t.floor)})`;
    return `MoveTo(${t.short})`;
  }

  /** Successors of a state: [{ to, edge, cost, name }] (closed edges omitted). */
  neighbors(id) {
    const out = [];
    for (const { to, edge } of this.adj.get(id) || []) {
      const cost = this.edgeCost(edge, id, to);
      if (!Number.isFinite(cost)) continue;
      out.push({ to, edge, cost, name: this.actionName(edge, id, to) });
    }
    return out;
  }

  findEdge(a, b) {
    return (this.adj.get(a) || []).find((x) => x.to === b)?.edge || null;
  }

  /** Polyline (array of {x,y,z}) for traversing `edge` starting at node `from`. */
  edgePolyline(edge, from = edge.a) {
    const A = this.nodes.get(edge.a), B = this.nodes.get(edge.b);
    const pts = [{ x: A.x, y: A.y, z: A.z }, ...edge.via.map(([x, y, z]) => ({ x, y, z })), { x: B.x, y: B.y, z: B.z }];
    return from === edge.a ? pts : pts.reverse();
  }

  /** Nearest node to a world position (optionally filtered). */
  nearestNode(x, y, z, filter = () => true) {
    let best = null, bd = Infinity;
    for (const n of this.nodes.values()) {
      if (!filter(n)) continue;
      const d = Math.hypot(n.x - x, (n.y - y) * 2, n.z - z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  /** True when every enabled edge satisfies c(s,a,s') >= d3(s,s') (=> h consistent). */
  heuristicIsConsistent() {
    return this.edges.every((e) => {
      const c1 = this.edgeCost(e, e.a, e.b), c2 = this.edgeCost(e, e.b, e.a);
      const lowerBound = this.dist(e.a, e.b);
      return (!Number.isFinite(c1) || c1 + 1e-9 >= lowerBound) && (!Number.isFinite(c2) || c2 + 1e-9 >= lowerBound);
    });
  }
}

/** Nodes offered in the Start / Goal dropdowns, grouped by area. */
export function selectableNodes(graph) {
  const groups = new Map();
  for (const n of graph.nodeList) {
    if (!n.key) continue;
    const g = n.building ? BUILDINGS[n.building].name : 'Campus Grounds';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(n);
  }
  return groups;
}
