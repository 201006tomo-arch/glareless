// 東京都「都道の街路樹」CSV から、東京 23 区のあたりの木を取り出し、区画ごとのファイルにする
//
// 使い方（このリポジトリの中で）: node backend/scripts/prepare-trees.js
// 入力: data/trees/tokyo_gairoju.csv（東京都建設局、CC BY。https://catalog.data.metro.tokyo.lg.jp/dataset/t000014d2000000029）
// 出力: data/tiles-tokyo の trees/区画の番号.json
//   [[緯度, 経度, 樹高 m, 枝張 m（なければ 0）, 高木なら 1, 常緑なら 1], …]

const fs = require("fs");
const path = require("path");
const { DATA, TILES } = require("../src/paths");
const { tileAt, tileCode } = require("../../frontend/calc/tiles.js");

// 常緑樹（冬も葉がある木）。街路樹によく使われるものを並べた。ここにない木は落葉樹として扱う
// 名前の一部が合えば常緑（例: 「シラカシ」「ベニバナトキワマンサク」）
const EVERGREEN = [
  "クスノキ", "シラカシ", "アラカシ", "ウバメガシ", "マテバシイ", "スダジイ", "シイ", "ヤマモモ", "クロガネモチ", "タブノキ",
  "モッコク", "ソヨゴ", "キンモクセイ", "モクセイ", "トキワマンサク", "カナメモチ", "ベニカナメ", "レッドロビン", "シャリンバイ",
  "ツツジ", "サツキ", "サザンカ", "ツバキ", "ヒイラギ", "マツ", "ヒマラヤスギ", "イブキ", "カイヅカ", "ユズリハ", "オリーブ",
  "ゲッケイジュ", "トベラ", "マサキ", "イヌツゲ", "ツゲ", "ネズミモチ", "ホルトノキ", "ヤシ", "フェニックス", "ソテツ", "アベリア",
  "ハクチョウゲ", "ヒラドツツジ", "オオムラサキ", "クルメツツジ", "ピラカンサ", "キョウチクトウ", "ナンテン", "アオキ", "ヤツデ",
  "ジンチョウゲ", "ローズマリー", "コニファー", "ヒノキ", "スギ", "イヌマキ", "マキ", "ラカンマキ", "カクレミノ", "シマトネリコ",
  "ハマヒサカキ", "ヒサカキ", "サカキ", "タイサンボク", "ホンコンエンシス", "ヤブツバキ",
  "イスノキ", "サンゴジュ", "モチノキ", "ジョウリョク", "ビワ", "イチゴノキ", "ニオイシュロラン", "コノテガシワ", "ヤドリフカノキ",
];

function isEvergreen(species) {
  return EVERGREEN.some((name) => species.includes(name));
}

// 影の計算に使う範囲（東京 23 区が入る四角。読む側の shade.js が、そのとき要る所だけを使う）
const AREA = { south: 35.5, north: 35.85, west: 139.55, east: 139.95 };

// CSV の文字コード: UTF-8 で読めなければ Shift_JIS（日本の役所の CSV に多い）
function readCsvLines(file) {
  const bytes = fs.readFileSync(file);
  let text = new TextDecoder("utf-8").decode(bytes);
  if (text.includes("�")) {
    text = new TextDecoder("shift_jis").decode(bytes); // � = 読めなかった文字の印
  }
  return text.replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
}

function readTrees(lines) {
  const header = lines[0].split(",");
  const column = (name) => header.findIndex((title) => title.startsWith(name));
  const COLUMNS = {
    species: column("樹種"),
    kind: column("区分"),
    height: column("樹高"),
    crownWidth: column("枝張"),
    ward: column("行政区"),
    lon: column("経度"),
    lat: column("緯度"),
  };

  const trees = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    const lat = Number(cells[COLUMNS.lat]);
    const lon = Number(cells[COLUMNS.lon]);
    const inArea = lat > AREA.south && lat < AREA.north && lon > AREA.west && lon < AREA.east;
    if (!inArea) {
      continue;
    }
    const species = cells[COLUMNS.species] || "";
    const height = parseFloat(cells[COLUMNS.height]);
    const crownWidth = parseFloat(cells[COLUMNS.crownWidth]);
    if (!(height > 0)) {
      continue; // 樹高のない行は使えない
    }
    trees.push({
      species,
      kind: cells[COLUMNS.kind],
      isTall: cells[COLUMNS.kind] === "高木",
      height,
      crownWidth: crownWidth > 0 ? crownWidth : null,
      lat,
      lon,
      ward: cells[COLUMNS.ward],
      evergreen: isEvergreen(species),
    });
  }
  return trees;
}

function writeTiles(trees) {
  const tiles = {};
  for (const tree of trees) {
    const { row, col } = tileAt(tree.lat, tree.lon);
    const code = tileCode(row, col);
    tiles[code] = tiles[code] || [];
    tiles[code].push([tree.lat, tree.lon, tree.height, tree.crownWidth || 0, tree.isTall ? 1 : 0, tree.evergreen ? 1 : 0]);
  }
  const folder = path.join(TILES, "trees");
  fs.mkdirSync(folder, { recursive: true });
  for (const [code, tileTrees] of Object.entries(tiles)) {
    fs.writeFileSync(path.join(folder, `${code}.json`), JSON.stringify(tileTrees));
  }
}

// 数を数えて多い順に並べる: [[値, 数], …]
function countBy(trees, keyOf) {
  const counts = {};
  for (const tree of trees) {
    const key = keyOf(tree);
    counts[key] = (counts[key] || 0) + 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1]);
}

function printSummary(csvRowCount, trees) {
  const list = (entries) => entries.map(([key, count]) => `${key} ${count}`).join("、");
  console.log(`CSV 全体 ${csvRowCount} 本 → 範囲内 ${trees.length} 本`);
  console.log("区:", list(countBy(trees, (t) => t.ward)));
  console.log("区分:", list(countBy(trees, (t) => t.kind)));
  console.log("常緑:", trees.filter((t) => t.evergreen).length, "／ 落葉（常緑の一覧にない）:", trees.filter((t) => !t.evergreen).length);
  console.log("枝張あり:", trees.filter((t) => t.crownWidth).length);
  const tallHeights = trees.filter((t) => t.kind === "高木").map((t) => t.height).sort((a, b) => a - b);
  if (tallHeights.length) {
    const median = tallHeights[tallHeights.length >> 1];
    const ninetyPercent = tallHeights[Math.floor(tallHeights.length * 0.9)];
    console.log(`高木の樹高: 中央 ${median}m、9 割が ${ninetyPercent}m 以下、最大 ${tallHeights[tallHeights.length - 1]}m`);
  }
  console.log("多い樹種（上位 25）:", list(countBy(trees, (t) => `${t.species}${t.evergreen ? "(常)" : ""}`).slice(0, 25)));
}

const lines = readCsvLines(path.join(DATA, "trees/tokyo_gairoju.csv"));
const trees = readTrees(lines);
writeTiles(trees);
printSummary(lines.length - 1, trees);
