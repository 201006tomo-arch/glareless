// 手元で画面を見るためのサーバー: ファイルを渡すだけで、計算はしない（計算はブラウザの中。frontend/calc/）
// 使い方（このリポジトリの中で）: node backend/server.js → http://localhost:8765
//
// URL と渡すもの:
//   /data/〇〇        区画ごとのデータ（data/tiles-tokyo。scripts/prepare-*.js で作る）
//   それ以外          frontend/ のファイル（/ で終わるものは index.html）

const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { pipeline } = require("stream");
const { FRONTEND, TILES } = require("./src/paths");

const PORT = 8765;

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function sendError(response, status, message) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify({ error: message }));
}

function sendFile(request, response, file) {
  const type = CONTENT_TYPES[path.extname(file)];
  const isZipped = Boolean(type) && /\bgzip\b/.test(request.headers["accept-encoding"] ?? "");
  const headers = {
    "Content-Type": type || "application/octet-stream",
    // no-store: 直した結果が、ページを読み直すとすぐ出るように（古いものを取っておかせない）
    "Cache-Control": "no-store",
    Vary: "Accept-Encoding",
  };
  if (isZipped) {
    headers["Content-Encoding"] = "gzip"; // 縮めて送る（文字のファイルは 5 分の 1 ほどになる）
  }
  response.writeHead(200, headers);
  const steps = [fs.createReadStream(file), ...(isZipped ? [zlib.createGzip({ level: 5 })] : []), response];
  pipeline(steps, () => {}); // 途中で相手が閉じても、サーバーは止めない
}

// folder の中のファイルを探す。なければ null
function findFile(folder, name) {
  const file = path.join(folder, name);
  const isInside = file.startsWith(folder + path.sep); // "../" で外のファイルを見せないため
  return isInside && fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

function fileFor(urlPath) {
  if (urlPath.startsWith("/data/")) {
    return findFile(TILES, urlPath.slice("/data/".length));
  }
  return findFile(FRONTEND, urlPath.endsWith("/") ? `${urlPath}index.html` : urlPath);
}

function handleRequest(request, response) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    sendError(response, 400, "URL の書き方が違います"); // 変な URL でサーバーごと止まらないように
    return;
  }
  const file = fileFor(urlPath);
  if (file) {
    sendFile(request, response, file);
  } else {
    sendError(response, 404, `ファイルがない: ${urlPath}`);
  }
}

http.createServer(handleRequest).listen(PORT, "127.0.0.1", () => {
  console.log(`http://localhost:${PORT}`);
});
