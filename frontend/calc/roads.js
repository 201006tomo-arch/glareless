// 道の部品: OpenStreetMap の道（区画ごとのデータ）から、歩ける道・交差点・道の名前を用意する
//
// 使い方:
//   const roads = makeRoads(roadTiles);   // roadTiles = 区画ごとの道のデータ
//   roads.ways          歩ける道の一覧（1 本 = 点の番号の並び）
//   roads.nodes         点の番号 → {lat, lon}
//   roads.isJunction(way, i)          way の i 番目の点は交差点（または道の端）か
//   roads.walkingOffset(way.tags)     道の真ん中から、端の歩く位置までの距離 [m]
//   roads.nearestName(x, y, maxDistance)  近くの名前のある道の名前
//   roads.namesAtNode.get(点の番号)       その点を通る道の名前

import { toXY } from "./geo.js";

// 歩けない道の種類（高速道路）
const NOT_WALKABLE = new Set(["motorway", "motorway_link"]);

function isWalkable(tags) {
  return !(
    NOT_WALKABLE.has(tags.highway) ||
    tags.foot === "no" ||
    tags.access === "private" ||
    tags.access === "no"
  );
}

// 道の種類ごとの「道の半分の幅」[m]。幅のデータがほぼない（5 本だけ）ので、種類から推定した
const HALF_WIDTH = {
  trunk: 9,
  primary: 9,
  primary_link: 5,
  secondary: 7,
  secondary_link: 4,
  tertiary: 5,
  tertiary_link: 4,
  residential: 3,
  unclassified: 3,
  living_street: 3,
  service: 2,
  pedestrian: 3,
};

// 道の真ん中から「端の歩く位置」までの距離 [m]。端から 1m 内側を歩くとする
function walkingOffset(tags) {
  if (tags.footway) {
    return 0; // 歩道・横断歩道は、1 本の線がそのまま歩く場所
  }
  let halfWidth = HALF_WIDTH[tags.highway] || 0;
  if (tags.width) {
    halfWidth = parseFloat(tags.width) / 2 || halfWidth;
  } else if (tags.lanes) {
    halfWidth = Math.max(halfWidth, Number(tags.lanes) * 1.5 + 2); // 車線 1 本 3m として
  }
  return Math.max(0, halfWidth - 1);
}

// 名前のない道を、現地で見分けるための呼び名
const KIND_NAMES = {
  sidewalk: "歩道",
  crossing: "横断歩道",
  footway: "歩行者の道",
  path: "小道",
  steps: "階段",
  pedestrian: "歩行者の道",
  residential: "住宅街の道",
  service: "敷地内・裏の道",
  unclassified: "細い道",
  tertiary: "中くらいの道",
  secondary: "大きな道",
  primary: "幹線道路",
  primary_link: "幹線道路の連絡路",
  secondary_link: "連絡路",
  tertiary_link: "連絡路",
  living_street: "生活道路",
  corridor: "通路",
};

const NAME_BOX_SIZE = 20; // 名前を探しやすくするための箱の大きさ [m]

export function makeRoads(roadTiles) {
  // 区画のファイル = {nodes: [[番号, 緯度, 経度], …], ways: [{id, tags, nodes: [点の番号, …]}, …]}
  // 区画をまたぐ道は両方のファイルにあるので、番号でまとめて 1 本にする
  const nodes = new Map();
  const wayById = new Map();
  for (const tile of roadTiles) {
    for (const [id, lat, lon] of tile.nodes) {
      nodes.set(id, { id, lat, lon });
    }
    for (const way of tile.ways) {
      wayById.set(way.id, way);
    }
  }
  const ways = [...wayById.values()].filter((way) => isWalkable(way.tags)).sort((a, b) => a.id - b.id);

  // 交差点 = 2 本以上の道が通る点、または道の端
  const wayCountAtNode = new Map();
  for (const way of ways) {
    for (const id of new Set(way.nodes)) {
      wayCountAtNode.set(id, (wayCountAtNode.get(id) || 0) + 1);
    }
  }
  function isJunction(way, i) {
    const isEnd = i === 0 || i === way.nodes.length - 1;
    return isEnd || wayCountAtNode.get(way.nodes[i]) > 1;
  }

  // 名前のある道の点を 20m 四方の箱に入れておき、近くの名前をすぐ引けるようにする
  const nameBoxes = new Map(); // "箱の列,箱の行" → [[x, y, 名前], …]
  const boxKey = (boxCol, boxRow) => `${boxCol},${boxRow}`;
  for (const way of ways) {
    if (!way.tags.name) {
      continue;
    }
    for (const id of way.nodes) {
      const node = nodes.get(id);
      if (!node) {
        continue;
      }
      const [x, y] = toXY(node.lat, node.lon);
      const key = boxKey(Math.floor(x / NAME_BOX_SIZE), Math.floor(y / NAME_BOX_SIZE));
      if (!nameBoxes.has(key)) {
        nameBoxes.set(key, []);
      }
      nameBoxes.get(key).push([x, y, way.tags.name]);
    }
  }

  // (x, y) から maxDistance m 以内で一番近い、名前のある道の名前（exclude の名前は除く）。なければ null
  function nearestName(x, y, maxDistance, exclude) {
    let bestName = null;
    let bestDistance = maxDistance;
    const centerCol = Math.floor(x / NAME_BOX_SIZE);
    const centerRow = Math.floor(y / NAME_BOX_SIZE);
    // まわり 5×5 個の箱（±40m）を見る
    for (let i = -2; i <= 2; i++) {
      for (let j = -2; j <= 2; j++) {
        for (const [pointX, pointY, name] of nameBoxes.get(boxKey(centerCol + i, centerRow + j)) || []) {
          const distance = Math.hypot(pointX - x, pointY - y);
          if (distance < bestDistance && name !== exclude) {
            bestDistance = distance;
            bestName = name;
          }
        }
      }
    }
    return bestName;
  }

  // 点ごとに、そこを通る名前のある道（区間の始まりの目印にする）
  const namesAtNode = new Map(); // 点の番号 → Set(名前)
  for (const way of ways) {
    if (!way.tags.name) {
      continue;
    }
    for (const id of way.nodes) {
      if (!namesAtNode.has(id)) {
        namesAtNode.set(id, new Set());
      }
      namesAtNode.get(id).add(way.tags.name);
    }
  }

  return { nodes, ways, isJunction, walkingOffset, nearestName, namesAtNode, KIND_NAMES };
}
