// 曲がり角の案内の言葉を決める（v2 仕様書の「どの角を示すか」）。入力だけで答えが決まり、画面には触らない
//
// 考え方: 確かめていない手掛かりは使わない。1 回に見せる手掛かりは 1 つだけ。文と地図は、同じ答えから作る
//
// situation（今の状況）:
//   position          "matched" = 道の上のどこにいるか確か。ほかは不確か
//   turn              "right" か "left"
//   meters            角までの、道に沿った残り [m]
//   cues              この角で使えるかもしれない目印 [{id, type, lead, atTurn, visible, unique, current, side, before}, …]
//   complex           出口を選ぶのに注意が要る分かれ道か（branchConfirmed・branchText は、出口を確かめたとき）
//   deadEndConfirmed  正面へ進めないことを確かめたか
//   branchesVerified  手前の角の数を確かめたか（cornersRemaining = 目的の角を入れて残り何本か）
//   onlyTurnSide      数える道が、曲がる側だけにあるか　　bothInView  2 本とも画面に入るか
//
// 返すもの: {kind, lead: 前半の文, action: 動作, text: 全文, そのほか地図の描き方}

const BRANCH_TEXTS = ["斜め右へ", "斜め左へ", "右へ", "左へ"];
const CUE_TYPES = ["landmark", "sign", "signal"];

function makeCue(kind, lead, action, extra = {}) {
  return { kind, lead, action, text: lead + action, ...extra };
}

// 使ってよい目印: 4 つの条件が全部「はい」と確かめてあるもの（書いていないものは使わない）
function isUsable(cue) {
  return cue.atTurn === true && cue.visible === true && cue.unique === true && cue.current === true &&
    Boolean(cue.id && cue.lead) && CUE_TYPES.includes(cue.type);
}

// 小さいほど先に選ぶ: 曲がる側にあるもの、次に手前にあるもの
function cueOrder(cue, turn) {
  return (cue.side === turn ? 0 : 2) + (cue.before ? 0 : 1);
}

export function chooseCue(situation) {
  const { position, turn, meters, cues = [] } = situation;
  const lost = makeCue("check", "現在地を", "地図で確認", { hideDistance: true, showArea: true });
  if (position !== "matched" || !["left", "right"].includes(turn)) {
    return lost;
  }
  if (!Number.isFinite(meters) || meters <= 0) {
    return lost;
  }
  const action = turn === "right" ? "右へ" : "左へ";

  if (situation.complex === true) {
    const { branchConfirmed, branchText } = situation;
    const isExitKnown = branchConfirmed === true && BRANCH_TEXTS.includes(branchText) && branchText.endsWith(action);
    return isExitKnown ? makeCue("fork", "分岐を", branchText, { showBranches: true }) : lost;
  }

  const [best] = cues.filter(isUsable).sort((a, b) => cueOrder(a, turn) - cueOrder(b, turn));
  if (best) {
    return makeCue(best.type, best.lead, action, { mark: best.id });
  }
  if (situation.deadEndConfirmed === true) {
    return makeCue("end", "突き当たりを", action);
  }
  if (situation.branchesVerified === true && situation.cornersRemaining === 2 &&
      situation.onlyTurnSide === true && situation.bothInView === true) {
    return makeCue("second", "２つ目の角を", action, { showNumbers: true });
  }
  if (situation.branchesVerified === true && situation.cornersRemaining === 1) {
    return makeCue("next", "次の角を", action);
  }
  return makeCue("map", "この先を", action, { showBranches: true, approximate: true });
}

// 左右に曲がる以外の案内（曲がり角の判定より先に分ける）
export const STRAIGHT = makeCue("straight", "このまま", "まっすぐ");
export const ARRIVED = makeCue("arrived", "目的地に", "着きました", { hideDistance: true });
export const TURN_BACK = makeCue("back", "この先で", "折り返す", { approximate: true });
