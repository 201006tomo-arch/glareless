// 道の全体の地図: 出発地を下、目的地を上にして、道の全部が入る大きさで描く
//
// 使い方: const map = createRouteMap(入れ物, { onStartTap });
//         map.show(plan);            // plan = loadRoute の答え。道を先に描き、街は読めてから出す
//         map.showHere([x, y]);      // 案内の途中の、今いる所。null なら出発地
//         map.clear();

import { DEGREE, toXY } from "../calc/geo.js";
import { bearingBetween } from "../calc/corners.js";
import { loadMap } from "./api.js";
import { ROUTE_SOURCE } from "./data-source.js";
import { makeProject, routePath, simplify } from "./guide/guide-map.js";
import { svgNode } from "./guide/marks.js";
import { drawTown, drawFarTown } from "./guide/town-canvas.js";

// 見た目の調整はここ
const ROOM = { side: 44, top: 62, bottom: 52 }; // 道のまわりの余白 [px]。上は目的地のピンの分
const MAX_SCALE = 1.5;        // 1m を何 px まで大きくするか（近い所でも、まわりの街が見えるように）
const DETAIL_SCALE = 0.28;    // これより大きく写るときは、案内と同じ描き方（建物の壁まで描く）
const MIN_HOUSE_PX = 2.5;     // 写る大きさがこれより小さい建物は描かない
const GLARING = "2";          // 点の状態: 0 = 日かげ、1 = まぶしくない日なた、2 = まぶしい

// まぶしい点が続く所だけを取り出す: [[点, 点, …], …]
export function glareLines(points, states) {
  const lines = [];
  let line = null;
  points.forEach((point, i) => {
    if (states[i] !== GLARING) {
      line = null;
      return;
    }
    if (!line) {
      line = [];
      lines.push(line);
    }
    line.push(point);
  });
  return lines.filter((part) => part.length > 1);
}

// 道の全部が入る置き方: {at: 中心 [x, y], heading: 上にする向き, scale, anchor}（guide-map.js の makeProject に渡す形）
export function viewOf(points, width, height) {
  const heading = bearingBetween(points[0], points.at(-1));
  const [sin, cos] = [Math.sin(heading * DEGREE), Math.cos(heading * DEGREE)];
  const across = points.map(([x, y]) => x * cos - y * sin); // 右へ何 m
  const along = points.map(([x, y]) => x * sin + y * cos);  // 上へ何 m
  const [left, right, bottom, top] = [Math.min(...across), Math.max(...across), Math.min(...along), Math.max(...along)];
  const scale = Math.min(MAX_SCALE,
    (width - ROOM.side * 2) / Math.max(1, right - left),
    (height - ROOM.top - ROOM.bottom) / Math.max(1, top - bottom));
  const middle = [(left + right) / 2, (bottom + top) / 2 + (ROOM.top - ROOM.bottom) / 2 / scale];
  return { at: [middle[0] * cos + middle[1] * sin, middle[1] * cos - middle[0] * sin], heading, scale, anchor: 0.5 };
}

export function createRouteMap(box, { onStartTap }) {
  const canvases = { context: document.createElement("canvas"), key: document.createElement("canvas") };
  const svg = svgNode("svg", { "aria-hidden": "true" });
  const startLabel = document.createElement("button");
  startLabel.type = "button";
  startLabel.className = "rm-label";
  startLabel.onclick = onStartTap;
  const goalLabel = document.createElement("span");
  goalLabel.className = "rm-label goal";
  const source = document.createElement("p");
  source.className = "rm-source";
  box.append(canvases.context, canvases.key, svg, startLabel, goalLabel, source);

  let plan = null;
  let points = [];       // 道の点（メートル）
  let here = null;
  let townNumber = 0;    // 何回目に頼んだ街か（遅れて届いた古い街を捨てるため）
  let drawnSize = "";

  // ---- 道と印 ----

  function drawRoute() {
    const { clientWidth: width, clientHeight: height } = box;
    const project = makeProject(viewOf(points, width, height), width, height);
    const onScreen = points.map(project);
    const d = routePath(simplify(onScreen, 1), false);
    const glare = glareLines(points, plan.calm.states).map((line) =>
      svgNode("path", { class: "rm-glare", d: routePath(simplify(line.map(project), 1), false) }));
    const start = here ? project(here) : onScreen[0];
    const goal = onScreen.at(-1);
    svg.replaceChildren(
      svgNode("path", { class: "rm-edge", d }), svgNode("path", { class: "rm-route", d }), ...glare,
      pinNode(goal), hereNode(start, directionAt(onScreen, start)),
    );
    startLabel.textContent = here ? "現在地" : plan.from.name;
    startLabel.setAttribute("aria-label", `出発地 ${plan.from.name}。押すと変えられます`);
    goalLabel.textContent = plan.to.name;
    const used = placeLabel(startLabel, start, { gap: 20, up: 0, sides: [1, -1] }, onScreen, []);
    placeLabel(goalLabel, goal, { gap: 24, up: 24, sides: [-1, 1] }, onScreen, [used]);
  }

  // 道の上の place から、20px ほど先への向き [度]（上が 0、時計回り）
  function directionAt(line, place) {
    const distance = ([x, y]) => Math.hypot(x - place[0], y - place[1]);
    const nearest = line.reduce((best, point, i) => (distance(point) < distance(line[best]) ? i : best), 0);
    const next = line.slice(nearest).find((point) => distance(point) > 20) ?? line.at(-1);
    return Math.atan2(next[0] - place[0], place[1] - next[1]) / DEGREE;
  }

  function hereNode([x, y], direction) {
    return svgNode("path", { class: "rm-here", d: "M0-21 12 13 0 7-12 13Z", transform: `translate(${x} ${y}) rotate(${direction})` });
  }

  function pinNode([x, y]) {
    return svgNode("g", { transform: `translate(${x} ${y})` },
      svgNode("path", { class: "rm-pin", d: "M0 2C-5-7-17-14-17-26A17 17 0 0 1 17-26C17-14 5-7 0 2Z" }),
      svgNode("circle", { class: "rm-pin-hole", cy: -26, r: 6.5 }));
  }

  // 印の左右・上下のうち、道やほかの名前にいちばん重ならない所へ名前を置く。返すもの: 置いた四角
  function placeLabel(label, [x, y], { gap, up, sides }, line, taken) {
    const [width, height] = [label.offsetWidth, label.offsetHeight];
    const clamp = (left) => Math.min(box.clientWidth - width - 8, Math.max(8, left));
    const beside = sides.map((side) => ({ left: side > 0 ? x + gap : x - gap - width, top: y - up - height / 2 }));
    const places = [...beside, { left: clamp(x - width / 2), top: y + 20 }, { left: clamp(x - width / 2), top: y - up - 28 - height }];
    const badness = ({ left, top }) => {
      const isOut = left < 4 || left + width > box.clientWidth - 4 || top < 4 || top + height > box.clientHeight - 20;
      const onRoute = denseLine(line).filter(([px, py]) => px > left - 6 && px < left + width + 6 && py > top - 6 && py < top + height + 6).length;
      const onLabel = taken.some((other) => left < other.left + other.width && left + width > other.left && top < other.top + other.height && top + height > other.top);
      return (isOut ? 1000 : 0) + (onLabel ? 500 : 0) + onRoute;
    };
    const best = places.reduce((a, b) => (badness(b) < badness(a) ? b : a));
    const [left, top] = [clamp(best.left), Math.min(box.clientHeight - height - 20, Math.max(4, best.top))];
    label.style.left = `${left}px`;
    label.style.top = `${top}px`;
    return { left, top, width, height };
  }

  // 線の上に 6px ごとの点を打つ
  function denseLine(line) {
    return line.flatMap(([x, y], i) => {
      const [nextX, nextY] = line[i + 1] ?? [x, y];
      const count = Math.max(1, Math.ceil(Math.hypot(nextX - x, nextY - y) / 6));
      return Array.from({ length: count }, (_, k) => [x + (nextX - x) * k / count, y + (nextY - y) * k / count]);
    });
  }

  // ---- 街 ----

  async function drawTownLater() {
    townNumber += 1;
    const myNumber = townNumber;
    box.classList.remove("has-town");
    const { clientWidth: width, clientHeight: height } = box;
    const view = viewOf(points, width, height);
    const frame = { center: view.at, heading: view.heading, halfWidth: width / 2 / view.scale, halfHeight: height / 2 / view.scale };
    let town;
    try {
      town = await loadMap(frame, MIN_HOUSE_PX / view.scale);
    } catch (error) {
      console.error(error); // 街が描けなくても、道は出ている
      return;
    }
    if (myNumber !== townNumber) {
      return;
    }
    const screen = { width, height, scale: view.scale, project: makeProject(view, width, height) };
    if (view.scale >= DETAIL_SCALE) {
      const keyRoads = town.roads.filter(({ kind }) => kind === "road" || kind === "crossing");
      drawTown(canvases, town, screen, { keyRoads: new Set(keyRoads), strongRoads: new Set(), strongAbove: null, junctions: [], marked: null });
    } else {
      drawFarTown(canvases, town, screen);
    }
    box.classList.add("has-town");
  }

  // ---- 外から使う ----

  function redraw() {
    const size = `${box.clientWidth}x${box.clientHeight}`;
    if (!plan || box.clientHeight === 0 || size === drawnSize) {
      return; // まだ道がない、隠れている、または大きさが同じ
    }
    drawnSize = size;
    drawRoute();
    drawTownLater();
  }
  new ResizeObserver(redraw).observe(box);

  function show(newPlan) {
    plan = newPlan;
    points = plan.calm.points.map((latLon) => toXY(...latLon));
    here = null;
    source.innerHTML = ROUTE_SOURCE;
    for (const element of [svg, startLabel, goalLabel, source]) {
      element.style.visibility = "";
    }
    drawnSize = "";
    redraw();
  }

  function showHere(place) {
    here = place;
    if (plan && box.clientHeight > 0) {
      drawRoute();
    }
  }

  function clear() {
    plan = null;
    townNumber += 1;
    box.classList.remove("has-town");
    for (const element of [svg, startLabel, goalLabel, source]) {
      element.style.visibility = "hidden";
    }
  }

  return { show, showHere, clear };
}
