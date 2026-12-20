// 計算の係: 画面とは別の働き手（Web Worker）の中で、データを読み、道を計算する
// 画面と同じ所で計算すると、終わるまで地図も文字も動かなくなるため、分けている
//
// 画面（api.js）から届くもの: {id, job: "area"・"search"・"route"・"guide"・"map", value}
// 画面へ返すもの:             {id, result} か {id, error: 画面に出す文}

import { makePlanner, PlanError } from "../calc/plan.js";

const DATA_URL = new URL("../data/", import.meta.url);

// データのファイルを読む。ないときは null
async function readJson(name) {
  let response;
  try {
    response = await fetch(new URL(name, DATA_URL));
  } catch {
    throw new PlanError("地図のデータを読めません。ネットのつながりを確かめてください");
  }
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new PlanError("地図のデータを読めません。少し待って、もう一度試してください");
  }
  return response.json();
}

const planner = makePlanner(readJson);

const JOBS = {
  area: () => planner.loadArea(),
  search: (text) => planner.search(text),
  guide: (id) => planner.loadGuide(id),
  map: ({ frame, minSize }) => planner.loadMap(frame, minSize),
  route: ({ from, to, time }) => planner.planRoute(from, to, time),
};

self.onmessage = async ({ data: { id, job, value } }) => {
  try {
    self.postMessage({ id, result: await JOBS[job](value) });
  } catch (error) {
    if (!(error instanceof PlanError)) {
      console.error(error);
    }
    self.postMessage({ id, error: error instanceof PlanError ? error.message : "計算に失敗しました。ページを読み直してください" });
  }
};
