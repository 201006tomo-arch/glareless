// 案内の地図の街並みを描く: 白い建築模型のような建物と、道のふち
//
// 2 枚に分けて描く:
//   context（まわり）   建物と、全部の道（薄いふち）。まぶしいときに薄くなる（css/guide.css の --context-opacity）
//   key（判断に要る）   通る道につながる道のふち・横断歩道・目印の建物。薄くしない

// 見た目の調整はここ。建物の影の形は飾りで、実際の日かげではない（どの建物も同じ向き）
const ROOF = "#f8fafc";
const ROOF_EDGE = "#dee5ee";
const WALL_LEFT = [226, 233, 242];  // 左を向いた壁の色
const WALL_FRONT = [207, 218, 231]; // 手前を向いた壁の色
const GROUND_SHADOW = "rgb(209 219 232 / .45)";
const DROP = [-0.62, 0.78];         // 壁と影の落ちる向き（画面の左下）
const FAR_ROAD = "#cfd8e4";         // まわりの道のふち
const ROAD = "#7f8fa6";             // 通る道につながる道のふち
const STRONG_ROAD = "#61728d";      // とくに残す道のふち（突き当たりの正面・手前の似た角・ほかの出口）
const CURB_RADIUS = 4;              // 道の角の丸み [m]
const CROSSING = "#a9bad0";
const MARK_ROOF = "#eaf1f7";        // 目印の建物

// 高さ [m] → 壁の長さ [px]。高い建物が道を隠さないよう、高いほど伸びを抑える
function wallLength(height, scale) {
  return (2 + Math.sqrt(Math.min(height, 60)) * 0.95) * Math.min(1.25, Math.max(0.35, scale / 2.7));
}

// ---- 建物 ----

function addPolygon(pen, points) {
  points.forEach(([x, y], i) => (i === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
  pen.closePath();
}

// 画面の上で時計回りか。壁の外側がどちらかは、向きがそろっていないと分からない
function isClockwise(points) {
  let sum = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    sum += points[j][0] * points[i][1] - points[i][0] * points[j][1];
  }
  return sum > 0;
}

// 屋根の辺から左下へ壁を下ろす。見えるのは、外側が左下を向く壁だけ
// 1 枚ずつ塗ると遅いので、壁の向きを WALL_TONES 段の色に分け、同じ色をまとめて塗る
// （全部を 1 つにまとめると、かえって遅い。CHUNK 軒ずつにする）
const WALL_TONES = 5;
const CHUNK = 24;

function inChunks(houses, draw) {
  for (let i = 0; i < houses.length; i += CHUNK) {
    draw(houses.slice(i, i + CHUNK));
  }
}

function drawWalls(pen, houses, scale) {
  const tones = Array.from({ length: WALL_TONES }, () => new Path2D());
  for (const { points, height } of houses) {
    const length = wallLength(height, scale);
    const [dropX, dropY] = [DROP[0] * length, DROP[1] * length];
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, ay] = points[j];
      const [bx, by] = points[i];
      const edge = Math.hypot(bx - ax, by - ay) || 1;
      const [outX, outY] = [(by - ay) / edge, -(bx - ax) / edge]; // 壁の外側の向き
      if (outX * DROP[0] + outY * DROP[1] <= 0.02) {
        continue;
      }
      const front = Math.max(0, outY) ** 2; // 1 = 真っすぐ手前を向く
      addPolygon(tones[Math.round(front * (WALL_TONES - 1))], [[ax, ay], [bx, by], [bx + dropX, by + dropY], [ax + dropX, ay + dropY]]);
    }
  }
  tones.forEach((path, i) => {
    const color = WALL_LEFT.map((value, k) => Math.round(value + (WALL_FRONT[k] - value) * i / (WALL_TONES - 1)));
    pen.fillStyle = `rgb(${color})`;
    pen.fill(path);
  });
}

function drawShadows(pen, houses, scale) {
  const path = new Path2D();
  for (const { points, height } of houses) {
    const length = wallLength(height, scale) * 1.7;
    addPolygon(path, points.map(([x, y]) => [x + DROP[0] * length, y + DROP[1] * length]));
  }
  pen.fillStyle = GROUND_SHADOW;
  pen.fill(path);
}

function roofPath(houses) {
  const path = new Path2D();
  houses.forEach(({ points }) => addPolygon(path, points));
  return path;
}

function drawRoofs(pen, path, fill, stroke) {
  pen.fillStyle = fill;
  pen.fill(path);
  pen.lineJoin = "round";
  pen.lineWidth = 1;
  pen.strokeStyle = stroke;
  pen.stroke(path);
}

// ---- 道 ----

function drawLine(pen, points, width) {
  pen.lineWidth = width;
  pen.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
  pen.stroke();
}

// まわりの道: 白で壁と影を切り、薄いふちを付ける（判断に要る道は白だけ。ふちは drawRoadEdges が描く）
function drawFarRoads(pen, roads, scale, isKey) {
  pen.lineJoin = "round";
  for (const [color, extra, cap] of [[FAR_ROAD, 1.5, "butt"], ["#fff", 0, "round"]]) {
    pen.strokeStyle = color;
    pen.lineCap = cap; // ふちは道の端で開いたままにし、中の白だけを丸くつなぐ
    roads.filter((road) => extra === 0 || !isKey(road)).forEach(({ points, width }) => drawLine(pen, points, Math.max(2, width * scale) + extra));
  }
}

// 道のふちだけを残す: 太い線を引いてから、少し細い線で中をくり抜く（つながる所のふちは自然に消える）
// strongAbove: とくに残すふちは、画面のこの高さより上だけにする（突き当たりの正面だけを濃くする）。null なら全部
function drawRoadEdges(pen, roads, scale, { strongRoads, strongAbove }) {
  pen.lineJoin = "round";
  pen.lineCap = "butt";
  const widthOf = (road) => Math.max(3, road.width * scale);
  pen.strokeStyle = ROAD;
  roads.forEach((road) => drawLine(pen, road.points, widthOf(road) + 2));
  pen.save();
  if (strongAbove !== null) {
    pen.beginPath();
    pen.rect(-1e4, -1e4, 2e4, 1e4 + strongAbove);
    pen.clip();
  }
  pen.strokeStyle = STRONG_ROAD;
  roads.filter((road) => strongRoads.has(road.shape)).forEach((road) => drawLine(pen, road.points, widthOf(road) + 4));
  pen.restore();
  pen.lineCap = "round";
  pen.globalCompositeOperation = "destination-out";
  pen.strokeStyle = "#000";
  roads.forEach((road) => drawLine(pen, road.points, widthOf(road)));
  pen.globalCompositeOperation = "source-over";
}

// 道の角を丸くする。となり合う 2 本の道のふちが交わる所を、丸く削る
// junctions: [{at: 交差点, arms: [{next: その先の点, width}, …]}, …]
function roundCurbs(pen, junctions, project, scale) {
  for (const { at, arms } of junctions) {
    const [x, y] = project(at);
    const sides = arms.map(({ next, width }) => {
      const [nextX, nextY] = project(next);
      return { angle: Math.atan2(nextY - y, nextX - x), half: width * scale / 2 };
    }).sort((a, b) => a.angle - b.angle);
    sides.forEach((a, i) => {
      const b = sides[(i + 1) % sides.length];
      const opening = (b.angle - a.angle + 2 * Math.PI) % (2 * Math.PI); // a から b まで、時計回りに開いた角
      if (opening < 0.6 || opening > 2.6) {
        return; // とても鋭い角と、ほぼまっすぐな所は、そのまま
      }
      // ふちの交わる点: a の時計回り側へ a.half、b の反対側へ b.half だけ離れた 2 本の線の交点
      const along = (b.half + a.half * Math.cos(opening)) / Math.sin(opening);
      const alongB = (a.half + b.half * Math.cos(opening)) / Math.sin(opening);
      const point = (angle, forward, side) => [x + Math.cos(angle) * forward - Math.sin(angle) * side, y + Math.sin(angle) * forward + Math.cos(angle) * side];
      const radius = CURB_RADIUS * scale;
      const [corner, start, end] = [point(a.angle, along, a.half), point(a.angle, along + radius, a.half + 0.5), point(b.angle, alongB + radius, -b.half - 0.5)];
      pen.globalCompositeOperation = "destination-out";
      pen.beginPath();
      pen.moveTo(...start);
      pen.quadraticCurveTo(...corner, ...end);
      pen.lineTo(...point((a.angle + opening / 2), 0, 0));
      pen.fill();
      pen.globalCompositeOperation = "source-over";
      pen.strokeStyle = ROAD;
      pen.lineWidth = 1;
      pen.beginPath();
      pen.moveTo(...start);
      pen.quadraticCurveTo(...corner, ...end);
      pen.stroke();
    });
  }
}

// 横断歩道: 進む向きに並ぶ、しま
function drawCrossings(pen, crossings, scale) {
  const stripe = Math.max(2.5, 0.9 * scale);
  pen.strokeStyle = CROSSING;
  pen.lineCap = "butt";
  pen.setLineDash([stripe, stripe]);
  crossings.forEach(({ points }) => drawLine(pen, points, Math.max(8, 3.6 * scale)));
  pen.setLineDash([]);
}

// ---- 全体 ----

// 形を囲む円 [中心 x, 中心 y, 半径]（メートル）。1 回計算したら覚えておく
const circles = new WeakMap();

function circleOf(shape) {
  let circle = circles.get(shape);
  if (!circle) {
    const xs = shape.points.map(([x]) => x);
    const ys = shape.points.map(([, y]) => y);
    const [left, right, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    circle = [(left + right) / 2, (bottom + top) / 2, Math.hypot(right - left, top - bottom) / 2];
    circles.set(shape, circle);
  }
  return circle;
}

// 画面に入るものだけを、画面の座標にして返す。shape = 元のもの（どれを残すかの照合に使う）
function toScreen(shapes, { width, height, scale, project }) {
  const MARGIN = 30; // 壁と影が画面の外から入ってくる分 [px]
  const result = [];
  for (const shape of shapes) {
    const [x, y, radius] = circleOf(shape);
    const [centerX, centerY] = project([x, y]);
    const reach = radius * scale + MARGIN;
    if (centerX > -reach && centerX < width + reach && centerY > -reach && centerY < height + reach) {
      result.push({ ...shape, points: shape.points.map(project), shape });
    }
  }
  return result;
}

// canvas を、画面の細かさ（スマホは 1px に 2〜3 点）に合わせて用意する
function preparePen(canvas, width, height) {
  const density = window.devicePixelRatio || 1;
  const [w, h] = [Math.round(width * density), Math.round(height * density)];
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const pen = canvas.getContext("2d");
  pen.setTransform(density, 0, 0, density, 0, 0);
  pen.clearRect(0, 0, width, height);
  return pen;
}

// canvases: {context, key}　town: {buildings, roads}
// view: {width, height, scale: 1m は何 px か, project: [x, y] → 画面の座標}
// chosen: {keyRoads: 判断に要る道, strongRoads: とくに残す道（どちらも Set）, junctions: 道の交わる所,
//          strongAbove: とくに残す範囲（drawRoadEdges）, marked: 目印の建物か null}
export function drawTown(canvases, { buildings, roads }, view, { keyRoads, strongRoads, strongAbove, junctions, marked }) {
  const { width, height, scale, project } = view;
  const houses = toScreen(buildings, view);
  for (const house of houses) {
    if (!isClockwise(house.points)) {
      house.points.reverse();
    }
  }
  const ways = toScreen(roads.filter(({ kind }) => kind !== "sidewalk"), view);
  const isKey = ({ shape }) => keyRoads.has(shape);
  const isCrossing = ({ kind }) => kind === "crossing";

  // まわり: 影 → 壁 → 道 → 屋根（屋根は地図どおりの場所なので、最後に描けば重ならない）
  const pen = preparePen(canvases.context, width, height);
  inChunks(houses, (some) => drawShadows(pen, some, scale));
  inChunks(houses, (some) => drawWalls(pen, some, scale));
  drawFarRoads(pen, ways.filter((way) => !isCrossing(way)), scale, isKey);
  inChunks(houses, (some) => drawRoofs(pen, roofPath(some), ROOF, ROOF_EDGE));

  // 判断に要るもの。道の幅は種類からの推定なので、建物に重なるふちは消す（建物の形の方が確か）
  const keyPen = preparePen(canvases.key, width, height);
  drawRoadEdges(keyPen, ways.filter((way) => !isCrossing(way) && isKey(way)), scale, { strongRoads, strongAbove });
  roundCurbs(keyPen, junctions, project, scale);
  keyPen.globalCompositeOperation = "destination-out";
  inChunks(houses, (some) => keyPen.fill(roofPath(some)));
  keyPen.globalCompositeOperation = "source-over";
  drawCrossings(keyPen, ways.filter((way) => isCrossing(way) && isKey(way)), scale);

  const mark = houses.filter(({ shape }) => shape === marked);
  drawWalls(keyPen, mark, scale);
  drawRoofs(keyPen, roofPath(mark), MARK_ROOF, ROAD);
}

// 遠くから見た街（道の全体の地図が広いとき）。壁や影は細かすぎて見えないので、建物の形と道だけにする
const FAR_HOUSE = "#dbe4ef";

export function drawFarTown(canvases, { buildings, roads }, view) {
  const { width, height, scale } = view;
  preparePen(canvases.key, width, height);
  const pen = preparePen(canvases.context, width, height);
  const houses = toScreen(buildings, view);
  pen.fillStyle = FAR_HOUSE;
  inChunks(houses, (some) => pen.fill(roofPath(some)));
  // 広い道ほど目立つように、白で切ってから、細いふちを付ける
  const ways = toScreen(roads.filter(({ kind, width: meters }) => kind === "road" && meters * scale > 0.8), view);
  pen.lineJoin = "round";
  for (const [color, extra, cap] of [[FAR_ROAD, 1.2, "butt"], ["#fff", 0, "round"]]) {
    pen.strokeStyle = color;
    pen.lineCap = cap;
    ways.forEach(({ points, width: meters }) => drawLine(pen, points, Math.max(1.6, meters * scale) + extra));
  }
}
