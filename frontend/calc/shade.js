// 影の部品: 建物と木を 1m 四方のマス目に塗り、「この点は日かげか」を調べる
//
// 使い方:
//   const city = makeCity(block, buildingTiles, treeTiles);   // 区画のまとまり（tiles.js）と、その建物・木のデータ
//   const isInShade = makeShadeChecker(city, sun, 1.5);       // その時刻の太陽で、目の高さ 1.5m
//   isInShade(x, y)                                           // → true なら日かげ
// データを読む所はここにない（ブラウザでは plan.js、手元の道具では backend/src/local-data.js が読んで渡す）。

import { DEGREE, toXY } from "./geo.js";
import { blockGrid } from "./tiles.js";

// ---- 1. 建物 ----

// 多角形 corners（[x, y] の並び）の内側のマスに、高さ height を塗る。マス目 grid の外にはみ出した所は塗らない
// しくみ: 横の線（y）ごとに、多角形の辺と交わる x を集め、2 つずつ組にして、その間を塗る
function paintPolygon(heights, grid, corners, height) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const corner of corners) {
    minY = Math.min(minY, corner[1]);
    maxY = Math.max(maxY, corner[1]);
  }
  const firstRow = Math.max(0, Math.floor(minY) - grid.y0);
  const lastRow = Math.min(grid.height - 1, Math.ceil(maxY) - grid.y0);

  for (let row = firstRow; row <= lastRow; row++) {
    const lineY = grid.y0 + row + 0.5; // マスの真ん中の高さで横の線を引く
    const crossings = [];
    // 辺 = corners[i] と 1 つ前の corners[j] を結ぶ線
    for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[j];
      const crossesLine = (ay > lineY) !== (by > lineY);
      if (crossesLine) {
        crossings.push(ax + (lineY - ay) / (by - ay) * (bx - ax));
      }
    }
    crossings.sort((a, b) => a - b);

    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const fromCol = Math.max(0, Math.round(crossings[k]) - grid.x0);
      const toCol = Math.min(grid.width, Math.round(crossings[k + 1]) - grid.x0);
      for (let col = fromCol; col < toCol; col++) {
        const cell = row * grid.width + col;
        if (heights[cell] < height) {
          heights[cell] = height; // 建物が重なったら高い方
        }
      }
    }
  }
}

// 区画のファイルの建物を、マス目に塗る。1 棟 = [高さ, 緯度, 経度, 緯度, 経度, …]
function paintBuildings(heights, grid, buildingTiles) {
  let tallest = 0;
  for (const buildings of buildingTiles) {
    for (const [height, ...numbers] of buildings) {
      const corners = [];
      for (let i = 0; i < numbers.length; i += 2) {
        corners.push(toXY(numbers[i], numbers[i + 1]));
      }
      paintPolygon(heights, grid, corners, height);
      tallest = Math.max(tallest, height);
    }
  }
  return tallest;
}

// ---- 2. 街路樹（東京都「都道の街路樹」。backend/scripts/prepare-trees.js で取り出したもの） ----
//
// 葉の部分（樹冠）を、下が空いた円柱とみなす。マスごとに「葉の下の高さ」と「葉の上の高さ」を塗る。
//   高木: 半径 = 枝張÷2（ないときは 樹高×0.25 を 1〜5m に収める）、高さ = 樹高×0.35（2m 以上）〜樹高
//   中木: 半径 = 枝張÷2（ないときは 0.6m）、高さ = 0.3m〜樹高
// 塗るのは常緑樹だけ（落葉樹は、冬は葉がないとみなす）

// マスに入れる高さは cm の整数にする（m の小数より、使うメモリが半分で済むため。スマホでも動かす）
const CM = 100;
const NO_LEAVES = 65535; // 葉の下の高さの初期値。「ここに葉はない」の印（どの光の線もこれより下を通る）

function treeCrownRadius(tree) {
  if (tree.crownWidth) {
    return tree.crownWidth / 2;
  }
  if (tree.isTall) {
    return Math.min(5, Math.max(1, tree.height * 0.25));
  }
  return 0.6;
}

function treeCrownBottom(tree) {
  if (tree.isTall) {
    return Math.max(2, tree.height * 0.35);
  }
  return 0.3;
}

// 区画のファイルの木を、マス目に塗る。1 本 = [緯度, 経度, 樹高, 枝張（なければ 0）, 高木なら 1, 常緑なら 1]
function paintTrees(treeTop, treeBottom, grid, treeTiles) {
  for (const [lat, lon, height, crownWidth, isTall, isEvergreen] of treeTiles.flat()) {
    if (!isEvergreen) {
      continue;
    }
    const tree = { height, crownWidth, isTall };
    const radius = treeCrownRadius(tree);
    const bottom = Math.round(treeCrownBottom(tree) * CM);
    const top = Math.round(height * CM);
    const [x, y] = toXY(lat, lon);
    const centerX = x - grid.x0;
    const centerY = y - grid.y0;

    // 円を囲む四角の中のマスを 1 つずつ見て、円の中なら塗る
    for (let row = Math.floor(centerY - radius); row <= Math.ceil(centerY + radius); row++) {
      for (let col = Math.floor(centerX - radius); col <= Math.ceil(centerX + radius); col++) {
        const outsideGrid = col < 0 || row < 0 || col >= grid.width || row >= grid.height;
        if (outsideGrid || (col - centerX) ** 2 + (row - centerY) ** 2 > radius * radius) {
          continue;
        }
        const cell = row * grid.width + col;
        treeTop[cell] = Math.max(treeTop[cell], top);
        treeBottom[cell] = Math.min(treeBottom[cell], bottom);
      }
    }
  }
}

// ---- 3. 街を作る ----

// 建物と木をマス目にしたもの（city）を作る
//   block: 区画のまとまり（tiles.js）、buildingTiles・treeTiles: その中の区画ごとのデータ
//   city.grid        マス目の南西の角 (x0, y0) と、マスの数 (width, height)
//   city.heights     建物の高さ [m]（マスの番号 = 行 × width + 列）
//   city.tallest     いちばん高い建物 [m]
//   city.treeTop     葉の上の高さ [cm]（葉がなければ 0）
//   city.treeBottom  葉の下の高さ [cm]（葉がなければ NO_LEAVES）
export function makeCity(block, buildingTiles, treeTiles) {
  const grid = blockGrid(block);
  const cellCount = grid.width * grid.height;
  const heights = new Float32Array(cellCount);
  const tallest = paintBuildings(heights, grid, buildingTiles);
  const treeTop = new Uint16Array(cellCount);
  const treeBottom = new Uint16Array(cellCount).fill(NO_LEAVES);
  paintTrees(treeTop, treeBottom, grid, treeTiles);
  return { grid, heights, tallest, treeTop, treeBottom };
}

// ---- 4. 日かげか ----

// 太陽 sun（{az, alt}）と目の高さ eyeHeight で、「(x, y) は日かげか」を調べる関数を作って返す
// しくみ: 目の高さから太陽の方へ 1m ずつ進む。進むほど光の線は高くなる（目の高さ + 進んだ距離 × tan(太陽の高さ)）。
//         途中で、光の線より高い建物か、光の線の高さにある葉にぶつかったら日かげ。
//         たとえ: 自分の目から太陽に向けて糸を張り、糸が何かに引っかかるかを調べている
export function makeShadeChecker(city, sun, eyeHeight = 1.5) {
  const { x0, y0, width, height } = city.grid;
  const stepX = Math.sin(sun.az * DEGREE); // 1m 進むと東へ stepX m
  const stepY = Math.cos(sun.az * DEGREE); // 1m 進むと北へ stepY m
  const rise = Math.tan(sun.alt * DEGREE); // 1m 進むと光の線が rise m 上がる

  return function isInShade(x, y) {
    if (sun.alt <= 0) {
      return true; // 太陽が沈んでいる
    }
    for (let distance = 0; ; distance += 1) {
      const rayHeight = eyeHeight + distance * rise;
      if (rayHeight > city.tallest) {
        return false; // もうどの建物より高い → 日が当たる
      }
      const col = Math.round(x + distance * stepX) - x0;
      const row = Math.round(y + distance * stepY) - y0;
      if (col < 0 || row < 0 || col >= width || row >= height) {
        return false; // データの外（建物なしとみなす）
      }
      const cell = row * width + col;
      if (city.heights[cell] > rayHeight) {
        return true; // 建物が光をさえぎった
      }
      if (city.treeTop[cell] > rayHeight * CM && city.treeBottom[cell] < rayHeight * CM) {
        return true; // 木の葉が光をさえぎった
      }
    }
  };
}
