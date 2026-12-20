// 道のグラフを作る: その時刻の太陽で、道の 4m ごとに「日なたか日かげか」「まぶしいか」を調べる
// 影を調べるのは時間がかかるので、道を探す途中で必要になった区間だけを調べ、答えを覚えておく
//
// 使い方:
//   const graph = buildGraph(sun, { city, roads, isGlaring });   // city は shade.js、roads は roads.js、isGlaring は glare.js で作る
//   → route.js の pickCalmRoute に渡す
//
// 言葉:
//   グラフ = 点（交差点）と線（交差点から次の交差点までの「区間」）のつながり
//   区間   = chain。4m ごとの点（sample）を持つ。点ごとに、道の左の端・真ん中・右の端の 3 か所で日なたか日かげかを見る
//   線     = edge。区間を一方の向きに歩くこと。1 つの区間に、行きと帰りの 2 本がある（まぶしさが向きで違うため）
//
// 関数の順:
//   buildGraph（全体）
//     → splitIntoChains（道を交差点で区切る）
//     → addEdge（線をグラフに足す）
//   Chain・Edge（区間と線。次の 3 つは、初めて使うときに計算する）
//     samples → sampleChain（区間の上に 4m ごとに点をとる）→ sidePoint（端の点の場所）
//     choices → sideChoices（歩く位置ごとに、まぶしい長さを数える）
//     name    → nameForUnnamedRoad（名前のない道の呼び名）

import { DEGREE, toXY, toLatLon } from "./geo.js";
import { makeShadeChecker } from "./shade.js";

const SAMPLE_SPACING = 4; // 区間の上に点をとる間かく [m]

// 歩く向きを逆にする（北 30° → 南 210°）
export function reverseBearing(bearing) {
  return (bearing + 180) % 360;
}

// ---- 全体 ----

// sun: 太陽の位置 {az, alt}
// options.city・options.roads: 街（建物と木）と道
// options.eyeHeight: 目の高さ [m]
// options.isGlaring(bearing): 向き bearing に歩くとまぶしいか（glare.js）
//
// 返すもの（graph）:
//   chains     区間の一覧
//   edgesFrom  点の番号 → その点から出る線の一覧
//   nodes      点の番号 → {lat, lon}
//   isInShade  (x, y) → 日かげか
//   isGlaring  (向き) → まぶしいか
export function buildGraph(sun, { city, roads, eyeHeight = 1.5, isGlaring }) {
  const isInShade = makeShadeChecker(city, sun, eyeHeight);

  const chains = [];
  const edgesFrom = new Map();

  for (const way of roads.ways) {
    const offset = roads.walkingOffset(way.tags);
    // 歩く位置: -1 = 道の向きに対して右の端、0 = 真ん中、1 = 左の端
    const sidePositions = offset > 0 ? [-1, 0, 1] : [0];

    for (const { points, fromNode, toNode } of splitIntoChains(way, roads)) {
      const length = lengthOf(points);
      if (length === 0) {
        continue;
      }
      const look = { city, roads, isInShade, isGlaring };
      const chain = new Chain({ length, from: fromNode, to: toNode, points, tags: way.tags, sidePositions, offset }, look);
      const chainIndex = chains.push(chain) - 1;

      // 向きごとに線を 1 本ずつ（行きと帰りでまぶしさが違うため）
      addEdge(edgesFrom, fromNode, new Edge(toNode, chain, chainIndex, false));
      addEdge(edgesFrom, toNode, new Edge(fromNode, chain, chainIndex, true));
    }
  }

  return { chains, edgesFrom, nodes: roads.nodes, isInShade, isGlaring };
}

// ---- 区間と線 ----

// 区間。samples・name・choices は、初めて使うときに計算して覚えておく
// （get を付けると、chain.samples と書くだけでこの関数が動く）
class Chain {
  constructor(shape, look) {
    this.length = shape.length;
    this.from = shape.from;
    this.to = shape.to;
    this.shape = shape; // 計算のもと: 道の形・種類・歩く位置
    this.look = look;   // 計算の道具: 街・道・影・まぶしさ
  }
  get samples() {
    const { points, sidePositions, offset } = this.shape;
    this.keptSamples ??= sampleChain(points, sidePositions, offset, this.look.city, this.look.isInShade);
    return this.keptSamples;
  }
  get name() {
    this.keptName ??= this.shape.tags.name || nameForUnnamedRoad(this.look.roads, this.shape.tags, this.samples);
    return this.keptName;
  }
  // 行き・帰りそれぞれの、歩く位置ごとのまぶしい長さ
  get choices() {
    const count = (reversed) => sideChoices(this.samples, this.shape.sidePositions, reversed, this.look.isGlaring);
    this.keptChoices ??= { forward: count(false), backward: count(true) };
    return this.keptChoices;
  }
}

// 線 = 区間を一方の向きに歩くこと。to: 行き先の点、reversed: 区間を逆向きに歩くか
class Edge {
  constructor(to, chain, chainIndex, reversed) {
    this.to = to;
    this.chain = chain;
    this.chainIndex = chainIndex;
    this.reversed = reversed;
    this.length = chain.length;
  }
  get choices() {
    return this.reversed ? this.chain.choices.backward : this.chain.choices.forward;
  }
}

// ---- 道を交差点で区切る ----

// 1 本の道（way）を、交差点ごとに区切った区間の一覧にする: [{points: [{lat, lon}, …], fromNode, toNode}, …]
function splitIntoChains(way, roads) {
  const pieces = [];
  let startIndex = 0;
  for (let i = 1; i < way.nodes.length; i++) {
    if (!roads.isJunction(way, i)) {
      continue;
    }
    const points = way.nodes.slice(startIndex, i + 1).map((id) => roads.nodes.get(id)).filter(Boolean);
    const fromNode = way.nodes[startIndex];
    const toNode = way.nodes[i];
    startIndex = i;
    if (points.length >= 2) {
      pieces.push({ points, fromNode, toNode });
    }
  }
  return pieces;
}

// ---- 区間の上に点をとる ----

function lengthOf(points) {
  let length = 0;
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, ay] = toXY(points[k].lat, points[k].lon);
    const [bx, by] = toXY(points[k + 1].lat, points[k + 1].lon);
    length += Math.hypot(bx - ax, by - ay);
  }
  return length;
}

// 区間の上に 4m ごとに点をとり、点ごとに左・真ん中・右の 3 か所で日なたか日かげかを調べる
// 返すもの: [{length: この点が受け持つ長さ, bearing: 向き, sides: [{latLon, isLit}, …]}, …]
function sampleChain(points, sidePositions, offset, city, isInShade) {
  const samples = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const [ax, ay] = toXY(points[k].lat, points[k].lon);
    const [bx, by] = toXY(points[k + 1].lat, points[k + 1].lon);
    const segmentLength = Math.hypot(bx - ax, by - ay);
    if (segmentLength === 0) {
      continue;
    }
    // 進む向きの、長さ 1 の矢印 (dirX, dirY) と、向き [度]
    const dirX = (bx - ax) / segmentLength;
    const dirY = (by - ay) / segmentLength;
    const bearing = (Math.atan2(dirX, dirY) / DEGREE + 360) % 360;

    const count = Math.max(1, Math.round(segmentLength / SAMPLE_SPACING));
    for (let j = 0; j < count; j++) {
      const fraction = (j + 0.5) / count;
      const centerX = ax + fraction * (bx - ax);
      const centerY = ay + fraction * (by - ay);
      const sides = sidePositions.map((side) => {
        const { x, y } = sidePoint(centerX, centerY, dirX, dirY, side, offset, city);
        return { latLon: toLatLon(x, y), isLit: !isInShade(x, y) };
      });
      samples.push({ length: segmentLength / count, bearing, sides });
    }
  }
  return samples;
}

// 端の点の場所: 真ん中の点から、進む向きに直角な方向 (-dirY, dirX) に offset m ずらした所
// 端の点が建物の中に入ってしまうとき（幅の推定が大きすぎるとき）は、1m ずつ内側に寄せる
function sidePoint(centerX, centerY, dirX, dirY, side, offset, city) {
  let sideOffset = offset;
  while (side !== 0 && sideOffset > 0 && isBuildingAt(city, centerX - side * dirY * sideOffset, centerY + side * dirX * sideOffset)) {
    sideOffset -= 1;
  }
  const distance = Math.max(sideOffset, 0);
  return { x: centerX - side * dirY * distance, y: centerY + side * dirX * distance };
}

// (x, y) に建物があるか
function isBuildingAt({ grid, heights }, x, y) {
  const col = Math.round(x) - grid.x0;
  const row = Math.round(y) - grid.y0;
  const insideGrid = col >= 0 && row >= 0 && col < grid.width && row < grid.height;
  return insideGrid && heights[row * grid.width + col] > 0;
}

// ---- 名前・まぶしさ・線 ----

// 名前のない道（歩道など）は、近くの名前のある道で呼ぶ。例: 「越中島通りの歩道」「〇〇の近くの細い道」
function nameForUnnamedRoad(roads, tags, samples) {
  const middle = samples[samples.length >> 1].sides[0].latLon;
  const nearName = roads.nearestName(...toXY(...middle), 30);
  const kind = roads.KIND_NAMES[tags.footway] || roads.KIND_NAMES[tags.highway] || "道";
  if (!nearName) {
    return kind;
  }
  const isAlongside = kind === "歩道" || kind === "横断歩道";
  return `${nearName}の${isAlongside ? kind : "近くの" + kind}`;
}

// 歩く位置ごとに、まぶしい長さと暖かい日なた（まぶしくない日なた）の長さを数える
// reversed = true なら、区間を逆向きに歩いたとき
function sideChoices(samples, sidePositions, reversed, isGlaring) {
  return sidePositions.map((_, sideIndex) => {
    let glareLength = 0;
    for (const sample of samples) {
      if (!sample.sides[sideIndex].isLit) {
        continue; // 日かげ
      }
      const bearing = reversed ? reverseBearing(sample.bearing) : sample.bearing;
      if (isGlaring(bearing)) {
        glareLength += sample.length;
      }
    }
    return { sideIndex, glareLength };
  });
}

// 点 from から出る線を足す
function addEdge(edgesFrom, from, edge) {
  if (!edgesFrom.has(from)) {
    edgesFrom.set(from, []);
  }
  edgesFrom.get(from).push(edge);
}
