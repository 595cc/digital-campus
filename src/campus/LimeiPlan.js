// The round music hall projects from the inside of the curved academic wing.
// The join is the chord between survey vertices 14 and 21.
export const hallHeight = 8.6;
export function splitLimei(poly) {
  return { main:[...poly.slice(0,15), ...poly.slice(21,-1)], hall:poly.slice(14,22) };
}
