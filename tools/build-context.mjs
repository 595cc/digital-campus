// Input from Overpass, WGS84. Keep just the geometry and public labels used for the surroundings.
import fs from 'node:fs';
import { pointInPolygon } from '../src/campus/SiteLayout.js';

const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));
const geo = read('_ref/georef.json');
const campus = read('_ref/buildings-v2.json');
const ids = new Set(read('_ref/campus-v2.json').buildings.map(b => +b.osm_id));
const query = '[out:json][timeout:30];(way[building](29.6458,115.9847,29.6645,116.006);way[highway](29.6458,115.9847,29.6645,116.006);way[natural=water](29.6458,115.9847,29.6645,116.006););out geom;';
const url = 'https://overpass.openstreetmap.fr/api/interpreter?data=' + encodeURIComponent(query);
async function fetchContext() {
  const response = await fetch(url, { signal: AbortSignal.timeout(55000) });
  if (!response.ok) throw Error('Overpass ' + response.status);
  return response.json();
}
const source = process.argv[2] ? read(process.argv[2]) : await fetchContext();
const context = { attribution: '© OpenStreetMap contributors · ODbL 1.0', date: source.osm3s.timestamp_osm_base, roads: [], blocks: [], ponds: [] };
const project = ({ lat, lon }) => [
  +((lon-geo.origin_lon)*geo.meters_per_degree_lon).toFixed(1),
  +((geo.origin_lat-lat)*geo.meters_per_degree_lat).toFixed(1)
];
for (const { id, tags, geometry } of source.elements) {
  if (ids.has(id) || !geometry?.length || !tags) continue;
  const points = geometry.map(project);
  if (tags.highway) {
    context.roads.push({ id, name: tags.name, kind: tags.highway, points });
    continue;
  }
  if (points.length < 4 || points.some(p => pointInPolygon(p, campus.meta.boundary_m))) continue;
  if (tags.natural === 'water') context.ponds.push({ id, points });
  if (tags.building) context.blocks.push({ id, kind: tags.building, levels: +tags['building:levels'] || undefined, points });
}
if (!context.roads.length || !context.blocks.length) throw Error('Incomplete map, keep the previous file');
fs.writeFileSync('_ref/context-osm.json', JSON.stringify(context) + '\n');
console.log(context.date, {roads:context.roads.length, blocks:context.blocks.length, ponds:context.ponds.length});
