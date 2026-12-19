// 局部坐标与数据表一致；长轴统一为 along，短轴为 across。
export function basketballCourtLayout(width, depth) {
  const lengthAxisX = width >= depth;
  const lengthHalf = Math.max(width, depth) / 2;
  const widthHalf = Math.min(width, depth) / 2;
  const point = (across, along) => lengthAxisX ? [along, across] : [across, along];
  const rectangle = (along, acrossSize, alongSize) => [
    point(-acrossSize / 2, along - alongSize / 2), point(acrossSize / 2, along - alongSize / 2),
    point(acrossSize / 2, along + alongSize / 2), point(-acrossSize / 2, along + alongSize / 2),
  ];
  const circle = (along, radius) => Array.from({ length: 64 }, (_, i) => {
    const angle = i / 64 * Math.PI * 2;
    return point(Math.cos(angle) * radius, along + Math.sin(angle) * radius);
  });
  const laneDepth = 5.8, radius = 6.75, cornerAcross = 6.6;
  const cornerAngle = Math.asin(cornerAcross / radius);
  const hoops = [-1, 1].map(side => ({
    position: point(0, side * (lengthHalf - 1.575)),
    board: point(0, side * (lengthHalf - 1.2)),
    support: point(0, side * (lengthHalf - 0.35)),
  }));
  const arc = (side, r, angle, segments) => Array.from({ length: segments + 1 }, (_, i) => {
    const t = -angle + 2 * angle * i / segments;
    return point(r * Math.sin(t), side * (lengthHalf - 1.575 - r * Math.cos(t)));
  });
  const threePointArcs = [-1, 1].map(side => arc(side, radius, cornerAngle, 48));
  const corners = [-1, 1].flatMap((side, index) => [
    [point(-cornerAcross, side * lengthHalf), threePointArcs[index][0]],
    [point(cornerAcross, side * lengthHalf), threePointArcs[index].at(-1)],
  ]);
  return {
    lengthAxisX, lengthHalf, widthHalf, hoops,
    boardSize: lengthAxisX ? [0.12, 1.05, 1.8] : [1.8, 1.05, 0.12],
    centerLine: [point(-widthHalf, 0), point(widthHalf, 0)], centerCircle: circle(0, 1.8),
    lanes: [-1, 1].map(side => rectangle(side * (lengthHalf - laneDepth / 2), 4.9, laneDepth)),
    freeThrowCircles: [-1, 1].map(side => circle(side * (lengthHalf - laneDepth), 1.8)),
    threePointArcs, corners, restrictedArcs: [-1, 1].map(side => arc(side, 1.25, Math.PI / 2, 24)),
  };
}

export function courtWorldPoint(cell, [x, z]) {
  const c = Math.cos(cell.rot), s = Math.sin(cell.rot);
  return [cell.x + x * c - z * s, cell.z + x * s + z * c];
}

export function courtCellPolygon(cell) {
  return [[-cell.w / 2, -cell.d / 2], [cell.w / 2, -cell.d / 2],
    [cell.w / 2, cell.d / 2], [-cell.w / 2, cell.d / 2]].map(p => courtWorldPoint(cell, p));
}
