import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Keep browser startup and admin loading motion identical to the Flutter N.
const root = new URL("../../", import.meta.url);
const dart = readFileSync(new URL("agent-mobile/lib/shared/npay_loader.dart", root), "utf8");
const pieces = [...dart.split("static final pieces = [")[1].split("// Each column")[0]
  .matchAll(/Path\(\)([\s\S]*?)\.\.close\(\)/g)].map(([, code]) =>
  [...code.matchAll(/\.\.(moveTo|lineTo)\(([^)]+)\)/g)]
    .map(([, method, xy]) => `${method === "moveTo" ? "M" : "L"}${xy}`).join(" ") + " Z");
const stops = dart.split("static const stops = [")[1].split("];")[0]
  .split(",").map(s => Number(s.trim())).filter(n => n > 0);
const offsets = Object.fromEntries([...dart.matchAll(/static const (\w+) = Offset\(([-\d]+), ([-\d]+)\)/g)]
  .map(([, name, x, y]) => [name, `${x}px, ${y}px`]));
const tracks = [...dart.split("static const tracks = [")[1].split("];")[0]
  .matchAll(/\[([^\[\]]+)\]/g)]
  .map(([, track]) => track.split(",").map(s => s.trim()).filter(Boolean));
if (pieces.length !== 9 || tracks.length !== 9 || stops.length !== 12) throw Error("Unexpected loader geometry");
const styles = tracks.map((track, i) => `@keyframes n${i}{0%,100%{transform:translate(0,0)}${track.map((key, j) => `${stops[j] * 100}%{transform:translate(${offsets[key]})}`).join("")}}.p${i}{animation:n${i} 4s ease infinite}`).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><!-- Nawsome / Uiverse blue-dragon-70, MIT; Npay monogram -->
<style>path{fill:#174e3d}${styles}@media(prefers-reduced-motion:reduce){path{animation:none!important}}</style>
${pieces.map((d, i) => `<path class="p${i}" d="${d}"/>`).join("\n")}</svg>\n`;
for (const path of ["master-admin/public/branding/npay-loader.svg", "agent-mobile/web/npay-loader.svg"]) {
  writeFileSync(fileURLToPath(new URL(path, root)), svg);
}
