/** Distance in miles between two points (haversine). */
export function miles(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 3958.8, toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
/** SQL expression for miles from ($lat,$lng) to a row's lat/lng. */
export const milesSql = (latParam: string, lngParam: string, alias = "") =>
  `(3958.8 * 2 * asin(sqrt(power(sin(radians(${alias}lat - ${latParam}) / 2), 2) + cos(radians(${latParam})) * cos(radians(${alias}lat)) * power(sin(radians(${alias}lng - ${lngParam}) / 2), 2))))`;
