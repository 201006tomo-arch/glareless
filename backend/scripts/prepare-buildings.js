// 建物のデータ（PLATEAU の CityGML）から「高さと外周」だけを抜き出し、区画ごとの軽いファイルにする
//
// 使い方（このリポジトリの中で）:
//   node backend/scripts/prepare-buildings.js   東京 23 区を、国の配信から 1 つずつ取りながら作る
//       取るもの: PLATEAU 配信サービス（https://docs.plateauview.mlit.go.jp/datasets/citygml/）。元のファイルは残さない
//       途中で止めても、もう一度動かせば続きから
// 出力: data/tiles-tokyo の bldg/区画の番号.json
//   [[高さ m, 緯度, 経度, 緯度, 経度, …], …]   1 棟 = 1 つの並び

const fs = require("fs");
const path = require("path");
const { TILES } = require("../src/paths");

const CATALOG_URL = "https://api.plateauview.mlit.go.jp/datacatalog/citygml/"; // 後ろに市区町村の番号を付ける
const FIRST_WARD = 13101; // 千代田区
const LAST_WARD = 13123;  // 江戸川区
const PARALLEL = 4;       // 同時に取る区画の数（配信に負担をかけすぎないように）
const MAX_TRIES = 4;

// ---- 建物を抜き出す ----

// 1 棟ごとに使うのは 2 つだけ: 高さ（measuredHeight）と、屋根の外周を地面に落とした形（lod0RoofEdge）
function extractBuildings(text) {
  const buildings = [];
  for (const buildingText of text.split("<bldg:Building ").slice(1)) { // 1 つ目は建物の前の部分なので捨てる
    const heightMatch = buildingText.match(/<bldg:measuredHeight[^>]*>([\d.]+)</);
    const outlineMatch = buildingText.match(/<bldg:lod0(?:RoofEdge|FootPrint)>[\s\S]*?<gml:posList>([^<]+)</);
    if (!heightMatch || !outlineMatch) {
      continue;
    }
    // posList は「緯度 経度 標高 緯度 経度 標高 …」と 3 つずつ並んでいる。標高は捨てる
    const numbers = outlineMatch[1].trim().split(/\s+/);
    const building = [Number(heightMatch[1])];
    for (let i = 0; i + 2 < numbers.length; i += 3) {
      building.push(Number(Number(numbers[i]).toFixed(7)), Number(Number(numbers[i + 1]).toFixed(7))); // 7 桁 = 約 1cm
    }
    buildings.push(building);
  }
  return buildings;
}

// ---- どこから読むか: {区画の番号: [文章を返す関数, …]} ----

function addSource(sources, code, read) {
  sources.set(code, [...(sources.get(code) || []), read]);
}

// 区の境の区画は、区ごとに別のファイルになっている。同じ番号のものは後で 1 つにまとめる
async function tokyoSources() {
  const sources = new Map();
  for (let ward = FIRST_WARD; ward <= LAST_WARD; ward++) {
    const { cities } = JSON.parse(await fetchText(CATALOG_URL + ward));
    const city = cities.find((entry) => String(entry.cityCode) === String(ward));
    for (const file of city.files.bldg) {
      addSource(sources, file.code, () => fetchText(file.url));
    }
  }
  return sources;
}

// 失敗したら、少し待ってやり直す
async function fetchText(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`${response.status} ${url}`);
      }
      return await response.text();
    } catch (error) {
      if (attempt === MAX_TRIES) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 3000));
    }
  }
}

// ---- 全体 ----

async function makeTile(folder, code, reads) {
  const buildings = [];
  for (const read of reads) {
    for (const building of extractBuildings(await read())) {
      buildings.push(building);
    }
  }
  // 別の名前で書き終えてから名前を変える（途中で止まった書きかけを「できた」と間違えないため）
  const file = path.join(folder, `${code}.json`);
  fs.writeFileSync(`${file}.part`, JSON.stringify(buildings));
  fs.renameSync(`${file}.part`, file);
  return buildings.length;
}

async function main() {
  const folder = path.join(TILES, "bldg");
  fs.mkdirSync(folder, { recursive: true });
  const sources = await tokyoSources();
  const waiting = [...sources].filter(([code]) => !fs.existsSync(path.join(folder, `${code}.json`)));
  console.log(`区画 ${sources.size}、これから作る ${waiting.length}`);

  let done = 0;
  let count = 0;
  async function work() {
    while (waiting.length > 0) {
      const [code, reads] = waiting.shift();
      const tileCount = await makeTile(folder, code, reads); // 待ってから足す（待つ前の count に足すと、ほかの分が消える）
      count += tileCount;
      done++;
      if (done % 20 === 0) {
        console.log(`${done} 区画、${count} 棟`);
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, work));
  console.log(`できた: ${done} 区画、${count} 棟`);
}

main();
