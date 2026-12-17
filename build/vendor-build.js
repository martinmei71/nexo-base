import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const outDir = path.resolve("public", "vendor");
fs.mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [path.resolve("public", "material-entry.js")],
  bundle: true,
  format: "esm",
  target: ["es2020"],
  outfile: path.join(outDir, "material.js"),
  sourcemap: true,
  logLevel: "info"
});

console.log("✅ Vendor Material Web bundlado en public/vendor/material.js");
