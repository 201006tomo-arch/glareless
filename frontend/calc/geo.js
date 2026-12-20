// 場所の計算の部品
//   - 緯度・経度 ⇔ メートルの平面（x = 東へ何 m、y = 北へ何 m）
//   - 2 つの向きの差
// 一度に計算する範囲は数 km と狭いので、地球を平らとみなす簡単な式で十分（東京 23 区の端でも、長さのずれは 0.3% ほど）。

export const DEGREE = Math.PI / 180; // 1 度をラジアンにした値。Math.sin などはラジアンで受け取るため

// x・y を測る原点
const ORIGIN = { lat: 35.65, lon: 139.775 };

// 緯度・経度 1 度あたりの長さ [m]
const METERS_PER_LAT_DEGREE = 110950;
const METERS_PER_LON_DEGREE = 111320 * Math.cos(35.665 * Math.PI / 180); // 北へ行くほど経度 1 度は短くなる

// 緯度・経度 → [x, y]（原点から、東へ x m、北へ y m。西や南にある所はマイナスになる）
export function toXY(lat, lon) {
  const x = (lon - ORIGIN.lon) * METERS_PER_LON_DEGREE;
  const y = (lat - ORIGIN.lat) * METERS_PER_LAT_DEGREE;
  return [x, y];
}

// [x, y] → 緯度・経度（toXY の逆）
export function toLatLon(x, y) {
  const lat = ORIGIN.lat + y / METERS_PER_LAT_DEGREE;
  const lon = ORIGIN.lon + x / METERS_PER_LON_DEGREE;
  return [lat, lon];
}

// 2 つの向き（北 = 0°、時計回り）の差。0〜180° で返す。例: 350° と 10° の差は 20°
export function angleDifference(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}
