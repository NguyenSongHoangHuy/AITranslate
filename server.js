import { readCatalog, readFirecrawl, ReaderError } from "./reader.js";
import { filterChapter } from "./extraction.js";
import { extract } from "./story.js";
import { pathToFileURL } from "node:url";
import { createTranslator, translatePart, terms } from "./ai.js";
import { reviewTranslation } from "./review.js";
import { readStory } from "./story.js";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

export function createGeminiClients(env, request = fetch) {
  const key = env.GEMINI_API_KEY?.trim();
  const reviewKey = env.GEMINI_API_KEY_2?.trim() || key;
  const models = (env.GEMINI_MODELS || "").split(",");
  const reviewModel = env.REVIEW_MODEL?.trim();
  const ai = createTranslator({key, models, request});
  const reviewer = reviewKey === key && !reviewModel ? ai : createTranslator({
    key: reviewKey, models: reviewModel ? [reviewModel] : models, request
  });
  return {ai, reviewer};
}
const {ai, reviewer} = createGeminiClients(process.env);

const files = new Map([
  ["/", "index.html"],
  ["/chapter.js", "reader-extension/chapters.js"],
  ["/index.html", "index.html"],
  ["/src/main.js", "src/main.js"],
  ["/src/word.js", "src/word.js"],
  ["/docx.js", "node_modules/docx/dist/index.mjs"],
  ["/src/merge.js", "src/merge.js"],
  ["/fflate.js", "node_modules/fflate/esm/browser.js"],
  ["/src/translate.js", "src/translate.js"],
  ["/src/style.css", "src/style.css"],
]);
const fonts = "node_modules/@fontsource/be-vietnam-pro";
for (const weight of [400, 700]) {
  files.set(`/fonts/${weight}.css`, `${fonts}/${weight}.css`);
  for (const subset of ["latin", "latin-ext", "vietnamese", "extra"]) {
    const name = `files/be-vietnam-pro-${subset}-${weight}-normal.woff2`;
    files.set("/fonts/" + name, fonts + "/" + name);
  }
}
const types = { html: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", woff2: "font/woff2" };
const port = Number(process.env.PORT || 5173);

export function buildServer(aiClient = ai, linkReader = readFirecrawl) {
  return createServer(async (req, res) => {
    if (req.url === "/api/config") return res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify({ enabled: aiClient.enabled }));
    const translating = req.url === "/api/translate";
    const filtering = req.url === "/api/extract";
    const html = req.url === "/api/html";
    const catalog = req.url === "/api/catalog";
    if (catalog || translating || filtering || html || req.url === "/api/story") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      const host = req.headers.host;
      const hostname = host?.split(":")[0].toLowerCase();
      const localHost = ["localhost", "127.0.0.1"].includes(hostname);
      const sameOrigin = localHost ? !req.headers.origin || req.headers.origin === "http://" + host : process.env.VERCEL === "1" && req.headers.origin === "https://" + host;
      if (req.method !== "POST" || req.headers["content-type"] !== "application/json" || !sameOrigin) return res.writeHead(403).end("{}");
      try {
        let body = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (body.length > (html ? 20 * 1024 * 1024 : filtering ? 400000 : translating ? 100000 : 8192)) return res.writeHead(413).end(JSON.stringify({ error: "Nội dung quá dài." }));
        }
        const payload = JSON.parse(body);
        if (catalog) return res.end(JSON.stringify(await readCatalog(payload.url)));
        if (html) {
          const buffer = Buffer.from(payload.html, "utf8");
          if (buffer.length > 3 * 1024 * 1024) throw Error();
          return res.end(JSON.stringify(extract(buffer)));
        }
        if (filtering) {
          const result = await filterChapter(aiClient, payload);
          return res.end(JSON.stringify(result));
        }
        if (translating) {
          const { text } = payload;
          if (typeof text !== "string" || !text.trim() || text.length > 6000) return res.writeHead(400).end(JSON.stringify({ error: "Đoạn văn không hợp lệ." }));
          const existing = payload.translation;
          if (existing !== undefined && (typeof existing !== "string" || !existing.trim() || existing.length>50000))
            return res.writeHead(400).end(JSON.stringify({error:"Bản dịch không hợp lệ."}));
          const result = existing === undefined ? await translatePart(aiClient,text,payload.context)
            : {text:existing,glossary:terms(payload.context?.glossary).slice(-80)};
          if (existing !== undefined) await reviewTranslation(aiClient === ai ? reviewer : aiClient, text, result,
            payload.context);
          if (result.wait) res.writeHead(result.code === "GEMINI_UNAVAILABLE" ? 503 : 429, { "Retry-After": result.wait });
          return res.end(JSON.stringify(result));
        }
        const limit = payload.limit ?? 1;
        if (!Number.isInteger(limit) || limit < 1 || limit > 5) return res.writeHead(400).end(JSON.stringify({ error: "Chọn từ 1 đến 5 chương." }));
        const story = payload.reader === "direct" ? await readStory(payload.url) : await linkReader(payload.url);
        return res.end(JSON.stringify(story));
      } catch (error) {
        if (filtering && ["GEMINI_QUOTA","GEMINI_UNAVAILABLE"].includes(error.cause?.code))
          return res.writeHead(error.cause.code === "GEMINI_UNAVAILABLE" ? 503 : 429,
            {"Retry-After":error.cause.wait}).end(JSON.stringify(error.cause));
        if (error instanceof ReaderError) return res.writeHead(502).end(JSON.stringify({ error: error.message }));
        if (catalog) return res.writeHead(502).end(JSON.stringify({error:"Không tải được mục lục. Hãy thử lại."}));
        if (translating || filtering)
          return res.writeHead(502).end(
            JSON.stringify({
              error: error.constructor === Error ? error.message : "Không thể dịch. Hãy thử lại.",
            }),
          );
        return res.writeHead(400).end(JSON.stringify({ error: "Không đọc được HTML. Nếu trang yêu cầu xác minh, hãy dán văn bản chương vào ô Bản gốc hoặc chọn tệp TXT." }));
      }
    }
    const file = files.get(req.url.split("?")[0]);
    if (!file) return res.writeHead(404).end();
    try {
      const data = await readFile(new URL(file, import.meta.url));
      const mime = types[file.split(".").pop()];
      res.writeHead(200, { "Content-Type": mime === "font/woff2" ? mime : mime + "; charset=utf-8" }).end(data);
    } catch(error) {
      console.error("Static file error:", {
        error: error.message,
      });

      res.writeHead(500).end("Internal Server Error");
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) buildServer().listen(port, "127.0.0.1", () => console.log("http://127.0.0.1:" + port));
