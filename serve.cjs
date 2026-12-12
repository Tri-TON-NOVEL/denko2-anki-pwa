const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const host = "127.0.0.1";
const port = 8765;
const types = { html:"text/html; charset=utf-8", js:"text/javascript; charset=utf-8",
  css:"text/css; charset=utf-8", webmanifest:"application/manifest+json", png:"image/png", webp:"image/webp" };
http.createServer((req, res) => {
  const name = req.url.split("?")[0].slice(1) || "index.html";
  if (!["GET","HEAD"].includes(req.method) || !/^(?:index\.html|deck\.js|app\.js|sw\.js|style\.css|manifest\.webmanifest|icon-(?:192|512)\.png|cards\/\d+\.webp)$/.test(name)) {
    res.writeHead(404).end();
    return;
  }
  fs.readFile(path.join(__dirname, name), (error, data) => {
    if (error) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "Content-Type": types[name.split(".").pop()] });
    res.end(req.method === "HEAD" ? undefined : data);
  });
}).listen(port,host,() => {
  const url = "http://" + host + ":" + port + "/";
  console.log(url);
  console.log("Keep this window open during the first load.");
  if (process.platform === "win32" && !process.argv.includes("--no-open")) execFile("rundll32.exe", ["url.dll,FileProtocolHandler", url]);
}).on("error", error => {
  console.error(error.message);
  process.exitCode = 1;
});
