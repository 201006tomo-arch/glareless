// 区画のファイルの一覧（tiles.json）を作る。画面が「ない区画」を読みに行かないようにするため
//
// 使い方（このリポジトリの中で）: node backend/scripts/list-tiles.js
//   prepare-buildings.js・prepare-osm.js・prepare-trees.js が全部終わってから動かす
// 出力: data/tiles-tokyo の tiles.json  {bldg: [区画の番号, …], roads: […], trees: […]}

const fs = require("fs");
const path = require("path");
const { TILES } = require("../src/paths");

const EMPTY_SIZES = { bldg: 2, roads: 23, trees: 2 }; // 中身のないファイルの大きさ（[] と {"nodes":[],"ways":[]}）

function listTiles(folder, kind) {
  return fs.readdirSync(path.join(folder, kind))
    .filter((file) => file.endsWith(".json"))
    .filter((file) => fs.statSync(path.join(folder, kind, file)).size > EMPTY_SIZES[kind])
    .map((file) => file.replace(".json", ""));
}

const tiles = Object.fromEntries(Object.keys(EMPTY_SIZES).map((kind) => [kind, listTiles(TILES, kind)]));
fs.writeFileSync(path.join(TILES, "tiles.json"), JSON.stringify(tiles));
console.log(`できた: 建物 ${tiles.bldg.length}、道 ${tiles.roads.length}、木 ${tiles.trees.length} 区画`);
