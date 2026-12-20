// 道を探す: graph.js で作ったグラフの上で、出発点から目的地までの道を探す
//
// 使い方:
//   const graph = buildGraph(sun, { isGlaring });
//   const start = nearestNode(graph, [緯度, 経度]);
//   const goal = nearestNode(graph, [緯度, 経度]);
//   const { short, calm } = pickCalmRoute(graph, start, goal);   // 最短の道と、まぶしくない道
//
// 関数の順:
//   pickCalmRoute（最短の道と、まぶしくない道を選ぶ）
//     → findRoute（道を 1 本探す）
//         → searchCheapest（ダイクストラ法）→ bestSide
//         → traceBack（ゴールからさかのぼって道を並べる）
//         → routePoints（地図用の点と色）
//
// 費用 = 長さ + glareWeight × まぶしい長さ
//   区間ごとに、左・真ん中・右のうち費用が一番小さい所を歩く（同じなら真ん中）

import { MinHeap } from "./min-heap.js";
import { reverseBearing } from "./graph.js";
import { toXY } from "./geo.js";

// ---- いちばん近い点 ----

// [緯度, 経度] にいちばん近い、グラフの点の番号（0.81 ≒ cos(35.7°)。経度 1 度は緯度 1 度より短い）
// candidates: 選んでよい点の番号（書かなければ全部）
export function nearestNode(graph, [lat, lon], candidates = graph.edgesFrom.keys()) {
  let bestId;
  let bestDistance = Infinity;
  for (const id of candidates) {
    const node = graph.nodes.get(id);
    const distance = (node.lat - lat) ** 2 + ((node.lon - lon) * 0.81) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestId = id;
    }
  }
  return bestId;
}

// ---- 費用 ----

// 線の上で、どの位置（左・真ん中・右）を歩くか: 費用が一番小さい所。同じなら真ん中
function bestSide(edge, glareWeight) {
  let best = edge.choices[edge.choices.length >> 1]; // 真ん中から始める
  for (const choice of edge.choices) {
    if (glareWeight * choice.glareLength < glareWeight * best.glareLength) {
      best = choice;
    }
  }
  return best;
}

// ---- 道を 1 本探す ----

// ダイクストラ法: 出発点から、費用の小さい点から順に確定させていく
// canUse(点の番号): その点を通ってよいか
// 返すもの: cameFrom（点 → [1 つ前の点, 通った線]）
function searchCheapest(graph, start, goal, glareWeight, canUse) {
  const lengthOnly = glareWeight === 0; // 長さだけで選ぶなら、影を調べなくてよい
  const costTo = new Map([[start, 0]]); // 点 → そこまでの費用（今わかっている一番小さいもの）
  const cameFrom = new Map();
  const finished = new Set();
  const queue = new MinHeap();
  queue.push([0, start]);

  while (queue.size > 0) {
    const [cost, node] = queue.pop();
    if (finished.has(node)) {
      continue;
    }
    finished.add(node);
    if (node === goal) {
      break;
    }
    for (const edge of graph.edgesFrom.get(node) || []) {
      if (finished.has(edge.to) || !canUse(edge.to)) {
        continue;
      }
      const newCost = cost + edge.length + (lengthOnly ? 0 : glareWeight * bestSide(edge, glareWeight).glareLength);
      if (newCost < (costTo.get(edge.to) ?? Infinity)) {
        costTo.set(edge.to, newCost);
        cameFrom.set(edge.to, [node, edge]);
        queue.push([newCost, edge.to]);
      }
    }
  }
  return cameFrom;
}

// ゴールから cameFrom をさかのぼって、通った線を出発点から順に並べ、長さを合計する
function traceBack(cameFrom, start, goal, glareWeight) {
  const steps = [];
  let length = 0;
  let glareLength = 0;
  for (let node = goal; cameFrom.has(node); ) {
    const [previous, edge] = cameFrom.get(node);
    const choice = bestSide(edge, glareWeight);
    length += edge.length;
    glareLength += choice.glareLength;
    steps.push({ edge, choice });
    node = previous;
  }
  steps.reverse();
  const found = goal === start || cameFrom.has(goal);
  return { length, glareLength, steps, found };
}

// 長さ maxLength 以内の道が通るかもしれない点だけを選ぶ
// 「出発点からのまっすぐな距離 + 目的地までのまっすぐな距離」が maxLength を超える点は、どう歩いても超える
function makeReachCheck(graph, start, goal, maxLength) {
  if (maxLength === Infinity) {
    return () => true;
  }
  const positionOf = (id) => {
    const { lat, lon } = graph.nodes.get(id);
    return toXY(lat, lon);
  };
  const [startX, startY] = positionOf(start);
  const [goalX, goalY] = positionOf(goal);
  return (id) => {
    const [x, y] = positionOf(id);
    return Math.hypot(x - startX, y - startY) + Math.hypot(x - goalX, y - goalY) <= maxLength;
  };
}

// 道を 1 本探す
//   maxLength を書くと、それより長い道でしか通らない点を見ない（速くするため）
// 返すもの: {length, glareLength, steps, found, points, states}
function findRoute(graph, start, goal, { glareWeight, maxLength = Infinity }) {
  const cameFrom = searchCheapest(graph, start, goal, glareWeight, makeReachCheck(graph, start, goal, maxLength));
  const route = traceBack(cameFrom, start, goal, glareWeight);
  return { ...route, ...routePoints(graph, route.steps) };
}

// 地図用: 歩く位置の点を順に並べ、点ごとに状態を付ける（0 = 日かげ、1 = まぶしくない日なた、2 = まぶしい）
function routePoints(graph, steps) {
  const points = [];
  const states = [];
  for (const { edge, choice } of steps) {
    const samples = graph.chains[edge.chainIndex].samples;
    const inWalkingOrder = edge.reversed ? [...samples].reverse() : samples;
    for (const sample of inWalkingOrder) {
      const side = sample.sides[choice.sideIndex];
      points.push(side.latLon.map((value) => Number(value.toFixed(6))));
      const bearing = edge.reversed ? reverseBearing(sample.bearing) : sample.bearing;
      if (!side.isLit) {
        states.push(0);
      } else if (graph.isGlaring(bearing)) {
        states.push(2);
      } else {
        states.push(1);
      }
    }
  }
  return { points, states: states.join("") };
}

// ---- 画面の答え: 最短の道と、まぶしくない道の 2 つだけ ----
//
//   short 最短の道（比べる相手）
//   calm  まぶしさが一番少ない道たち（差 15m 以内）の中で、一番短いもの
//         最短の道が十分まぶしくなければ、最短の道がそのまま答えになる
export function pickCalmRoute(graph, start, goal, { maxDetour = 1.2, glareWeights = [0.5, 1, 2, 4, 8, 16, 32, 64] } = {}) {
  const short = findRoute(graph, start, goal, { glareWeight: 0 });
  const maxLength = short.length * maxDetour;
  const candidates = [short];
  for (const glareWeight of glareWeights) {
    const route = findRoute(graph, start, goal, { glareWeight, maxLength });
    if (route.found && route.length <= maxLength) {
      candidates.push(route);
    }
  }
  const leastGlare = Math.min(...candidates.map((route) => route.glareLength));
  const calm = candidates
    .filter((route) => route.glareLength <= leastGlare + 15)
    .sort((a, b) => a.length - b.length)[0];
  return { short, calm };
}
