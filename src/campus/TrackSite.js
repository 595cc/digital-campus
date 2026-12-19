import { stadiumPolygon, roadEdgeHit } from './SiteLayout.js';

// 位置来自用户确认；高度、柱距和入口宽度为照片指导的可调整尺寸。
export const TRACK_FENCE = Object.freeze({ padding: 3.75, height: 2.8, postSpacing: 2.5, gateWidth: 5.2, gateFractionFromNorth: 1 / 3, roadIndex: 0 });
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const interpolate = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
function frame(data) {
  const rotation = -(data.rotation || 0) * Math.PI / 180, c = Math.cos(rotation), s = Math.sin(rotation);
  return {
    world: ([x, z]) => [data.x + x * c + z * s, data.z - x * s + z * c],
    local: ([x, z]) => [(x - data.x) * c - (z - data.z) * s, (x - data.x) * s + (z - data.z) * c],
    east: [c, -s],
  };
}

export function createTrackFenceLayout(track, stand, roads) {
  const settings = TRACK_FENCE, tf = frame(track), sf = stand ? frame(stand) : null;
  const ring = stadiumPolygon(track, settings.padding);
  const depth = track.depth + settings.padding * 2, radius = track.width / 2 + settings.padding;
  const gateZ = -depth / 2 + depth * settings.gateFractionFromNorth;
  const gateNorth = gateZ - settings.gateWidth / 2, gateSouth = gateZ + settings.gateWidth / 2;
  const segments = [];
  const gapAt = p => {
    const [x, z] = tf.local(p);
    if (x > 0 && z > gateNorth + 1e-6 && z < gateSouth - 1e-6) return 'gate';
    if (sf && x < 0 && Math.abs(sf.local(p)[1]) < stand.length / 2 - 1e-6) return 'stand';
    return null;
  };
  // 对每段求真实交点，入口和看台端部不依赖采样柱距。
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], cuts = [0, 1];
    const cross = (v0, v1, levels) => {
      if (Math.abs(v1 - v0) < 1e-9) return;
      for (const level of levels) { const t = (level - v0) / (v1 - v0); if (t > 1e-8 && t < 1 - 1e-8) cuts.push(t); }
    };
    cross(tf.local(a)[1], tf.local(b)[1], [gateNorth, gateSouth]);
    if (sf) cross(sf.local(a)[1], sf.local(b)[1], [-stand.length / 2, stand.length / 2]);
    cuts.sort((a, b) => a - b);
    for (let j = 1; j < cuts.length; j++) {
      const p = interpolate(a, b, cuts[j - 1]), q = interpolate(a, b, cuts[j]);
      if (distance(p, q) > 1e-6 && !gapAt(interpolate(p, q, 0.5))) segments.push([p, q]);
    }
  }
  const runs = [];
  for (const [a, b] of segments) {
    const last = runs.at(-1);
    if (last && distance(last.at(-1), a) < 1e-5) last.push(b);
    else runs.push([a, b]);
  }
  if (runs.length > 1 && distance(runs.at(-1).at(-1), runs[0][0]) < 1e-5) {
    const last = runs.pop(); runs[0] = [...last, ...runs[0].slice(1)];
  }
  const standEnds = [];
  if (sf) for (const run of runs) for (const index of [0, run.length - 1]) {
    const p = run[index], local = sf.local(p);
    if (tf.local(p)[0] < 0 && Math.abs(Math.abs(local[1]) - stand.length / 2) < 1e-4) {
      const end = sf.world([stand.depth / 2, Math.sign(local[1]) * stand.length / 2]);
      standEnds.push(end);
      if (distance(end, p) > 0.02) index === 0 ? run.unshift(end) : run.push(end);
    }
  }
  const gate = { fractionFromNorth: settings.gateFractionFromNorth, width: settings.gateWidth,
    localZ: gateZ, center: tf.world([radius, gateZ]), ends: [tf.world([radius, gateNorth]), tf.world([radius, gateSouth])] };
  const hits = gate.ends.map(p => roadEdgeHit(p, tf.east, roads[settings.roadIndex]));
  if (hits.some(hit => !hit || hit.distance > 50)) throw new Error('田径场入口未接至东侧主干道');
  gate.roadEnds = hits.map(hit => hit.point);
  gate.paving = [gate.ends[0], gate.ends[1], gate.roadEnds[1], gate.roadEnds[0]];
  return { ...settings, trackId: track.id, runs, gate, standEnds };
}
