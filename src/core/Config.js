// Campus local coordinates in metres, X east, Z south, Y up.
export const COLORS = {
  background: 0xdbeafa,
  ground: 0xf7f4ec,
  campusGround: 0xd8ccba,
  boundary: 0x9d987c,
  roads: 0x6c747a,
  water: 0x286a64,
  trackApron: 0x538791,
  trackSurface: 0xb14435,
  trackInfield: 0x397452,
  trees: [0x648742,0x759d45,0x42784c,0x90a84d,0x497547,0x548847,0x679846,0x92aa5c],
  hillGrass: 0x769451,
  lawn: 0xa0b965,
  buildings: { dormitory: 0xb65c45, university: 0xb35039, custom: 0xb95941 },
};
export const CAMERA = {
  fov: 43, near: 0.9, far: 27000, minDistance: 22, maxDistance: 3400, maxPolarAngle: Math.PI * .489,
};
