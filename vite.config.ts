import { defineConfig, type Plugin } from "vite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function serveDir(urlPrefix: string, dir: string): Plugin {
  return {
    name: `serve-${urlPrefix.slice(1)}`,
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith(urlPrefix)) return next();

        const rel = decodeURIComponent(req.url.slice(urlPrefix.length));
        const filePath = path.resolve(dir, rel.startsWith("/") ? rel.slice(1) : rel);

        if (!filePath.startsWith(path.resolve(dir))) return next();

        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          return next();
        }

        const ext = path.extname(filePath);
        const types: Record<string, string> = {
          ".mp3": "audio/mpeg",
          ".json": "application/json",
        };
        res.setHeader("Content-Type", types[ext] ?? "application/octet-stream");
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [
    serveDir("/audio", path.resolve(__dirname, "audio")),
    serveDir("/data", path.resolve(__dirname, "data")),
  ],
  server: {
    fs: {
      allow: [path.resolve(__dirname, ".")],
    },
  },
  publicDir: false,
});
