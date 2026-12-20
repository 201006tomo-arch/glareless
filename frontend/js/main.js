// 画面の入口: どの画面を出すかと、選んだ場所を覚えておく
//
// 流れ（Figma の試作と同じ）:
//   home 行き先を聞く → search 探す → route 道の全体 → 案内（js/guide/）
//   案内の「全体図」で route に、route の「再検索」で search に戻る
//   出発地は今いる所。分からないときだけ、home で「出発する場所は？」と聞く。route の出発地の名前を押しても変えられる
//
// URL で決められること（発表・動画・確認用）:
//   ?time=2026-12-20T09:30   その時刻で計算する。位置情報は使わず、門前仲町駅から出発する
//   ?from=豊洲駅             出発地を名前で決める。?from=現在地 なら、時刻を決めたときも位置情報を使う
//   ?to=門前仲町駅           行き先も決めて、道の全体から始める
//   ?walk=4                  案内は GPS を使わず、道の上を 4 倍の速さで歩いたことにして進む

import { loadArea, loadGuide, loadRoute, searchPlaces } from "./api.js";
import { startGuide } from "./guide/session.js";
import { createRouteMap } from "./route-map.js";
import { drawAnswer, drawButton, drawGuideProblem, drawProblem, drawWaiting } from "./route-sheet.js";
import { createSearchScreen } from "./search-screen.js";
import { findStartPlace } from "./start-place.js";

const REFRESH_MINUTES = 5; // 現在時刻に合わせて計算し直す間かく
const HERE = "現在地";
const DEMO_START = { name: "門前仲町駅", latLon: [35.6717, 139.7963] };

const urlOptions = new URLSearchParams(location.search);
const fixedTime = urlOptions.get("time");
const walkSpeed = Number(urlOptions.get("walk")) || null;

const byId = (id) => document.getElementById(id);

const places = { from: null, to: null }; // 選んでいる場所 {name, latLon}
let screen = "";       // 今の画面: home・search・route
let cameFrom = "home"; // search に入る前の画面（キャンセルで戻る所）
let plan = null;       // 今の答え（計算できなかったときは null）
let requestNumber = 0; // 何回目の頼みか
let walking = null;    // 案内の途中なら、その係（guide/session.js）
let findingStart = null; // 今いる所を調べている途中なら、その Promise

const routeMap = createRouteMap(byId("route-map"), { onStartTap: () => openSearch("from") });
const search = createSearchScreen({ onPick: setPlace, onCancel: () => showScreen(cameFrom) });

// ---- 画面を切り替える ----

function showScreen(name) {
  screen = name;
  for (const id of ["home", "search", "route"]) {
    byId(id).hidden = id !== name;
  }
}

// 行き先か、出発地を聞く。note = そう聞く理由
function askPlace(role, note = "") {
  byId("question").textContent = role === "to" ? "行きたい場所は？" : "出発する場所は？";
  byId("question-note").textContent = note;
  byId("question-note").hidden = !note;
  byId("open-search").onclick = () => openSearch(role);
  showScreen("home");
}

function openSearch(role) {
  cameFrom = screen;
  showScreen("search");
  search.open(role, { near: places.from?.latLon ?? null });
  if (role === "to") {
    findStart().then(() => search.setNear(places.from?.latLon ?? null));
  }
}

// ---- 出発地 ----

// 出発地が決まっていなければ、今いる所にする。返すもの: 分からなかったときの理由（決まったら null）
function findStart() {
  if (places.from) {
    return Promise.resolve(null);
  }
  findingStart ??= loadArea()
    .then(({ rings }) => findStartPlace(rings))
    .catch((error) => ({ problem: error.message }))
    .then(({ place, problem }) => {
      findingStart = null;
      places.from ??= place ?? null; // 調べている間に、自分で選んでいたら、そのまま
      return places.from ? null : problem;
    });
  return findingStart;
}

// ---- 場所が決まったら、道をもらう ----

function setPlace(role, { name, latLon }) {
  places[role] = { name, latLon };
  if (places.to) {
    update();
  } else {
    askPlace("to"); // 出発地だけ決まった
  }
}

async function update() {
  stopWalking(); // 道が変わるので、前の道の案内は終える
  requestNumber += 1;
  const myNumber = requestNumber;
  if (screen !== "route") { // 前の道を見せない（時刻が進んで計算し直すときは、そのまま残す）
    plan = null;
    routeMap.clear();
    drawProblem(places.to.name, "道を探しています");
    showScreen("route");
  } else {
    drawWaiting(places.to.name);
  }

  const problem = await findStart();
  if (myNumber !== requestNumber) {
    return; // 待っている間に、次の場所が選ばれた
  }
  if (problem) {
    askPlace("from", problem);
    return;
  }
  try {
    const answer = await loadRoute(places.from, places.to, fixedTime);
    if (myNumber !== requestNumber) {
      return;
    }
    plan = answer;
    drawAnswer(plan);
    drawButton(false);
    routeMap.show(plan);
  } catch (error) {
    if (myNumber === requestNumber) {
      plan = null;
      routeMap.clear();
      drawProblem(places.to.name, error.message);
    }
  }
}

// ---- 歩きながら見る案内 ----

function showGuide(isShown) {
  byId("guide-layer").hidden = !isShown;
  byId("app").inert = isShown;
  drawButton(walking !== null);
  if (!isShown) {
    routeMap.showHere(walking?.here() ?? null);
    byId("guide-button").focus({ preventScroll: true });
  }
}

async function startWalking() {
  const button = byId("guide-button");
  drawGuideProblem(null);
  button.disabled = true;
  try {
    const guide = await loadGuide(plan.id);
    byId("guide-layer").hidden = false;
    walking = startGuide({
      box: byId("guide"), plan, guide, speed: walkSpeed, isFixedTime: Boolean(fixedTime),
      onOverview: () => showGuide(false),
      onProblem: failWalking,
    });
    showGuide(true);
  } catch (error) {
    failWalking(error.message);
  } finally {
    button.disabled = false;
  }
}

function stopWalking() {
  if (walking) {
    walking.stop();
    walking = null;
    showGuide(false);
  }
}

function failWalking(message) {
  byId("guide-layer").hidden = true;
  setTimeout(stopWalking); // 始めてすぐに失敗したときも、係ができてから止める
  drawGuideProblem(message);
}

// ---- はじめ ----

// URL の名前を、検索でいちばん上に出る場所にする。見つからなければ null
async function placeInUrl(role) {
  const text = urlOptions.get(role);
  const [found] = text && text !== HERE ? await searchPlaces(text) : [];
  return found ? { name: found.name, latLon: found.latLon } : null;
}

async function start() {
  byId("search-again").onclick = () => openSearch("to");
  byId("guide-button").onclick = () => (walking ? showGuide(true) : startWalking());
  if (urlOptions.has("from") || urlOptions.has("to")) {
    try {
      [places.from, places.to] = await Promise.all([placeInUrl("from"), placeInUrl("to")]);
    } catch (error) {
      askPlace("to", error.message);
      return;
    }
  }
  if (fixedTime && urlOptions.get("from") !== HERE) {
    places.from ??= DEMO_START;
  }
  if (places.to) {
    update();
  } else {
    askPlace("to");
  }

  if (!fixedTime) {
    setInterval(() => {
      if (screen === "route" && plan && !walking) { // 歩いている途中で道を変えない
        update();
      }
    }, REFRESH_MINUTES * 60 * 1000);
  }
}

start();
