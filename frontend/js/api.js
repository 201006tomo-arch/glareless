// 計算の係（worker.js）に頼み、答えをもらう。画面が計算と話すのは、このファイルだけ

const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
const waiting = new Map(); // 頼んだ番号 → {resolve, reject}
let lastId = 0;

worker.onmessage = ({ data: { id, result, error } }) => {
  const { resolve, reject } = waiting.get(id);
  waiting.delete(id);
  if (error) {
    reject(new Error(error));
  } else {
    resolve(result);
  }
};

// 計算の係が動き出せなかったとき（古いブラウザなど）
worker.onerror = () => {
  for (const { reject } of waiting.values()) {
    reject(new Error("このブラウザでは計算を始められません。新しい Chrome・Edge・Safari で開いてください"));
  }
  waiting.clear();
};

function ask(job, value) {
  lastId += 1;
  const id = lastId;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, job, value });
  });
}

// 道を計算できる範囲: {rings: [[[緯度, 経度], …], …]}
export function loadArea() {
  return ask("area");
}

// 名前で場所を探す: [{name, kind, ward, latLon}, …]
export function searchPlaces(text) {
  return ask("search", text);
}

// 2 地点の道。from・to: {name, latLon}。time は "2026-12-20T09:30"（日本の時刻）。null なら今の時刻
export function loadRoute(from, to, time) {
  return ask("route", { from, to, time: time ? new Date(`${time}:00+09:00`) : new Date() });
}

// 道の全体を見せる地図の材料: {buildings, roads}。frame = 地図に写る四角、minSize = これより小さい建物は省く [m]
export function loadMap(frame, minSize) {
  return ask("map", { frame, minSize });
}

// 歩きながら見せる案内の材料。id = loadRoute の答えの id。形は calc/corners.js
export function loadGuide(id) {
  return ask("guide", id);
}
