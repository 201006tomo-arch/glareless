// 道の全体の画面の、下の欄: 目的地・徒歩の時間・着く時刻・まぶしい時間・案内を始めるボタン
// データを受け取って書くだけで、データを取りには行かない

import { clockText, glareText, lengthText } from "./text.js";
import { WALK_SPEED } from "../calc/settings.js";

const byId = (id) => document.getElementById(id);

function showParts({ message, hasAnswer }) {
  byId("message").hidden = !message;
  byId("message").textContent = message ?? "";
  for (const id of ["numbers", "glare-note", "guide-button"]) {
    byId(id).hidden = !hasAnswer;
  }
  byId("guide-problem").hidden = true;
}

// 道を探している間。前の答えが残っていれば、薄くして残す
export function drawWaiting(goalName) {
  byId("goal-name").textContent = goalName;
  byId("sheet").classList.add("waiting");
}

export function drawProblem(goalName, message) {
  byId("goal-name").textContent = goalName;
  byId("sheet").classList.remove("waiting");
  showParts({ message, hasAnswer: false });
}

export function drawAnswer(plan) {
  byId("sheet").classList.remove("waiting");
  showParts({ message: null, hasAnswer: true });
  byId("goal-name").textContent = plan.to.name;
  const { minutes } = plan.calm;
  byId("minutes").textContent = String(Math.max(1, Math.round(minutes)));
  byId("distance").textContent = lengthText(minutes * WALK_SPEED);
  byId("arrival").textContent = clockText(new Date(plan.time).getTime() + minutes * 60 * 1000);

  const { lead, strong, rest } = glareText(plan);
  const word = document.createElement("strong");
  word.textContent = strong;
  byId("glare-note").replaceChildren(lead, word, rest);
}

export function drawButton(isWalking) {
  byId("guide-button").querySelector("span").textContent = isWalking ? "案内に戻る" : "案内を開始";
}

export function drawGuideProblem(message) {
  byId("guide-problem").hidden = !message;
  byId("guide-problem").textContent = message ?? "";
}
