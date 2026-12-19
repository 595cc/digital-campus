// 用户确认的局部高差：明湖南侧高、田径场侧低。相对高程非测绘数据。
// 北侧道路与环湖步道同高；南侧道路至水面 3.5m，步道留 0.38m 超高。
export const SITE_GRADE = Object.freeze({ northZ: 18, southZ: 94.12, rise: 3.12 });
export function campusGradeAt(x, z) {
  const t = Math.max(0, Math.min(1, (z - SITE_GRADE.northZ) / (SITE_GRADE.southZ - SITE_GRADE.northZ)));
  return SITE_GRADE.rise * t * t * (3 - 2 * t);
}
// 仅细分南北高差的过渡带，其余平坦区域保留原网格密度。
export const GRADE_BOUNDS = Object.freeze({ minX: -1000, maxX: 1000, minZ: SITE_GRADE.northZ - 2, maxZ: SITE_GRADE.southZ + 2 });
