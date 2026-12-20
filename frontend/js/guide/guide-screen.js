// 案内の画面を組み立てて書く: 上から、名前と目的地・距離と 1 文・地図・着く時刻と全体図
//
// 使い方:
//   const screen = createGuideScreen(入れ物, guide, { destination, source: 地図の出典, onOverview });
//   screen.show({ instruction, where, arrival: "8:27", glare: "high" か "normal" });

import { createGuideMap } from "./guide-map.js";

const MARKUP = `
  <header class="gl-header">
    <div class="gl-brand">
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        <path d="M1.2 13.2A9.4 9.4 0 0 1 17.6 4.4Z" fill="#dc4621"/><path d="M2.4 15.6A9.4 9.4 0 0 0 18.8 6.8Z" fill="#0b1934"/>
      </svg>
      <span>Glareless</span>
    </div>
    <p class="gl-destination"></p>
  </header>
  <div class="gl-instruction" role="img">
    <div class="gl-distance"><span class="gl-about">約</span><span class="gl-number"></span><span class="gl-unit"></span></div>
    <p class="gl-copy"><span class="gl-lead"></span><wbr><span class="gl-action"></span></p>
  </div>
  <div class="gl-map"><p class="gl-source"></p></div>
  <footer class="gl-footer">
    <p class="gl-eta"><span class="gl-clock"></span><small>着</small></p>
    <button type="button" class="gl-overview">
      <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
        <path d="M2.5 5.5 9 3l6 2.5L21.5 3v15.5L15 21l-6-2.5L2.5 21ZM9 3v15.5M15 5.5V21"/>
      </svg>全体図
    </button>
  </footer>
  <p class="gl-read" role="status"></p>`;

// 残りの長さ [m] → {number, unit, read: 読み上げる単位}。「約」のときは 10m 刻みにする
export function distanceText(meters, isAbout = false) {
  const rounded = isAbout ? Math.max(10, Math.round(meters / 10) * 10) : Math.max(1, Math.round(meters));
  if (rounded >= 1000) {
    return { number: (rounded / 1000).toFixed(1), unit: "km", read: "キロメートル" };
  }
  return { number: String(rounded), unit: "m", read: "メートル" };
}

export function createGuideScreen(box, guide, { destination, source, onOverview }) {
  box.classList.add("gl-guide");
  box.innerHTML = MARKUP;
  const find = (name) => box.querySelector(`.gl-${name}`);
  find("destination").textContent = destination;
  find("source").innerHTML = source;
  find("overview").onclick = onOverview;
  const map = createGuideMap(find("map"), guide);
  let spoken = "";

  function show({ instruction, where, arrival, glare }) {
    const { cue, meters, corner } = instruction;
    box.dataset.glare = glare;
    box.dataset.cue = cue.kind;
    box.dataset.distance = cue.hideDistance ? "none" : "shown";

    let sentence = cue.text;
    find("distance").hidden = cue.hideDistance === true;
    if (!cue.hideDistance) {
      const { number, unit, read } = distanceText(meters, cue.approximate);
      find("about").hidden = !cue.approximate;
      find("number").textContent = number;
      find("unit").textContent = unit;
      sentence = `${cue.approximate ? "約" : ""}${number}${read}先、${cue.text}`;
    }
    find("lead").textContent = cue.lead;
    find("action").textContent = cue.action;
    find("clock").textContent = arrival;
    find("instruction").setAttribute("aria-label", sentence);

    // 読み上げは、角か動作が変わったときだけ（距離が減るたびには読まない）
    const topic = `${corner?.s} ${cue.text}`;
    if (topic !== spoken) {
      spoken = topic;
      find("read").textContent = sentence;
    }
    map.show(instruction, where);
  }

  return { show };
}
