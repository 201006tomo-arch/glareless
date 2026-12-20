// 場所を探す画面: 打つたびに候補を出し、選ばれた場所を知らせる
//
// 使い方:
//   const search = createSearchScreen({ onPick(role, place), onCancel() });
//   search.open("to", { near: 出発地の [緯度, 経度] か null })   // role: "to" = 行き先、"from" = 出発する場所
//   search.setNear(latLon)                                        // 出発地が後から分かったとき（距離を書き足す）

import { toXY } from "../calc/geo.js";
import { searchPlaces } from "./api.js";
import { addressText, lengthText } from "./text.js";

const WAIT_MS = 120; // 打ち終わるのを待つ時間（1 文字ごとに探しに行かないため）
const PLACEHOLDERS = { to: "地名・施設名で検索", from: "出発する場所を検索" };

const byId = (id) => document.getElementById(id);

function distanceBetween(a, b) {
  const [[ax, ay], [bx, by]] = [toXY(...a), toXY(...b)];
  return Math.hypot(ax - bx, ay - by);
}

function makeNode(tag, className, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function createSearchScreen({ onPick, onCancel }) {
  const input = byId("search-input");
  const list = byId("results");
  let role = "to";
  let near = null;
  let options = [];       // 出ている候補: [{element, place}, …]
  let selectedIndex = -1;
  let searchNumber = 0;   // 何回目の検索か（遅れて届いた古い結果を捨てるため）
  let timer = null;

  function makeResult(place, i) {
    const element = makeNode("li", "result");
    element.id = `result-${i}`;
    element.setAttribute("role", "option");
    const icon = makeNode("span", "result-icon");
    icon.innerHTML = '<svg aria-hidden="true"><use href="#icon-pin"/></svg>';
    const text = makeNode("span", "result-text");
    text.append(makeNode("span", "result-name", place.name), makeNode("span", "result-address", addressText(place.ward)));
    element.append(icon, text, makeNode("span", "result-distance"));
    element.onclick = () => onPick(role, place);
    return element;
  }

  // 出発地からの直線の距離
  function writeDistances() {
    for (const { element, place } of options) {
      element.querySelector(".result-distance").textContent = near && role === "to" ? lengthText(distanceBetween(near, place.latLon)) : "";
    }
  }

  function drawList(places, isEmpty) {
    list.classList.remove("by-key");
    options = places.map((place, i) => ({ place, element: makeResult(place, i) }));
    list.replaceChildren(...options.map(({ element }) => element));
    if (isEmpty) {
      list.append(makeNode("li", "no-result", "見つかりません。駅・町・公園などの名前で試してください"));
    }
    input.setAttribute("aria-expanded", String(places.length > 0));
    writeDistances();
    select(places.length > 0 ? 0 : -1);
  }

  function select(index) {
    selectedIndex = index;
    options.forEach(({ element }, i) => element.setAttribute("aria-selected", String(i === index)));
    if (options[index]) {
      input.setAttribute("aria-activedescendant", options[index].element.id);
      options[index].element.scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  async function search() {
    searchNumber += 1;
    const myNumber = searchNumber;
    const text = input.value;
    if (!text.trim()) {
      drawList([], false);
      return;
    }
    const places = await searchPlaces(text).catch(() => []);
    if (myNumber === searchNumber) {
      drawList(places, places.length === 0);
    }
  }

  input.addEventListener("input", () => {
    byId("clear-search").hidden = input.value === "";
    clearTimeout(timer);
    timer = setTimeout(search, WAIT_MS);
  });
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) {
      return; // 漢字に変換している途中の Enter や矢印は、変換のためのもの
    }
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && options.length > 0) {
      event.preventDefault();
      list.classList.add("by-key"); // どれを選んでいるかは、矢印キーを使う人にだけ見せる
      select((selectedIndex + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (event.key === "Enter" && options[selectedIndex]) {
      onPick(role, options[selectedIndex].place);
    } else if (event.key === "Escape") {
      onCancel();
    }
  });
  byId("clear-search").onclick = () => {
    reset();
    input.focus();
  };
  byId("cancel-search").onclick = () => onCancel();

  function reset() {
    clearTimeout(timer);
    searchNumber += 1; // 待っている検索の結果は使わない
    input.value = "";
    byId("clear-search").hidden = true;
    drawList([], false);
  }

  // 画面を出した後に呼ぶ（隠れている欄には、文字を打てるようにできない）
  function open(newRole, options) {
    role = newRole;
    near = options.near;
    input.placeholder = PLACEHOLDERS[role];
    input.setAttribute("aria-label", PLACEHOLDERS[role]);
    reset();
    input.focus();
    searchPlaces("").catch(() => {}); // 場所の一覧を先に読んでおく（最初の検索で待たせないため）
  }

  function setNear(latLon) {
    near = latLon;
    writeDistances();
  }

  return { open, setNear };
}
