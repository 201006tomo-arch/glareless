// OpenStreetMap のデータから、道・場所の名前・使える範囲のファイルを作る
//
// 使い方（このリポジトリの中で）:
//   node backend/scripts/prepare-osm.js   東京 23 区。先に次のファイルを data/osm-tokyo/ に置く
//       Tokyo.osm.pbf  道と場所の名前（約 93MB。https://data.bbbike.org/osm/bbbike/Tokyo/）
//       wards.json     区の境。なければ Overpass API（https://overpass-api.de/）から 1 回だけ取る
// 出力: data/tiles-tokyo の
//   roads/区画の番号.json  {nodes: [[番号, 緯度, 経度], …], ways: [{id, tags, nodes: [番号, …]}, …]}
//   places.json            [{name, kind, ward, box: [南, 西, 北, 東], words: [ほかの呼び名, …]}, …]
//   area.json              {wards: [{name, rings}], rings: [範囲のふち, …]}

const fs = require("fs");
const path = require("path");
const { DATA, TILES } = require("../src/paths");
const { tileAt, tileCode } = require("../../frontend/calc/tiles.js");
const { isInsideRing } = require("../../frontend/calc/rings.js");
const { readPbf } = require("./osm-pbf");

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const OSM_FOLDER = path.join(DATA, "osm-tokyo");
const TOKYO = { south: 35.5, west: 139.55, north: 35.85, east: 139.95 };
// 配布ファイルに道が入っている四角。23 区の端（練馬・世田谷の西、足立・板橋の北、大田の南）は、ここからはみ出す
const FILE_BOX = { south: 35.56, west: 139.62, north: 35.78, east: 139.95 };

// ---- 配布ファイルを読む ----

// 道と、名前のある場所を取り出す。点は数が多い（1 千万以上）ので、先に線を読み、使う点だけを覚える
function readTokyoFile() {
  const file = path.join(OSM_FOLDER, "Tokyo.osm.pbf");
  const isPlace = (tags) => Boolean(tags.name) && KINDS.some(([, matches]) => matches(tags));

  const relations = [];
  readPbf(file, { onRelation: (relation) => isPlace(relation.tags) && relations.push(relation) });
  const outlineIds = new Set(relations.flatMap(({ members }) => members.filter(({ type }) => type === 1).map(({ id }) => id)));

  const ways = new Map();
  readPbf(file, {
    onWay: (way) => {
      if (way.tags.highway || isPlace(way.tags) || outlineIds.has(way.id)) {
        ways.set(way.id, { type: "way", ...way });
      }
    },
  });
  const usedNodes = new Set();
  for (const way of ways.values()) {
    way.nodes.forEach((id) => usedNodes.add(id));
  }

  const nodes = [];
  readPbf(file, {
    onNode: (node) => {
      if (usedNodes.has(node.id) || isPlace(node.tags)) {
        nodes.push({ type: "node", ...node });
      }
    },
  });
  // 関係（何本もの線でできた公園など）は、線の点を全部まとめて 1 つの場所にする
  const outlines = relations.map(({ id, tags, members }) => {
    const outlineWays = members.map((member) => (member.type === 1 ? ways.get(member.id) : null)).filter(Boolean);
    return { type: "relation", id, tags, nodes: outlineWays.flatMap((way) => way.nodes) };
  });
  return [...nodes, ...ways.values(), ...outlines];
}

// ---- 道 ----

const ROAD_TAGS = ["highway", "footway", "name", "width", "lanes", "foot", "access", "bridge", "tunnel", "layer"];

function pickTags(tags) {
  return Object.fromEntries(ROAD_TAGS.filter((key) => tags[key]).map((key) => [key, tags[key]]));
}

// 道を、通っている区画に分けて書く。codes: 書く区画の番号の一覧（道がなくても空のファイルを作る = 「調べ終わった」の印）
function writeRoadTiles(folder, elements, codes) {
  const nodes = new Map(elements.filter((element) => element.type === "node").map((node) => [node.id, node]));
  const tiles = new Map(codes.map((code) => [code, { nodes: new Map(), ways: [] }]));

  for (const way of elements) {
    if (way.type !== "way" || !way.tags || !way.tags.highway) {
      continue;
    }
    const points = way.nodes.map((id) => nodes.get(id)).filter(Boolean);
    const wayCodes = new Set(points.map((point) => {
      const { row, col } = tileAt(point.lat, point.lon);
      return tileCode(row, col);
    }));
    for (const code of wayCodes) {
      const tile = tiles.get(code);
      if (!tile) {
        continue;
      }
      tile.ways.push({ id: way.id, tags: pickTags(way.tags), nodes: way.nodes });
      for (const point of points) {
        tile.nodes.set(point.id, [point.id, point.lat, point.lon]);
      }
    }
  }
  for (const [code, tile] of tiles) {
    fs.writeFileSync(path.join(folder, `${code}.json`), JSON.stringify({ nodes: [...tile.nodes.values()], ways: tile.ways }));
  }
}

// 四角の中の区画の番号を全部（端ちょうどの値が隣に入らないよう、少し内側で調べる）
function codesIn({ south, west, north, east }) {
  const first = tileAt(south + 1e-6, west + 1e-6);
  const last = tileAt(north - 1e-6, east - 1e-6);
  const codes = [];
  for (let row = first.row; row <= last.row; row++) {
    for (let col = first.col; col <= last.col; col++) {
      codes.push(tileCode(row, col));
    }
  }
  return codes;
}

// ---- 場所の名前 ----

// 検索に出す場所の種類。上から順に調べ、最初に合ったものにする
const KINDS = [
  ["駅", (tags) => tags.railway === "station"],
  ["大学", (tags) => ["university", "college"].includes(tags.amenity)],
  ["町", (tags) => ["quarter", "neighbourhood", "suburb"].includes(tags.place)],
  ["学校", (tags) => tags.amenity === "school"],
  ["病院", (tags) => tags.amenity === "hospital"],
  ["役所", (tags) => tags.amenity === "townhall"],
  ["図書館", (tags) => tags.amenity === "library"],
  ["寺社", (tags) => tags.amenity === "place_of_worship"],
  ["劇場", (tags) => ["theatre", "cinema", "arts_centre"].includes(tags.amenity)],
  ["公園", (tags) => ["park", "garden"].includes(tags.leisure)],
  ["運動施設", (tags) => ["stadium", "sports_centre"].includes(tags.leisure)],
  ["名所", (tags) => ["attraction", "museum", "gallery", "aquarium", "zoo", "theme_park", "viewpoint"].includes(tags.tourism)],
  ["ホテル", (tags) => tags.tourism === "hotel"],
  ["お店", (tags) => ["mall", "department_store", "supermarket"].includes(tags.shop)],
  ["建物", (tags) => Boolean(tags.building)],
];
const OTHER_NAMES = ["name:ja-Hira", "name:ja_kana", "name:ja-Latn", "name:ja_rm", "name:en", "short_name", "alt_name", "official_name"];

// 場所を囲む四角 [南, 西, 北, 東]。点なら 4 つとも同じ点
function boxOf(element, nodes) {
  if (element.type === "node") {
    return [element.lat, element.lon, element.lat, element.lon];
  }
  const points = (element.nodes || []).map((id) => nodes.get(id)).filter(Boolean);
  if (points.length === 0) {
    return null;
  }
  const lats = points.map((point) => point.lat);
  const lons = points.map((point) => point.lon);
  return [Math.min(...lats), Math.min(...lons), Math.max(...lats), Math.max(...lons)];
}

// 範囲の中にある、名前のある場所の一覧。同じ名前で近いもの（路線ごとの駅など）は 1 つにする
function makePlaces(elements, wards) {
  const nodes = new Map(elements.filter((element) => element.type === "node").map((node) => [node.id, node]));
  const places = [];
  const seen = new Map(); // 名前 → その名前の場所の真ん中の一覧
  for (const element of elements) {
    const tags = element.tags || {};
    const kind = (KINDS.find(([, matches]) => matches(tags)) || [])[0];
    if (!tags.name || !kind) {
      continue;
    }
    const box = boxOf(element, nodes);
    if (!box) {
      continue; // 形が配布ファイルの外
    }
    const lat = (box[0] + box[2]) / 2;
    const lon = (box[1] + box[3]) / 2;
    const ward = wards.find(({ rings }) => rings.some((ring) => isInsideRing(ring, lat, lon)));
    if (!ward) {
      continue;
    }
    const name = kind === "駅" && !tags.name.endsWith("駅") ? `${tags.name}駅` : tags.name;
    const sameName = seen.get(name) || [];
    if (sameName.some(([otherLat, otherLon]) => Math.hypot(otherLat - lat, otherLon - lon) < 0.005)) {
      continue; // 約 500m 以内に、同じ名前がもうある
    }
    seen.set(name, [...sameName, [lat, lon]]);
    const words = OTHER_NAMES.map((key) => tags[key]).filter(Boolean);
    places.push({ name, kind, ward: ward.name, box, words });
  }
  return places;
}

// ---- 使える範囲（区の形） ----

// 区の境界は、何本もの線に分かれて入っている。端と端が同じ点の線をつないで、輪にする
function joinLines(lines) {
  const sameAs = (a, b) => a[0] === b[0] && a[1] === b[1];
  const rest = lines.map((line) => [...line]);
  const rings = [];
  while (rest.length > 0) {
    const ring = rest.pop();
    while (!sameAs(ring[0], ring[ring.length - 1])) {
      const end = ring[ring.length - 1];
      const nextIndex = rest.findIndex((line) => sameAs(line[0], end) || sameAs(line[line.length - 1], end));
      if (nextIndex === -1) {
        break; // つながる線がない
      }
      const [next] = rest.splice(nextIndex, 1);
      if (!sameAs(next[0], end)) {
        next.reverse();
      }
      ring.push(...next.slice(1));
    }
    rings.push(ring);
  }
  return rings;
}

async function fetchTokyoWards() {
  const file = path.join(OSM_FOLDER, "wards.json");
  if (!fs.existsSync(file)) {
    const query = '[out:json][timeout:120];area["name"="東京都"]["admin_level"="4"]->.tokyo;'
      + 'rel(area.tokyo)["boundary"="administrative"]["admin_level"="7"]["name"~"区$"];out geom;';
    const response = await fetch(OVERPASS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "walking-route-data-prep/1.0" },
      body: new URLSearchParams({ data: query }),
    });
    if (!response.ok) {
      throw new Error(`区の境を取れません（Overpass ${response.status}）。混んでいるだけのことが多いので、数分あけてもう一度`);
    }
    const answer = await response.json();
    if (answer.remark || answer.elements.length !== 23) {
      throw new Error(`区の境が 23 区ぶんありません: ${answer.elements.length} ${answer.remark || ""}`);
    }
    fs.writeFileSync(file, JSON.stringify(answer));
  }
  return JSON.parse(fs.readFileSync(file, "utf8")).elements.map((relation) => {
    const outer = relation.members.filter((member) => member.type === "way" && member.role === "outer" && member.geometry);
    const lines = outer.map((member) => member.geometry.map(({ lat, lon }) => [lat, lon]));
    return { name: relation.tags.name, rings: joinLines(lines) };
  });
}

// 輪を四角で切り取る。四角の 4 つの辺ごとに、外側の点を捨て、辺と交わる所に点を足す
function cutRing(ring, { south, west, north, east }) {
  const sides = [[0, south, 1], [0, north, -1], [1, west, 1], [1, east, -1]]; // [緯度なら 0・経度なら 1, 辺の値, 内側の向き]
  let points = ring;
  for (const [axis, limit, direction] of sides) {
    const isInside = (point) => (point[axis] - limit) * direction >= 0;
    const result = [];
    points.forEach((point, i) => {
      const previous = points[(i + points.length - 1) % points.length];
      if (isInside(point) !== isInside(previous)) {
        const ratio = (limit - previous[axis]) / (point[axis] - previous[axis]);
        result.push([0, 1].map((k) => previous[k] + (point[k] - previous[k]) * ratio));
      }
      if (isInside(point)) {
        result.push(point);
      }
    });
    points = result;
  }
  return points;
}

// ---- 全体 ----

function writeJson(folder, name, value) {
  fs.writeFileSync(path.join(folder, name), JSON.stringify(value));
}

async function main() {
  const roadFolder = path.join(TILES, "roads");
  fs.mkdirSync(roadFolder, { recursive: true });

  const wholeWards = await fetchTokyoWards();
  const wards = wholeWards.map(({ name, rings }) => ({
    name,
    rings: rings.map((ring) => cutRing(ring, FILE_BOX)).filter((ring) => ring.length > 2),
  }));
  console.log("区:", wards.map((ward) => `${ward.name}(${ward.rings.length})`).join(" "));
  const placeElements = readTokyoFile();
  writeRoadTiles(roadFolder, placeElements, codesIn(TOKYO));
  writeJson(TILES, "area.json", { wards, rings: wards.flatMap((ward) => ward.rings) });
  const places = makePlaces(placeElements, wards);
  writeJson(TILES, "places.json", places);
  console.log(`できた: 場所 ${places.length}、区 ${wards.length}`);
}

main();
