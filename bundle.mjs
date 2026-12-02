import { readFile, writeFile } from "node:fs/promises";

const sources = ["index.html", "style.css", "engine.mjs", "map.mjs", "ui.mjs"];
const [page, style, ...scripts] = await Promise.all(
  sources.map(path => readFile(new URL(path, import.meta.url), "utf8")),
);
const inline = scripts.map(script => script.replace(/^import .*;\n/gm, "").replace(/^export /gm, "")).join("\n");
const portable = page
  .replace('<link rel="stylesheet" href="./style.css">', () => `<style>\n${style}\n</style>`)
  .replace('<script type="module" src="./ui.mjs"></script>', () => `<script type="module">\n${inline}\n</script>`);
await writeFile(new URL("Skyline Switch.html", import.meta.url), portable);
