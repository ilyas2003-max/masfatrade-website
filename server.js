/* MASFA Trading local server. No packages needed, just Node.js 18 or newer.
   Serves the site and saves admin changes into data.js and images/ in this folder. */
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = __dirname, PORT = 3000;
const IMG = path.join(ROOT, "images");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon" };

const send = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
const body = req => new Promise((ok, fail) => {
  const chunks = []; let size = 0;
  req.on("data", c => { size += c.length; if (size > 80e6) { fail(new Error("Request too large")); req.destroy(); } else chunks.push(c); });
  req.on("end", () => { try { ok(JSON.parse(Buffer.concat(chunks).toString() || "{}")); } catch { fail(new Error("Bad JSON")); } });
});

/* Turn uploaded data: images into real files in images/ so data.js stays small. */
function storeImages(products) {
  fs.mkdirSync(IMG, { recursive: true });
  for (const p of products) {
    p.images = (p.images || []).map(f => {
      const m = /^data:image\/(\w+);base64,(.+)$/.exec(f);
      if (!m) return path.basename(f);
      const buf = Buffer.from(m[2], "base64");
      const ext = m[1] === "jpeg" ? "jpg" : m[1];
      const name = (p.id || "p").replace(/[^\w-]/g, "") + "-" + crypto.createHash("sha1").update(buf).digest("hex").slice(0, 8) + "." + ext;
      fs.writeFileSync(path.join(IMG, name), buf);
      return name;
    });
  }
}
function removeUnusedImages(products) {
  const used = new Set(products.flatMap(p => p.images || []));
  for (const f of fs.existsSync(IMG) ? fs.readdirSync(IMG) : []) if (!used.has(f) && /^(p\d+|[\w-]+)-[0-9a-f]{8}\.\w+$/.test(f)) fs.unlinkSync(path.join(IMG, f));
}

function save(data) {
  if (!data || !Array.isArray(data.products)) throw new Error("Invalid data");
  data.savedAt = Date.now();
  storeImages(data.products);
  const text = "/* Product data. Edit with admin.html */\nwindow.CATALOGUE = " + JSON.stringify(data, null, 1) + ";\n";
  const tmp = path.join(ROOT, "data.js.tmp");
  if (fs.existsSync(path.join(ROOT, "data.js"))) fs.copyFileSync(path.join(ROOT, "data.js"), path.join(ROOT, "data.backup.js"));
  fs.writeFileSync(tmp, text); fs.renameSync(tmp, path.join(ROOT, "data.js"));
  removeUnusedImages(data.products);
  return data;
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      if (req.headers["x-admin"] !== "1" || !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "")) return send(res, 403, { error: "Admin only" });
      const a = url.pathname.slice(5);
      if (a === "save" && req.method === "POST") return send(res, 200, { data: save(await body(req)) });
      return send(res, 404, { error: "Unknown action" });
    }
    let f = decodeURIComponent(url.pathname); if (f === "/") f = "/index.html";
    const file = path.join(ROOT, f);
    if (!file.startsWith(ROOT) || /server\.js/.test(f) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(res);
  } catch (e) { send(res, 400, { error: e.message }); }
}).listen(PORT, "127.0.0.1", () => console.log(`Catalogue: http://localhost:${PORT}/\nAdmin:     http://localhost:${PORT}/admin.html\nPress Ctrl+C to stop.`));
