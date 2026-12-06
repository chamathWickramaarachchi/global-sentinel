// Central configuration: colours, layer registry and basemaps.

export const DATA_BASE = './data/';
export const META_POLL_MS = 60_000;          // how often the browser checks for a new data snapshot
export const MOTION_TICK_MS = 3_000;         // dead-reckoning refresh for aircraft / ships
export const SAT_TICK_MS = 2_000;            // satellite propagation refresh
export const MAX_EXTRAPOLATE_MIN = 20;       // stop extrapolating positions after this

export const SEV_COLOR = { critical: '#ff1f4b', high: '#ff8a00', moderate: '#ffd23f', low: '#4fc3f7' };

export const COLORS = {
  aircraft: '#4fc3f7',
  military: '#ff9100',
  emergency: '#ff1744',
  ships: '#1de9b6',
  sats: '#b388ff',
  hazards: '#ff8a00',
  conflict: '#ff3b5c',
  theaters: '#ff1f4b',
  cyber: '#e040fb',
  outages: '#ffea00',
  c2: '#ea80fc',
  cams: '#00e5ff',
  markets: '#00e676',
  bases: '#ff6e40',
  chokepoints: '#ffd740',
  nuclear: '#c6ff00',
  airports: '#90caf9',
  ports: '#4db6ac',
  capitals: '#e0e0e0',
};

export const SHIP_TYPES = [
  // [label, color, test(typeCode)]
  ['Cargo', '#00e676', (t) => t >= 70 && t <= 79],
  ['Tanker', '#ff5252', (t) => t >= 80 && t <= 89],
  ['Passenger', '#40c4ff', (t) => t >= 60 && t <= 69],
  ['Fishing', '#ffd740', (t) => t === 30],
  ['Military / law enforcement', '#e040fb', (t) => t === 35 || t === 55],
  ['Tug / service / SAR', '#ffab40', (t) => [31, 32, 33, 34, 50, 51, 52, 53, 54, 58, 59].includes(t)],
  ['High-speed craft', '#18ffff', (t) => t >= 40 && t <= 49],
  ['Pleasure / sailing', '#b2dfdb', (t) => t === 36 || t === 37],
  ['Other / unknown', '#78909c', () => true],
];
export const shipTypeIndex = (t) => SHIP_TYPES.findIndex(([, , f]) => f(t || 0));

export const SAT_GROUPS = {
  stations: { label: 'Space stations', color: '#ffffff' },
  military: { label: 'Military', color: '#ff4081' },
  'gps-ops': { label: 'GPS (US)', color: '#7c4dff' },
  'glo-ops': { label: 'GLONASS (RU)', color: '#9575cd' },
  galileo: { label: 'Galileo (EU)', color: '#536dfe' },
  beidou: { label: 'BeiDou (CN)', color: '#b388ff' },
  weather: { label: 'Weather', color: '#18ffff' },
  resource: { label: 'Earth observation', color: '#69f0ae' },
  science: { label: 'Science', color: '#ffd54f' },
  geo: { label: 'Geostationary', color: '#80d8ff' },
  visual: { label: 'Bright / visible', color: '#e1bee7' },
  starlink: { label: 'Starlink', color: '#90a4ae' },
};

export const BLOC_COLOR = { us: '#448aff', ru: '#ff5252', cn: '#ff9100', other: '#ffd740' };
export const BLOC_LABEL = { us: 'US / NATO / allies', ru: 'Russia / CSTO', cn: 'China', other: 'Other' };

export const THEATER_COLOR = { critical: '#ff1f4b', high: '#ff6d00', elevated: '#ffc400', watch: '#40c4ff' };

export const CAMEO_ROOT = {
  '14': { label: 'Protest / unrest', color: '#ffd740' },
  '15': { label: 'Military posturing', color: '#ffab40' },
  '17': { label: 'Coercion', color: '#ff9100' },
  '18': { label: 'Assault / attack', color: '#ff5252' },
  '19': { label: 'Armed clash', color: '#ff1744' },
  '20': { label: 'Mass violence', color: '#d50000' },
};

export const HAZARD_STYLE = {
  quake: { label: 'Earthquake', color: '#ffab00', code: 'EQ', tag: 'QUAKE' },
  cyclone: { label: 'Tropical cyclone', color: '#00b0ff', code: 'TC', tag: 'CYCLONE' },
  storm: { label: 'Severe storm', color: '#40c4ff', code: 'ST', tag: 'STORM' },
  flood: { label: 'Flood', color: '#2979ff', code: 'FL', tag: 'FLOOD' },
  volcano: { label: 'Volcano', color: '#ff3d00', code: 'VO', tag: 'VOLCANO' },
  wildfire: { label: 'Wildfire', color: '#ff6d00', code: 'WF', tag: 'WILDFIRE' },
  drought: { label: 'Drought', color: '#c6a700', code: 'DR', tag: 'DROUGHT' },
  tsunami: { label: 'Tsunami', color: '#00e5ff', code: 'TS', tag: 'TSUNAMI' },
  weather: { label: 'Severe weather warning', color: '#ea80fc', code: 'WX', tag: 'WEATHER' },
  landslide: { label: 'Landslide', color: '#a1887f', code: 'LS', tag: 'LANDSLIDE' },
  heat: { label: 'Extreme temperature', color: '#ff7043', code: 'HT', tag: 'HEAT' },
  dust: { label: 'Dust / haze', color: '#bcaaa4', code: 'DH', tag: 'DUST' },
  snow: { label: 'Snow', color: '#e1f5fe', code: 'SN', tag: 'SNOW' },
  manmade: { label: 'Man-made', color: '#bdbdbd', code: 'MM', tag: 'INCIDENT' },
  hazard: { label: 'Hazard', color: '#ffd23f', code: 'HZ', tag: 'HAZARD' },
};

export const CAM_SOURCES = {
  caltrans: { label: 'Caltrans (California)', live: true },
  tfl: { label: 'TfL JamCams (London)' },
  hk: { label: 'Hong Kong Transport Dept' },
  digitraffic: { label: 'Fintraffic weather cams (Finland)' },
  lta: { label: 'LTA Singapore' },
  nycdot: { label: 'NYC DOT' },
  windy: { label: 'Windy.com webcams' },
};

// Layer registry — ids map to modules in js/layers/*. `on` is the default state.
export const LAYER_GROUPS = [
  {
    id: 'traffic', title: 'LIVE TRAFFIC', layers: [
      { id: 'aircraft', label: 'Air traffic', sub: 'Civil flights (ADS-B)', color: COLORS.aircraft, on: true },
      { id: 'military', label: 'Military aircraft', sub: 'Publicly broadcasting', color: COLORS.military, on: true },
      { id: 'ships', label: 'Naval & shipping', sub: 'AIS vessel positions', color: COLORS.ships, on: true },
    ],
  },
  {
    id: 'threats', title: 'THREATS & ALERTS', layers: [
      { id: 'hazards', label: 'Critical alerts', sub: 'Disasters, quakes, severe weather', color: COLORS.hazards, on: true },
      { id: 'theaters', label: 'Conflict theatres', sub: 'Wars & flashpoints', color: COLORS.theaters, on: true },
      { id: 'conflict', label: 'Conflict events (24h)', sub: 'GDELT media-reported', color: COLORS.conflict, on: true },
      { id: 'cyber', label: 'Cyber incidents', sub: 'Ransomware victims by country', color: COLORS.cyber, on: true },
      { id: 'c2', label: 'Botnet C2 servers', sub: 'abuse.ch Feodo Tracker', color: COLORS.c2, on: false },
      { id: 'outages', label: 'Internet outages', sub: 'IODA country signals', color: COLORS.outages, on: true },
    ],
  },
  {
    id: 'orbit', title: 'ORBIT', layers: [
      { id: 'sats', label: 'Key satellites', sub: 'Live orbital positions', color: COLORS.sats, on: true },
      { id: 'starlink', label: 'Starlink constellation', sub: 'Thousands of satellites', color: SAT_GROUPS.starlink.color, on: false },
    ],
  },
  {
    id: 'points', title: 'STRATEGIC POINTS', layers: [
      { id: 'bases', label: 'Military bases', sub: 'Publicly documented', color: COLORS.bases, on: true },
      { id: 'chokepoints', label: 'Maritime chokepoints', sub: 'Strategic straits & canals', color: COLORS.chokepoints, on: true },
      { id: 'nuclear', label: 'Nuclear sites', sub: 'Power & fuel-cycle', color: COLORS.nuclear, on: false },
      { id: 'airports', label: 'Major airports', sub: 'Hub airports', color: COLORS.airports, on: false },
      { id: 'ports', label: 'Major seaports', sub: 'Container & bulk', color: COLORS.ports, on: false },
      { id: 'capitals', label: 'Capitals', sub: 'National capitals', color: COLORS.capitals, on: true },
    ],
  },
  {
    id: 'econ', title: 'MARKETS', layers: [
      { id: 'markets', label: 'World stock exchanges', sub: 'Index moves · open/closed', color: COLORS.markets, on: true },
    ],
  },
  {
    id: 'cams', title: 'PUBLIC CAMERAS', layers: [
      { id: 'cams', label: 'Live public cameras', sub: 'Traffic & city webcams', color: COLORS.cams, on: false },
    ],
  },
];

export const CLOCKS = [
  { label: 'UTC', tz: 'UTC', cls: 'utc' },
  { label: 'WASH', tz: 'America/New_York' },
  { label: 'LON', tz: 'Europe/London' },
  { label: 'MOS', tz: 'Europe/Moscow' },
  { label: 'DXB', tz: 'Asia/Dubai' },
  { label: 'CMB', tz: 'Asia/Colombo' },
  { label: 'BJS', tz: 'Asia/Shanghai' },
  { label: 'TYO', tz: 'Asia/Tokyo' },
];

// Basemaps: all free and keyless. (CARTO's dark tiles now return an "API key required"
// placeholder, so the dark theme uses Esri's Dark Gray Canvas.)
const ESRI = (service) => `https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`;
const ESRI_ATTR = 'Basemap © <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, © OpenStreetMap contributors and the GIS user community';

export function buildStyle(projection = 'globe') {
  return {
    version: 8,
    projection: { type: projection },
    glyphs: 'https://fonts.openmaptiles.org/{fontstack}/{range}.pbf',
    sources: {
      dark: { type: 'raster', tiles: [ESRI('Canvas/World_Dark_Gray_Base')], tileSize: 256, maxzoom: 16, attribution: ESRI_ATTR },
      labels: { type: 'raster', tiles: [ESRI('Canvas/World_Dark_Gray_Reference')], tileSize: 256, maxzoom: 16 },
      sat: { type: 'raster', tiles: [ESRI('World_Imagery')], tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' },
      night: { type: 'raster', tiles: ['https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png'], tileSize: 256, maxzoom: 8, attribution: 'NASA Black Marble / GIBS' },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#04101f' } },
      { id: 'base-dark', type: 'raster', source: 'dark', paint: { 'raster-opacity': 0.88, 'raster-contrast': 0.15, 'raster-saturation': -0.2 } },
      { id: 'base-sat', type: 'raster', source: 'sat', layout: { visibility: 'none' }, paint: { 'raster-saturation': -0.25, 'raster-brightness-max': 0.8 } },
      { id: 'base-night', type: 'raster', source: 'night', layout: { visibility: 'none' }, paint: { 'raster-brightness-max': 1 } },
      { id: 'base-labels', type: 'raster', source: 'labels', paint: { 'raster-opacity': 0.8 } },
    ],
    sky: {
      'sky-color': '#071c38',
      'horizon-color': '#0e3b6e',
      'fog-color': '#061226',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.5,
      'fog-ground-blend': 0.6,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0],
    },
  };
}

export const FONT_BOLD = ['Open Sans Bold'];
export const FONT_REG = ['Open Sans Regular'];
