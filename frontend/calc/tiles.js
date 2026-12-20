// 地図の区画: 東京は広くて丸ごとは読めないので、約 1km 四方の区画ごとのファイルに分け、要る所だけ読む
// たとえ: 分厚い地図帳を 1 冊持ち歩くかわりに、歩く所のページだけ抜き出す
//
// 区切り方は国の「3 次メッシュ」と同じ（緯度 30 秒 × 経度 45 秒。PLATEAU のファイルの分け方でもある）
// 区画のまとまり = block: {top, bottom, left, right}（区画の行・列の番号。行は北へ、列は東へ増える）

import { DEGREE, toLatLon, toXY } from "./geo.js";

const TILES_PER_LAT_DEGREE = 120; // 緯度 1 度 = 3600 秒 ÷ 30 秒
const TILES_PER_LON_DEGREE = 80;  // 経度 1 度 = 3600 秒 ÷ 45 秒
const TILE_REACH = 740;           // 区画の真ん中から角まで [m]
const MARGIN_LAT = 0.0045; // 出発と到着のまわりに足す余白（約 500m）。遠回りの道と、外から届く影のため
const MARGIN_LON = 0.0055;

// 緯度・経度が入る区画の {row, col}。1e-9 は、ふちの上の値が計算の誤差で隣に落ちるのを防ぐため
export function tileAt(lat, lon) {
  return {
    row: Math.floor(lat * TILES_PER_LAT_DEGREE + 1e-9),
    col: Math.floor((lon - 100) * TILES_PER_LON_DEGREE + 1e-9),
  };
}

// 区画の行・列 → 3 次メッシュの番号。例: 門前仲町のあたりは 53394603
export function tileCode(row, col) {
  const large = `${Math.floor(row / 80)}${Math.floor(col / 80)}`;
  const middle = `${Math.floor(row % 80 / 10)}${Math.floor(col % 80 / 10)}`;
  const small = `${row % 10}${col % 10}`;
  return large + middle + small;
}

// 2 地点と、そのまわり約 500m が入る区画のまとまり
export function blockAround([latA, lonA], [latB, lonB]) {
  const southWest = tileAt(Math.min(latA, latB) - MARGIN_LAT, Math.min(lonA, lonB) - MARGIN_LON);
  const northEast = tileAt(Math.max(latA, latB) + MARGIN_LAT, Math.max(lonA, lonB) + MARGIN_LON);
  return { bottom: southWest.row, top: northEast.row, left: southWest.col, right: northEast.col };
}

// 傾いた四角（地図に写る範囲）にかかる区画のまとまりと、四角の中かを調べる関数
// frame: {center: [x, y], heading: 上にする向き [度], halfWidth, halfHeight}（メートル）
export function tilesInFrame({ center, heading, halfWidth, halfHeight }) {
  const [sin, cos] = [Math.sin(heading * DEGREE), Math.cos(heading * DEGREE)];
  const isInside = (x, y, margin = 0) => {
    const [dx, dy] = [x - center[0], y - center[1]];
    return Math.abs(dx * cos - dy * sin) <= halfWidth + margin && Math.abs(dx * sin + dy * cos) <= halfHeight + margin;
  };
  const reach = Math.hypot(halfWidth, halfHeight);
  const southWest = tileAt(...toLatLon(center[0] - reach, center[1] - reach));
  const northEast = tileAt(...toLatLon(center[0] + reach, center[1] + reach));
  const codes = [];
  for (let row = southWest.row; row <= northEast.row; row++) {
    for (let col = southWest.col; col <= northEast.col; col++) {
      const middle = toXY((row + 0.5) / TILES_PER_LAT_DEGREE, 100 + (col + 0.5) / TILES_PER_LON_DEGREE);
      if (isInside(...middle, TILE_REACH)) {
        codes.push(tileCode(row, col));
      }
    }
  }
  return { codes, isInside };
}

// まとまりの呼び名（前に読んだものを探すときの見出し）
export function blockKey({ bottom, top, left, right }) {
  return [bottom, top, left, right].join(",");
}

// まとまりの真ん中の緯度・経度
export function blockCenter({ bottom, top, left, right }) {
  return {
    lat: (bottom + top + 1) / 2 / TILES_PER_LAT_DEGREE,
    lon: 100 + (left + right + 1) / 2 / TILES_PER_LON_DEGREE,
  };
}

// まとまりを 1m 四方のマス目にしたときの、南西の角の位置 (x0, y0) と、マスの数
export function blockGrid({ bottom, top, left, right }) {
  const [west, south] = toXY(bottom / TILES_PER_LAT_DEGREE, 100 + left / TILES_PER_LON_DEGREE);
  const [east, north] = toXY((top + 1) / TILES_PER_LAT_DEGREE, 100 + (right + 1) / TILES_PER_LON_DEGREE);
  const x0 = Math.round(west);
  const y0 = Math.round(south);
  return { x0, y0, width: Math.ceil(east) - x0, height: Math.ceil(north) - y0 };
}

// まとまりの中の区画の番号を全部
export function tileCodesIn({ bottom, top, left, right }) {
  const codes = [];
  for (let row = bottom; row <= top; row++) {
    for (let col = left; col <= right; col++) {
      codes.push(tileCode(row, col));
    }
  }
  return codes;
}

// 「前に作ったものを取っておく棚」を作る。limit 個を超えたら、古いものから捨てる
// make が読み込み（Promise）を返し、それが失敗したら、次はやり直せるように棚から下ろす
export function makeShelf(limit) {
  const shelf = new Map();
  return function getOrMake(key, make) {
    if (!shelf.has(key)) {
      const made = make();
      shelf.set(key, made);
      if (made instanceof Promise) {
        made.catch(() => shelf.delete(key));
      }
      if (shelf.size > limit) {
        shelf.delete(shelf.keys().next().value);
      }
    }
    return shelf.get(key);
  };
}
