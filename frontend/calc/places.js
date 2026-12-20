// 場所の名前: 名前から場所を探す（検索）、場所から名前を決める（地図を押したとき）
// OpenStreetMap から作った一覧（places.json）だけを使う。打った言葉を、外のサービスに送らない

import { toXY } from "./geo.js";
import * as settings from "./settings.js";

// ---- 場所の一覧 ----

// デモの道の両端。地図のデータより先に見る
const KNOWN_PLACES = [
  { name: "門前仲町駅", kind: "駅", ward: "江東区", latLon: settings.STATION, words: ["もんぜんなかちょう", "Monzen-nakacho"] },
  { name: "芝浦工大 豊洲キャンパス", kind: "大学", ward: "江東区", latLon: settings.CAMPUS, words: ["芝浦工業大学 豊洲キャンパス", "しばうらこうぎょうだいがく", "Shibaura Institute of Technology"] },
];

// 検索しやすい形にそろえる: 全角と半角、大文字と小文字、カタカナとひらがな、空白や「・」の違いをなくす
function simplify(text) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x60))
    .replace(/[\s・\-‐－]/g, "");
}

// その場所を指す言葉の全部: 名前・ほかの呼び名（読み・英語など）・
// 「駅」を取った名前（「新宿」で新宿駅）
function searchNames({ name, kind, words }) {
  const names = [name, ...words];
  if (kind === "駅") {
    names.push(name.replace(/駅$/, ""));
  }
  return [...new Set(names.map(simplify))];
}

// 一覧（places.json の中身）を、検索しやすい形にする
export function makePlaceList(placesFile) {
  const known = KNOWN_PLACES.map(({ latLon: [lat, lon], ...place }) => ({ ...place, box: [lat, lon, lat, lon] }));
  const knownNames = new Set(known.flatMap((place) => [place.name, ...place.words]).map(simplify));
  const others = placesFile.filter((place) => !knownNames.has(simplify(place.name)));
  return [...known, ...others].map((place) => {
    const [south, west, north, east] = place.box;
    return {
      ...place,
      latLon: [(south + north) / 2, (west + east) / 2],
      simpleNames: searchNames(place),
      simpleParts: place.name.split(/\s+/).map(simplify), // 空白で区切った部分（「浅草寺」で「金龍山 浅草寺」を見つけるため）
    };
  });
}

// ---- 名前から場所を探す ----

const MAX_RESULTS = 6;
const KIND_ORDER = ["駅", "名所", "町", "大学", "寺社", "公園", "お店"]; // 同じくらい合うときに、先に出す種類

// どのくらい合うか: 0 = ぴったり、1 = 名前か、その部分の始まりが同じ、2 = 途中にある。合わなければ null
function matchScore(place, word) {
  if (place.simpleNames.includes(word)) {
    return 0;
  }
  if ([...place.simpleNames, ...place.simpleParts].some((name) => name.startsWith(word))) {
    return 1;
  }
  return place.simpleNames.some((name) => name.includes(word)) ? 2 : null;
}

function kindScore(kind) {
  const index = KIND_ORDER.indexOf(kind);
  return index === -1 ? KIND_ORDER.length : index;
}

// 「豊洲 図書館」のように空白で区切ったら、全部の言葉が合うものを出す
export function searchPlaces(places, query) {
  const words = query.normalize("NFKC").split(/\s+/).map(simplify).filter(Boolean);
  if (words.length === 0) {
    return [];
  }
  const found = [];
  for (const place of places) {
    const scores = words.map((word) => matchScore(place, word));
    if (!scores.includes(null)) {
      found.push({ place, score: Math.max(...scores) });
    }
  }
  found.sort((a, b) =>
    a.score - b.score ||
    kindScore(a.place.kind) - kindScore(b.place.kind) ||
    a.place.name.length - b.place.name.length
  );
  return found.slice(0, MAX_RESULTS).map(({ place: { name, kind, ward, latLon } }) => ({ name, kind, ward, latLon }));
}

// ---- 場所から名前を決める ----

const KNOWN_PLACE_DISTANCE = 60; // [m]
const NEAR_DISTANCE = 40;        // すぐ近く [m]
const FAR_DISTANCE = 200;        // 近くに名前がないときに、広げて探す [m]

// 点から、場所を囲む四角までの距離 [m]（四角の中なら 0）
function distanceToBox([x, y], [south, west, north, east]) {
  const [left, bottom] = toXY(south, west);
  const [right, top] = toXY(north, east);
  return Math.hypot(Math.max(left - x, 0, x - right), Math.max(bottom - y, 0, y - top));
}

// いちばん近い場所（「町」は広すぎるので除く）。同じ近さなら、小さい場所を選ぶ
function nearestPlace(places, point, maxDistance) {
  const size = ([south, west, north, east]) => (north - south) * (east - west);
  let best = null;
  let bestDistance = maxDistance;
  for (const place of places) {
    if (place.kind === "町") {
      continue;
    }
    const distance = distanceToBox(point, place.box);
    if (distance < bestDistance || (best && distance === bestDistance && size(place.box) < size(best.box))) {
      best = place;
      bestDistance = distance;
    }
  }
  return best;
}

// 順に探す: よく使う場所 → すぐ近くの場所 → 名前のある道 → 少し離れた場所
// roads: そのあたりの道（roads.js の makeRoads）
export function placeName(places, [lat, lon], roads) {
  const point = toXY(lat, lon);
  const known = places.slice(0, KNOWN_PLACES.length).find((place) => distanceToBox(point, place.box) < KNOWN_PLACE_DISTANCE);
  if (known) {
    return known.name;
  }
  const near = nearestPlace(places, point, NEAR_DISTANCE);
  if (near) {
    return `${near.name}付近`;
  }
  const roadName = roads.nearestName(...point, NEAR_DISTANCE);
  if (roadName) {
    return roadName;
  }
  const far = nearestPlace(places, point, FAR_DISTANCE);
  return far ? `${far.name}の近く` : "地図で選んだ場所";
}
