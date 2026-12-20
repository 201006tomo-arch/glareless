// 案内の地図: 進む向きを上、今いる所を下寄り、次の角を真ん中あたりに置き、道と矢じりを重ねる
//
// 使い方: const map = createGuideMap(入れ物, guide);  map.show(instruction, where);
//   guide は calc/corners.js、instruction は situation.js、where は tracker.js の答え
// まぶしさはここでは扱わない（css が線の太さなどを変える）。だから、まぶしさで角の位置や縮尺は変わらない

import { DEGREE, toXY } from "../../calc/geo.js";
import { pointAt, bearingBetween, distanceToSegment, isInside } from "../../calc/corners.js";
import { markNode, badgeNode, svgNode } from "./marks.js";
import { drawTown } from "./town-canvas.js";

// 見た目の調整はここ
const HERE_AT = 0.87;      // 今いる所の高さ（地図の上端 = 0、下端 = 1）
const CORNER_AT = 0.43;    // 次の角の高さ
const CORNER_SIDE = 0.34;  // 道がカーブしているとき、次の角を、画面の真ん中から左右へどこまで離してよいか（幅に対する割合）
const MAX_SCALE = 3.6;     // 1m を何 px まで大きくするか
const MIN_SCALE = 0.6;     // 遠い角でも、これより小さくしない（約 350m より遠い角は、画面の外へ出てもよい）
const AREA_SCALE = 1.5;    // 場所が分からないときの縮尺
const TAIL = 0.4;          // 曲がった先に伸ばす長さ（画面の幅に対する割合）。画面からはみ出すときは短くする
const MIN_TAIL = 42;       // 短くしても、これより短くしない [px]。矢じりの向きが分かる長さ
const CORNER_RADIUS = 14;  // 道の線の角の丸み [px]
const ARROW = 19;          // 矢じりの長さ [px]
const MOVE_SECONDS = 0.35; // 地図が動いて落ち着くまでの目安

// 街並みは描くのに時間がかかるので、画面より広く描いておき、動く間は絵をずらして使う。ずれがこれを超えたら描き直す
const SPARE = 90;          // 画面の外へ余分に描く幅 [px]
const MAX_TURN = 5;        // 向きのずれ [度]
const MAX_ZOOM = 1.12;     // 縮尺のずれ（倍）

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// ---- 地図の置き方 ----

// 返すもの: {at: 中心に置く場所 [x, y], heading: 上にする向き, scale, anchor: at を置く高さ 0〜1}
function viewFor({ line }, { cue, corner, meters }, where, width, height) {
  const total = line.at(-1)[2];
  const at = pointAt(line, where.s);
  const ahead = pointAt(line, Math.min(corner ? corner.s : total, where.s + 60));
  const isClose = Math.hypot(ahead[0] - at[0], ahead[1] - at[1]) < 4;
  const lastBearing = corner ? corner.inBearing : bearingBetween(pointAt(line, total - 5), pointAt(line, total));
  const heading = isClose ? lastBearing : bearingBetween(at, ahead);
  if (cue.showArea) {
    return { at, heading, scale: AREA_SCALE, anchor: 0.55 };
  }
  const target = corner?.at ?? pointAt(line, total);
  const sideways = Math.abs((target[0] - at[0]) * Math.cos(heading * DEGREE) - (target[1] - at[1]) * Math.sin(heading * DEGREE));
  const scale = Math.min((HERE_AT - CORNER_AT) * height / Math.max(1, meters), CORNER_SIDE * width / Math.max(1, sideways));
  return { at, heading, scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)), anchor: HERE_AT };
}

// メートルの平面 → 画面の座標、にする関数を作る
export function makeProject({ at, heading, scale, anchor }, width, height) {
  const [sin, cos] = [Math.sin(heading * DEGREE), Math.cos(heading * DEGREE)];
  return ([x, y]) => {
    const [dx, dy] = [x - at[0], y - at[1]];
    return [width / 2 + (dx * cos - dy * sin) * scale, height * anchor - (dx * sin + dy * cos) * scale];
  };
}

// 向きの差 [度]。近い回り方で、−180〜180
const turnBetween = (from, to) => ((to - from + 540) % 360) - 180;

// now から goal へ、ratio（0〜1）だけ近づける
function blend(now, goal, ratio) {
  const mix = (a, b) => a + (b - a) * ratio;
  return {
    at: [mix(now.at[0], goal.at[0]), mix(now.at[1], goal.at[1])],
    heading: (now.heading + turnBetween(now.heading, goal.heading) * ratio + 360) % 360,
    scale: mix(now.scale, goal.scale),
    anchor: mix(now.anchor, goal.anchor),
  };
}

function isSameView(a, b) {
  return Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) < 0.05 && Math.abs(a.scale - b.scale) < 0.004 &&
    Math.abs(turnBetween(a.heading, b.heading)) < 0.1 && Math.abs(a.anchor - b.anchor) < 0.002;
}

// ---- 道の線と矢じり ----

// 線のうち、s が start〜end の所
function partOfLine(line, start, end) {
  return [pointAt(line, start), ...line.filter(([, , s]) => s > start + 0.1 && s < end - 0.1), pointAt(line, end)];
}

// 見て分からない細かいずれ（tolerance 未満）を取る。いちばん外れた点で 2 つに分けて、くり返す
export function simplify(points, tolerance) {
  let farthest = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const distance = distanceToSegment(points[i], points[0], points.at(-1));
    if (distance > farthest) {
      farthest = distance;
      index = i;
    }
  }
  if (farthest < tolerance) {
    return [points[0], points.at(-1)];
  }
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

const lengthBetween = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// a から b へ向かって distance だけ進んだ点
function towards(a, b, distance) {
  const ratio = distance / (lengthBetween(a, b) || 1);
  return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio];
}

const text = ([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`;

// svg の線の書き方にする（M = 始まり、L = 直線、Q = 角の丸み）
export function routePath(points, hasArrow) {
  let path = `M${text(points[0])}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [before, corner, after] = [points[i - 1], points[i], points[i + 1]];
    const radius = Math.min(CORNER_RADIUS, lengthBetween(before, corner) / 2, lengthBetween(corner, after) / 2);
    path += `L${text(towards(corner, before, radius))}Q${text(corner)} ${text(towards(corner, after, radius))}`;
  }
  const tip = points.at(-1);
  path += `L${text(tip)}`;
  if (hasArrow) { // 矢じりの向きは、最後の線分から
    const back = Math.atan2(points.at(-2)[1] - tip[1], points.at(-2)[0] - tip[0]);
    const wing = (angle) => [tip[0] + Math.cos(back + angle) * ARROW, tip[1] + Math.sin(back + angle) * ARROW];
    path += `M${text(wing(Math.PI / 4))}L${text(tip)}L${text(wing(-Math.PI / 4))}`;
  }
  return path;
}

// ---- どれを残すか ----

function roadsNear(roads, places, distance) {
  const isNear = ({ points }) => places.some((place) =>
    points.some((point, i) => i > 0 && distanceToSegment(place, points[i - 1], point) < distance));
  return roads.filter((road) => road.kind !== "sidewalk" && isNear(road));
}

// 道どうしがつながる所: [{at, arms: [{next: その道の次の点, width}, …]}, …]。つながる道は、同じ点を持っている
function findJunctions(roads) {
  const armsAt = new Map();
  for (const { points, width, kind } of roads) {
    if (kind === "crossing") {
      continue;
    }
    points.forEach((point, i) => {
      const name = point.map((value) => value.toFixed(2)).join();
      const place = armsAt.get(name) ?? { at: point, arms: [] };
      for (const next of [points[i - 1], points[i + 1]]) {
        if (next && lengthBetween(point, next) > 0.1) {
          place.arms.push({ next, width });
        }
      }
      armsAt.set(name, place);
    });
  }
  return [...armsAt.values()].filter(({ arms }) => arms.length > 2);
}

// 案内に要る道と、目印の建物を選ぶ: {keyRoads, strongRoads, junctions, marked}（town-canvas.js に渡す）
function chooseShapes({ line, roads, buildings }, { cue, corner, earlier, mark }, where) {
  const end = corner ? corner.s + 60 : line.at(-1)[2];
  const along = [];
  for (let s = Math.max(0, where.s - 40); s <= Math.min(end, where.s + 400); s += 12) {
    along.push(pointAt(line, s));
  }
  const keyRoads = roadsNear(roads, along, cue.showArea ? 45 : 10);
  if (corner) { // 曲がる角のまわりの横断歩道
    keyRoads.push(...roadsNear(roads, [corner.at], 20).filter((road) => road.kind === "crossing" && !keyRoads.includes(road)));
  }
  // とくに残す道: 突き当たりなら正面の道、分かれ道ならほかの出口、２つ目の角なら手前の似た角
  const places = { end: corner?.at, fork: corner?.at, second: earlier && pointAt(line, earlier) };
  const strongRoads = places[cue.kind] ? roadsNear(keyRoads, [places[cue.kind]], 8) : [];
  const walking = roadsNear(strongRoads, [pointAt(line, (earlier ?? corner?.s ?? 0) - 25)], 4); // 今歩いている道は除く
  const marked = mark?.type === "landmark" ? buildings.find(({ points }) => isInside(points, toXY(...mark.at))) : null;
  return {
    keyRoads: new Set(keyRoads),
    strongRoads: new Set(strongRoads.filter((road) => !walking.includes(road))),
    junctions: findJunctions(keyRoads),
    marked: marked ?? null,
  };
}

// ---- 全体 ----

export function createGuideMap(box, guide) {
  const context = document.createElement("canvas");
  context.className = "gl-context";
  const key = document.createElement("canvas");
  const svg = svgNode("svg", { "aria-hidden": "true" });
  const town = document.createElement("div"); // 街並みの 2 枚。まとめてずらす
  town.className = "gl-town";
  town.style.inset = `-${SPARE}px`;
  town.append(context, key);
  box.append(town, svg);

  let shown = null;  // 今の {instruction, where}
  let view = null;   // 今の置き方（動いている途中のこともある）
  let chosen = null;
  let chosenFor = "";
  let drawn = null;  // 街並みを描いたときの {view, width, height, name}
  let frame = 0;
  let lastTime = 0;
  const total = guide.line.at(-1)[2];

  function draw() {
    const { clientWidth: width, clientHeight: height } = box;
    const project = makeProject(view, width, height);
    placeTown(project, width, height);
    svg.replaceChildren(...routeNodes(project, width), ...cueNodes(project), hereNode(project));
  }

  // 街並みを、今の置き方に合わせる。ずれが小さければ絵をずらすだけ、大きければ描き直す
  function placeTown(project, width, height) {
    const isFresh = drawn && drawn.name === chosenFor && drawn.width === width && drawn.height === height;
    if (isFresh && moveTown(project, width, height)) {
      return;
    }
    const { cue, corner } = shown.instruction;
    const wide = (point) => project(point).map((value) => value + SPARE);
    const strongAbove = cue.kind === "end" ? wide(corner.at)[1] : null;
    drawTown({ context, key }, guide, { width: width + SPARE * 2, height: height + SPARE * 2, scale: view.scale, project: wide }, { ...chosen, strongAbove });
    drawn = { view, width, height, name: chosenFor };
    town.style.transform = "";
  }

  // 描いたときの中心が、今は画面のどこか、を元にずらす。ずらすだけで足りたら true
  function moveTown(project, width, height) {
    const turn = turnBetween(view.heading, drawn.view.heading); // 地図は、進む向きと逆に回る
    const zoom = view.scale / drawn.view.scale;
    const [x, y] = project(drawn.view.at);
    const [fromX, fromY] = [width / 2, height * drawn.view.anchor];
    // 描いてある範囲の外が見えないか: 余分の幅 − 回したときに角が内へ入る分
    const room = SPARE * zoom - Math.hypot(width, height) / 2 * Math.abs(Math.sin(turn * DEGREE)) - height * Math.max(0, 1 - zoom);
    if (Math.abs(turn) > MAX_TURN || Math.max(zoom, 1 / zoom) > MAX_ZOOM || Math.max(Math.abs(x - fromX), Math.abs(y - fromY)) > room) {
      return false;
    }
    town.style.transformOrigin = `${fromX + SPARE}px ${fromY + SPARE}px`;
    town.style.transform = `translate(${x - fromX}px, ${y - fromY}px) rotate(${turn}deg) scale(${zoom})`;
    return true;
  }

  // 曲がった先に伸ばす長さ [m]。矢じりが画面の左右に収まるまで短くする
  function tailLength(project, width, corner) {
    let tail = width * TAIL;
    const isOutside = () => {
      const [x] = project(pointAt(guide.line, Math.min(total, corner.s + tail / view.scale)));
      return x < ARROW || x > width - ARROW;
    };
    while (tail > MIN_TAIL && isOutside()) {
      tail = Math.max(MIN_TAIL, tail - 6);
    }
    return tail / view.scale;
  }

  // 道。白いふちを先に引く
  function routeNodes(project, width) {
    const { instruction: { cue, corner }, where } = shown;
    const start = cue.showArea ? Math.max(0, where.s - 120) : where.s;
    const tail = corner ? tailLength(project, width, corner) : 0;
    const end = Math.min(total, cue.showArea ? where.s + 250 : corner ? corner.s + tail : total);
    const nodes = [];
    if (end - start > 1) {
      const d = routePath(simplify(partOfLine(guide.line, start, end).map(project), 2.5), !cue.showArea && corner !== null);
      nodes.push(svgNode("path", { class: "gl-route-edge", d }), svgNode("path", { class: "gl-route", d }));
    }
    if (end === total) {
      const [cx, cy] = project(pointAt(guide.line, total));
      nodes.push(svgNode("circle", { class: "gl-goal", cx, cy, r: 8 }));
    }
    return nodes;
  }

  // 案内の言葉に使った手掛かりだけを描く
  function cueNodes(project) {
    const { cue, corner, earlier, mark } = shown.instruction;
    if (mark) {
      return [markNode(mark, project(toXY(...mark.at)))];
    }
    if (!cue.showNumbers) {
      return [];
    }
    // 番号は、角から曲がる側の手前へ寄せた、建物の上に置く
    const place = (s) => {
      const [x, y] = project(pointAt(guide.line, s));
      return [x + (corner.turn === "right" ? 46 : -46), y + 38];
    };
    return [badgeNode(1, place(earlier), false), badgeNode(2, place(corner.s), true)];
  }

  function hereNode(project) {
    const { instruction: { cue }, where } = shown;
    const [x, y] = project(pointAt(guide.line, where.s));
    if (cue.showArea) { // どこか決められないので、矢印ではなく「このあたり」の円
      const r = Math.max(26, Math.min(90, (where.accuracy ?? 30) * view.scale));
      return svgNode("circle", { class: "gl-around", cx: x, cy: y, r });
    }
    return svgNode("path", { class: "gl-here", d: "M0-23 13 14 0 7-13 14Z", transform: `translate(${text([x, y])})` });
  }

  const goalView = () => viewFor(guide, shown.instruction, shown.where, box.clientWidth, box.clientHeight);

  // なめらかに動かす: 1 コマごとに、残りの一部だけ近づける
  function step(time) {
    const seconds = (time - lastTime) / 1000; // コマが抜けたときは、その分だけ大きく近づく
    lastTime = time;
    const goal = goalView();
    view = blend(view, goal, 1 - Math.exp(-seconds * 3 / MOVE_SECONDS));
    const isDone = isSameView(view, goal);
    if (isDone) {
      view = goal;
    }
    draw();
    frame = isDone ? 0 : requestAnimationFrame(step);
  }

  function jump() {
    if (!shown || box.clientHeight === 0) {
      return; // まだ何もない、または全体図を見ている
    }
    cancelAnimationFrame(frame);
    frame = 0;
    view = goalView();
    draw();
  }

  new ResizeObserver(jump).observe(box); // 画面の大きさが変わった・全体図から戻った

  function show(instruction, found) {
    const where = { ...found, s: instruction.s };
    shown = { instruction, where };
    const { cue, corner, earlier } = instruction;
    const name = [cue.kind, corner?.s, earlier, corner && !cue.showArea ? "" : Math.round(where.s / 50)].join();
    if (name !== chosenFor) { // 同じ案内のあいだは選び直さない
      chosenFor = name;
      chosen = chooseShapes(guide, instruction, where);
    }
    const isStuck = frame !== 0 && performance.now() - lastTime > 400; // 画面の更新が来ない。文と地図が食い違わないよう、すぐ描く
    if (!view || reducedMotion.matches || document.hidden || isStuck || box.clientHeight === 0) {
      jump();
    } else if (!frame) {
      lastTime = performance.now();
      draw(); // 目印や番号は、動き終わるのを待たずに変える
      frame = requestAnimationFrame(step);
    }
  }

  return { show };
}
