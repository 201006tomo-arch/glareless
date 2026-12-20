// 2 つの地点と時刻から、画面に渡す答えを 1 つ作る。計算の部品は、全部ここから使う
//
// 使い方:
//   const planner = makePlanner(readJson);   // readJson(名前) = データのファイルを読む関数（ないときは null を返す）
//   await planner.planRoute(from, to, date)  // from・to: {name, latLon}。name が null なら、ここで決める
//   await planner.loadGuide(id)              // id = planRoute の答えの id。歩きながら見せる案内の材料（corners.js）
//   await planner.loadMap(frame, minSize)    // 道の全体を見せる地図の材料（四角の中の建物と道）
//   await planner.search("豊洲")
//   await planner.loadArea()
//
// 関数の順:
//   planRoute（全体）
//     → checkPlaces（範囲の外・遠すぎる、を断る）
//     → blockAround（tiles.js。2 地点のまわりの区画を決める）
//     → loadTown（その区画の建物・木・道を読む）
//     → graphAt（その時刻の道のグラフ。5 分ごとに作り直す）
//     → snapToRoad（選んだ場所を、いちばん近い交差点に合わせる）
//     → pickCalmRoute（route.js。最短の道と、まぶしくない道を探す）
//     → forScreen（画面で使う形にする）

import * as settings from "./settings.js";
import { toXY } from "./geo.js";
import { blockAround, blockKey, blockCenter, tileCodesIn, tilesInFrame, makeShelf } from "./tiles.js";
import { sunPosition } from "./sun.js";
import { boxGlareRule } from "./glare.js";
import { makeCity } from "./shade.js";
import { makeRoads } from "./roads.js";
import { buildGraph } from "./graph.js";
import { nearestNode, pickCalmRoute } from "./route.js";
import { isInsideRing } from "./rings.js";
import { makeGuide, nearBuildings, nearRoads } from "./corners.js";
import { makePlaceList, searchPlaces, placeName } from "./places.js";

const GRAPH_MINUTES = 5;       // 同じグラフを使い回す時間。太陽は 5 分で約 1° しか動かない
const MAX_KEPT_TOWNS = 1;      // 覚えておく街の数（スマホのメモリを使いすぎないように、少なくする）
const MAX_KEPT_GRAPHS = 2;     // 覚えておくグラフの数
const MAX_SNAP_DISTANCE = 300; // 選んだ場所から交差点まで、これより遠ければ「道がない」とする [m]
const MAX_WALK_DISTANCE = 5000; // 出発と到着の直線距離の上限 [m]。歩いて 1 時間あまり

// 使う人の選び方が原因の間違い（画面にそのまま出す文）
export class PlanError extends Error {}

// ---- 全体 ----

export function makePlanner(readJson) {
  const keepTown = makeShelf(MAX_KEPT_TOWNS);
  const keepGraph = makeShelf(MAX_KEPT_GRAPHS);
  let latest = null; // いちばん新しい答え: {id, route, graph, roads, block}（案内を始めるときに使う）
  const keepFile = makeShelf(3); // 区画でないファイル 3 つ: area.json・tiles.json・places.json

  // 計算できる範囲のふち（rings）
  const loadArea = () => keepFile("area", async () => ({ rings: (await readNeeded("area.json")).rings }));
  // 区画の種類ごとの、データがある区画の番号
  const loadTileList = () => keepFile("tiles", async () => {
    const { bldg, trees, roads } = await readNeeded("tiles.json");
    return { bldg: new Set(bldg), trees: new Set(trees), roads: new Set(roads) };
  });
  const loadPlaces = () => keepFile("places", async () => makePlaceList(await readNeeded("places.json")));

  // なければ先へ進めないファイル
  async function readNeeded(name) {
    const value = await readJson(name);
    if (value === null) {
      throw new PlanError(`データのファイルがありません: ${name}`);
    }
    return value;
  }

  // kind（bldg・roads・trees）の区画のファイルを、まとめて同時に読む。tiles.json にない区画（海など）は読みに行かない
  const readTiles = (kind, block) => readCodes(kind, tileCodesIn(block));

  async function readCodes(kind, codes) {
    const available = (await loadTileList())[kind];
    return Promise.all(codes.filter((code) => available.has(code))
      .map((code) => readNeeded(`${kind}/${code}.json`)));
  }

  // 区画のまとまりの街（建物と木）と道
  function loadTown(block) {
    return keepTown(blockKey(block), async () => {
      const [buildingTiles, treeTiles, roadTiles] = await Promise.all([
        readTiles("bldg", block),
        readTiles("trees", block),
        readTiles("roads", block),
      ]);
      return { city: makeCity(block, buildingTiles, treeTiles), roads: makeRoads(roadTiles) };
    });
  }

  // 影の計算に時間がかかるので、同じ区画・同じ 5 分の間は、前に作ったものを使う
  function graphAt(date, block, town) {
    const slotLength = GRAPH_MINUTES * 60 * 1000;
    const slot = Math.floor(date.getTime() / slotLength);
    return keepGraph(`${slot} ${blockKey(block)}`, () => {
      const center = blockCenter(block);
      const sun = sunPosition(new Date(slot * slotLength), center.lat, center.lon);
      const isGlaring = boxGlareRule(sun, settings.GLARE_MAX_ALTITUDE, settings.GLARE_MAX_ANGLE);
      const graph = buildGraph(sun, { ...town, eyeHeight: settings.EYE_HEIGHT, isGlaring });
      return { graph, sun, mainNodes: findMainNodes(graph) };
    });
  }

  // from・to: {name, latLon: [緯度, 経度]}、date: 出発の時刻（Date）
  async function planRoute(from, to, date) {
    const area = await loadArea();
    checkPlaces(area, from.latLon, to.latLon);
    const block = blockAround(from.latLon, to.latLon);
    const town = await loadTown(block);
    const { graph, sun, mainNodes } = graphAt(date, block, town);
    const start = snapToRoad(graph, from.latLon, mainNodes);
    const goal = snapToRoad(graph, to.latLon, mainNodes);
    if (start === goal) {
      throw new PlanError("出発地と目的地が同じ場所です。どちらかを変えてください");
    }
    const { short, calm } = pickCalmRoute(graph, start, goal, { maxDetour: settings.MAX_DETOUR });
    latest = { id: (latest?.id ?? 0) + 1, route: calm, graph, roads: town.roads, block };
    const { id } = latest;
    const nameOf = async (place) => place.name ?? placeName(await loadPlaces(), place.latLon, town.roads);
    return {
      id,
      time: date.toISOString(),
      sun: { alt: sun.alt, az: sun.az },
      from: { name: await nameOf(from), latLon: positionOf(graph, start) },
      to: { name: await nameOf(to), latLon: positionOf(graph, goal) },
      short: forScreen(short),
      calm: forScreen(calm),
    };
  }

  // まぶしくない道を、案内の材料にする。待っている間に別の道を計算していたら、断る
  async function loadGuide(id) {
    if (latest?.id !== id) {
      throw new PlanError("道が変わりました。もう一度、案内を始めてください");
    }
    const { route, graph, roads, block } = latest;
    return makeGuide(route, graph, roads, await readTiles("bldg", block));
  }

  // 道の全体を見せる地図の材料: {buildings, roads}（形は案内の材料と同じ）
  // frame: 地図に写る四角（tiles.js の tilesInFrame）、minSize: これより小さい建物は省く [m]
  async function loadMap(frame, minSize) {
    const { codes, isInside } = tilesInFrame(frame);
    const [buildingTiles, roadTiles] = await Promise.all([readCodes("bldg", codes), readCodes("roads", codes)]);
    const isNear = (x, y) => isInside(x, y, 40);
    return { buildings: nearBuildings(buildingTiles, isNear, minSize), roads: nearRoads(makeRoads(roadTiles), isNear) };
  }

  async function search(text) {
    return searchPlaces(await loadPlaces(), text);
  }

  return { planRoute, loadGuide, loadMap, search, loadArea };
}

// ---- 場所を確かめる ----

function distanceBetween(latLonA, latLonB) {
  const [ax, ay] = toXY(...latLonA);
  const [bx, by] = toXY(...latLonB);
  return Math.hypot(ax - bx, ay - by);
}

// area.rings: 計算できる範囲のふち（輪）の一覧。道と建物の高さの両方がそろっている所
// （どちらかがない所で計算すると「影が 1 つもない町」になり、答えが間違うので、範囲の外は断る）
function checkPlaces(area, from, to) {
  for (const latLon of [from, to]) {
    if (!area.rings.some((ring) => isInsideRing(ring, ...latLon))) {
      throw new PlanError("計算できる範囲の外です。東京 23 区の中で選んでください");
    }
  }
  if (distanceBetween(from, to) > MAX_WALK_DISTANCE) {
    throw new PlanError("歩くには遠すぎます。5km より近い場所を選んでください");
  }
}

// ---- 選んだ場所を道に合わせる ----

// 互いに歩いて行ける交差点の集まりのうち、いちばん大きいもの
// （ほかとつながっていない短い道を選ぶと、道が見つからないため）
function findMainNodes(graph) {
  const visited = new Set();
  let largest = [];
  for (const first of graph.edgesFrom.keys()) {
    if (visited.has(first)) {
      continue;
    }
    visited.add(first);
    const group = [first]; // 見つけた交差点を足しながら、前から順に「その先」を調べる
    for (const node of group) {
      for (const edge of graph.edgesFrom.get(node)) {
        if (!visited.has(edge.to)) {
          visited.add(edge.to);
          group.push(edge.to);
        }
      }
    }
    if (group.length > largest.length) {
      largest = group;
    }
  }
  return largest;
}

function positionOf(graph, id) {
  const { lat, lon } = graph.nodes.get(id);
  return [lat, lon];
}

function snapToRoad(graph, latLon, mainNodes) {
  const id = nearestNode(graph, latLon, mainNodes);
  if (id === undefined || distanceBetween(latLon, positionOf(graph, id)) > MAX_SNAP_DISTANCE) {
    throw new PlanError("近くに歩ける道がありません。道の近くを選んでください");
  }
  return id;
}

// ---- 画面で使う形 ----

function forScreen(route) {
  return {
    minutes: route.length / settings.WALK_SPEED,
    glareMinutes: route.glareLength / settings.WALK_SPEED,
    points: route.points,
    states: route.states,
  };
}
