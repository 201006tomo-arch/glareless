// 見つけた道を、歩きながら見せる案内の材料にする: 1 本の線・曲がり角・まわりの道と建物
//
// 関数の順:
//   makeGuide（全体）
//     → makeLine（通る区間をつなげて 1 本の線にする。まぶしい所も覚える）
//     → nearShapes（線の近くの道と建物だけを選ぶ）
//     → findCorners（向きが大きく変わる所 = 曲がり角）→ lookAround（突き当たりか、出口が紛らわしいか）
//
// 座標は全部、メートルの平面（geo.js の toXY。x が東、y が北）。s = 出発点からの道に沿った長さ [m]

import { DEGREE, toXY, angleDifference } from "./geo.js";

const NEAR = 170;          // 線からこの距離までの道と建物を渡す [m]
const LOOK = 18;           // 角の前後で、向きを比べる長さ [m]（横断歩道などの小さなずれを、角と間違えないため）
const CORNER_ANGLE = 40;   // これより大きく向きが変わったら曲がり角 [度]
const TURN_BACK_ANGLE = 150; // これより大きければ折り返し [度]
const SAME_CORNER = 20;    // 同じ側へのこれより近い曲がりは、1 つの角とみなす [m]
const JOG_LENGTH = 20;     // 右→左（左→右）がこれより近く、しかも向きがほぼ元に戻るなら、
const JOG_ANGLE = 30;      // ただの横ずれ（歩道の継ぎ目など）とみなし、角にしない [m]・[度]

// ---- 全体 ----

// route: route.js の答え（steps を使う）　buildingTiles: 区画ごとの建物 [[高さ, 緯度, 経度, …], …]
export function makeGuide(route, graph, roads, buildingTiles) {
  const { line, glare, nodes } = makeLine(route, graph);
  const isNear = makeNearCheck(line);
  const roadShapes = nearRoads(roads, isNear);
  const buildings = nearBuildings(buildingTiles, isNear);
  return { line, glare, corners: findCorners(line, nodes, roadShapes, buildings), roads: roadShapes, buildings };
}

// ---- 1 本の線 ----

// 返すもの: line = [[x, y, s], …]、glare = まぶしい所 [[始まりの s, 終わりの s], …]、nodes = [{id, s}, …]（通る交差点）
function makeLine(route, graph) {
  const line = [];
  const glare = [];
  const nodes = [];
  let s = 0;
  for (const { edge, choice } of route.steps) {
    const { chain, reversed } = edge;
    const points = chain.shape.points.map(({ lat, lon }) => toXY(lat, lon));
    const samples = reversed ? [...chain.samples].reverse() : chain.samples;
    if (reversed) {
      points.reverse();
    }
    nodes.push({ id: reversed ? chain.to : chain.from, s });

    let sampleStart = s;
    for (const sample of samples) {
      const bearing = reversed ? (sample.bearing + 180) % 360 : sample.bearing;
      if (sample.sides[choice.sideIndex].isLit && graph.isGlaring(bearing)) {
        addRange(glare, sampleStart, sampleStart + sample.length);
      }
      sampleStart += sample.length;
    }
    for (const [x, y] of points) {
      const last = line.at(-1);
      const step = last ? Math.hypot(x - last[0], y - last[1]) : 0;
      if (!last || step > 0.01) {
        s += step;
        line.push([x, y, s]);
      }
    }
  }
  return { line, glare, nodes };
}

function addRange(ranges, start, end) {
  const last = ranges.at(-1);
  if (last && start - last[1] < 0.5) {
    last[1] = end;
  } else {
    ranges.push([start, end]);
  }
}

// 線の上の、s の所の点
export function pointAt(line, s) {
  let low = 0;
  let high = line.length - 1;
  while (high - low > 1) { // s をはさむ 2 点を、半分ずつ絞って探す
    const middle = (low + high) >> 1;
    if (line[middle][2] <= s) {
      low = middle;
    } else {
      high = middle;
    }
  }
  const [ax, ay, aS] = line[low];
  const [bx, by, bS] = line[high];
  const ratio = Math.min(1, Math.max(0, (s - aS) / (bS - aS || 1)));
  return [ax + (bx - ax) * ratio, ay + (by - ay) * ratio];
}

// a から b への向き [度]（北 = 0、東 = 90）
export function bearingBetween([ax, ay], [bx, by]) {
  return (Math.atan2(bx - ax, by - ay) / DEGREE + 360) % 360;
}

// ---- 近くの道と建物 ----

// 線の近くか、を調べる関数を作る。地面を 50m の箱に分け、線の通る箱のまわりに印を付けておく
function makeNearCheck(line) {
  const BOX = 50;
  const reach = Math.ceil(NEAR / BOX);
  const marked = new Set();
  const total = line.at(-1)[2];
  for (let s = 0; s <= total; s += BOX / 2) {
    const [x, y] = pointAt(line, s).map((value) => Math.floor(value / BOX));
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        marked.add(`${x + i},${y + j}`);
      }
    }
  }
  return (x, y) => marked.has(`${Math.floor(x / BOX)},${Math.floor(y / BOX)}`);
}

// kind: road = 車も通る道、path = 歩行者の道、service = 敷地内の道など、crossing = 横断歩道、sidewalk = 歩道
function roadKind(tags) {
  if (tags.footway === "crossing") {
    return "crossing";
  }
  if (tags.footway === "sidewalk") {
    return "sidewalk";
  }
  if (["footway", "path", "steps", "cycleway", "corridor"].includes(tags.highway)) {
    return "path";
  }
  return tags.highway === "service" ? "service" : "road";
}

// 歩道（sidewalk）は車道の線の横に並ぶだけなので画面には描かないが、正面へ進めるかを見るのに使う
export function nearRoads(roads, isNear) {
  const shapes = [];
  for (const way of roads.ways) {
    const points = way.nodes.map((id) => roads.nodes.get(id)).filter(Boolean).map(({ lat, lon }) => toXY(lat, lon));
    if (points.length > 1 && points.some(([x, y]) => isNear(x, y))) {
      const kind = roadKind(way.tags);
      const width = ["path", "crossing", "sidewalk"].includes(kind) ? 2.5 : 2 * (roads.walkingOffset(way.tags) + 1);
      shapes.push({ kind, width, points });
    }
  }
  return shapes;
}

// minSize: 南北か東西の長さが、どちらもこれより短い建物は省く [m]
export function nearBuildings(buildingTiles, isNear, minSize = 0) {
  const buildings = [];
  for (const [height, ...numbers] of buildingTiles.flat()) {
    const [x, y] = toXY(numbers[0], numbers[1]);
    if (!isNear(x, y)) {
      continue;
    }
    const points = [];
    for (let i = 0; i < numbers.length; i += 2) {
      points.push(toXY(numbers[i], numbers[i + 1]));
    }
    if (minSize === 0 || sizeOf(points) >= minSize) {
      buildings.push({ height, points });
    }
  }
  return buildings;
}

function sizeOf(points) {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

// ---- 曲がり角 ----

// 向きの変わり方 [度]。右へ曲がるなら +、左なら −
function turnAngle(before, after) {
  return ((after - before + 540) % 360) - 180;
}

// 返すもの: [{s, at: [x, y], nodeId, turn: "right"・"left", angle, isTurnBack, inBearing, deadEnd, complex}, …]
function findCorners(line, nodes, roads, buildings) {
  const total = line.at(-1)[2];
  const candidates = [];
  for (const [x, y, s] of line) {
    if (s < 5 || s > total - 5) {
      continue;
    }
    const inBearing = bearingBetween(pointAt(line, Math.max(0, s - LOOK)), [x, y]);
    const outBearing = bearingBetween([x, y], pointAt(line, Math.min(total, s + LOOK)));
    const angle = turnAngle(inBearing, outBearing);
    if (Math.abs(angle) >= CORNER_ANGLE) {
      candidates.push({ s, at: [x, y], angle, inBearing, outBearing });
    }
  }
  // 大きく曲がる所から順に選び、同じ側へのすぐ近くの曲がりは捨てる
  const chosen = [];
  for (const corner of candidates.sort((a, b) => Math.abs(b.angle) - Math.abs(a.angle))) {
    const isSame = (other) => Math.sign(other.angle) === Math.sign(corner.angle) && Math.abs(other.s - corner.s) < SAME_CORNER;
    if (!chosen.some(isSame)) {
      chosen.push(corner);
    }
  }
  return dropJogs(chosen.sort((a, b) => a.s - b.s)).map((corner) => ({
    ...corner,
    turn: corner.angle > 0 ? "right" : "left",
    isTurnBack: Math.abs(corner.angle) >= TURN_BACK_ANGLE,
    nodeId: nodes.find((node) => Math.abs(node.s - corner.s) < 3)?.id ?? null,
    ...lookAround(corner, roads, buildings),
  }));
}

// 続けて反対へ曲がって、向きがほぼ元に戻る 2 つを捨てる
function dropJogs(corners) {
  const kept = [];
  for (const corner of corners) {
    const last = kept.at(-1);
    const isJog = last && corner.s - last.s < JOG_LENGTH && Math.sign(corner.angle) !== Math.sign(last.angle) &&
      angleDifference(last.inBearing, corner.outBearing) < JOG_ANGLE;
    if (isJog) {
      kept.pop();
    } else {
      kept.push(corner);
    }
  }
  return kept;
}

// 角のまわりの地図を見る
//   deadEnd = 正面へ続く道がなく、しかも正面に建物がある（道と建物、別々の 2 つのデータが同じことを言うときだけ）
//     「突き当たり」と誤って言うと、角を通り過ぎてしまう。だから少しでも道が続いていそうなら（斜め前も）、突き当たりとしない
//   complex = 曲がる側に、向きの近い出口が 2 本以上ある
function lookAround({ at, inBearing, angle }, roads, buildings) {
  const [x, y] = at;
  const ahead = (distance) => [x + Math.sin(inBearing * DEGREE) * distance, y + Math.cos(inBearing * DEGREE) * distance];
  const arms = roadArms(at, roads.filter(({ kind }) => kind === "road" || kind === "path"));
  const canGoStraight = roadArms(at, roads).some((arm) => angleDifference(arm, inBearing) < 55) || hasRoadAhead(at, inBearing, roads);
  const distances = [8, 12, 16, 20, 24, 28];
  const hasBuildingAhead = distances.some((distance) => buildings.some(({ points }) => isInside(points, ahead(distance))));

  const sameSide = arms.filter((arm) => {
    const turn = turnAngle(inBearing, arm);
    return Math.sign(turn) === Math.sign(angle) && Math.abs(turn) > 20 && Math.abs(turn) < 160;
  });
  const complex = sameSide.some((a) => sameSide.some((b) => angleDifference(a, b) > 20 && angleDifference(a, b) < 60));
  return { deadEnd: !canGoStraight && hasBuildingAhead, complex };
}

// 角の先の帯（前へ 50m まで、左右へ 18m ずつ）の中に、同じ向きの道があるか。広い交差点の向こうで続く道を見落とさないため
function hasRoadAhead([x, y], bearing, roads) {
  const [sin, cos] = [Math.sin(bearing * DEGREE), Math.cos(bearing * DEGREE)];
  return roads.some(({ points }) => points.some((point, i) => {
    if (i === 0) {
      return false;
    }
    const before = points[i - 1];
    const direction = bearingBetween(before, point);
    const isParallel = Math.min(angleDifference(direction, bearing), angleDifference(direction + 180, bearing)) < 40;
    const steps = Math.ceil(Math.hypot(point[0] - before[0], point[1] - before[1]) / 4);
    return isParallel && Array.from({ length: steps + 1 }, (_, k) => k / steps).some((ratio) => {
      const [dx, dy] = [before[0] + (point[0] - before[0]) * ratio - x, before[1] + (point[1] - before[1]) * ratio - y];
      const forward = dx * sin + dy * cos;
      const side = dx * cos - dy * sin;
      return forward > 8 && forward < 50 && Math.abs(side) < 18;
    });
  }));
}

// 角から出ている道の向きの一覧。角から 15m の円と、角のすぐ近くを通る道が交わる所を見る
function roadArms(at, roads) {
  const RADIUS = 15;
  const arms = [];
  for (const { points } of roads) {
    if (!passesNear(points, at, 9)) {
      continue;
    }
    for (let i = 0; i + 1 < points.length; i++) {
      for (const point of crossCircle(points[i], points[i + 1], at, RADIUS)) {
        const arm = bearingBetween(at, point);
        if (!arms.some((other) => angleDifference(other, arm) < 20)) {
          arms.push(arm);
        }
      }
    }
  }
  return arms;
}

function passesNear(points, [x, y], distance) {
  return points.some((point, i) => i > 0 && distanceToSegment([x, y], points[i - 1], point) < distance);
}

export function distanceToSegment([x, y], [ax, ay], [bx, by]) {
  const lengthSquared = (bx - ax) ** 2 + (by - ay) ** 2;
  const ratio = lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / lengthSquared));
  return Math.hypot(ax + (bx - ax) * ratio - x, ay + (by - ay) * ratio - y);
}

// 線分 a-b と、中心 center・半径 radius の円が交わる点（0〜2 個）。2 次方程式を解く
function crossCircle([ax, ay], [bx, by], [cx, cy], radius) {
  const [dx, dy, fx, fy] = [bx - ax, by - ay, ax - cx, ay - cy];
  const a = dx * dx + dy * dy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const inner = b * b - 4 * a * c;
  if (a === 0 || inner < 0) {
    return [];
  }
  return [-1, 1]
    .map((sign) => (-b + sign * Math.sqrt(inner)) / (2 * a))
    .filter((ratio) => ratio >= 0 && ratio <= 1)
    .map((ratio) => [ax + dx * ratio, ay + dy * ratio]);
}

// 点が多角形の中にあるか（rings.js と同じしくみ。こちらは x, y の順）
export function isInside(points, [x, y]) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[j];
    if ((ay > y) !== (by > y) && x < ax + (y - ay) / (by - ay) * (bx - ax)) {
      inside = !inside;
    }
  }
  return inside;
}
