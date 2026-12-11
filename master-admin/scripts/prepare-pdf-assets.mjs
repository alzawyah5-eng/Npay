import { cp, mkdir, readFile } from "node:fs/promises";

// Serve viewer resources locally so opening a financial document never needs a CDN.
const source = new URL("../node_modules/pdfjs-dist/", import.meta.url);
const { version } = JSON.parse(await readFile(new URL("package.json", source), "utf8"));
const destination = new URL("../public/pdfjs/" + version + "/", import.meta.url);
await mkdir(destination, { recursive: true });
await cp(new URL("build/pdf.worker.min.mjs", source), new URL("pdf.worker.min.mjs", destination));
for (const name of ["cmaps", "standard_fonts", "wasm", "iccs", "LICENSE"]) {
  await cp(new URL(name, source), new URL(name, destination), { recursive: true });
}
