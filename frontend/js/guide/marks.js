// 案内の地図に置く小さな印: 郵便局などの記号・信号・交差点名・番号。[x, y] は画面の座標

const SVG = "http://www.w3.org/2000/svg";

export function svgNode(name, attributes = {}, ...children) {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

const moveTo = ([x, y]) => `translate(${x.toFixed(1)} ${y.toFixed(1)})`;

// mark: confirmed-corners.js の目印 {type, symbol, …}
export function markNode({ type, symbol = "" }, place) {
  const transform = moveTo(place);
  if (type === "signal") {
    const lamps = [-9, 0, 9].map((cx) => svgNode("circle", { cx, r: 3 }));
    return svgNode("g", { class: "gl-signal", transform }, svgNode("rect", { x: -17, y: -8, width: 34, height: 16, rx: 8 }), ...lamps);
  }
  if (type === "sign") {
    const half = symbol.length * 7.5 + 10;
    return svgNode("g", { class: "gl-sign", transform }, svgNode("rect", { x: -half, y: -14, width: half * 2, height: 28, rx: 3 }), svgNode("text", {}, symbol));
  }
  return svgNode("text", { class: "gl-symbol", transform }, symbol);
}

// 角の番号。目的の角は塗り、手前の角は白抜き
export function badgeNode(number, place, isTarget) {
  return svgNode("g", { class: isTarget ? "gl-badge target" : "gl-badge", transform: moveTo(place) },
    svgNode("circle", { r: 13 }), svgNode("text", { y: 0.5 }, String(number)));
}
