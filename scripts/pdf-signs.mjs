// Makes public/pdf-signs.json, which PDF.js needs to read and draw PDFs that do
// not contain everything about their signs: the character maps for Chinese,
// Japanese and Korean, and the two fonts with symbols. Run it only when PDF.js is
// updated, with the unpacked package pdfjs-dist of the same version:
//   npm pack pdfjs-dist@4.10.38
//   node scripts/pdf-signs.mjs <folder of the package>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [folder] = process.argv.slice(2);
if (!folder) throw Error("Name the folder of the package pdfjs-dist.");
const read = (...path) => readFileSync(join(folder, ...path)),
  { name, version } = JSON.parse(read("package.json"));
for (const part of ["pdf.min.mjs", "pdf.worker.min.mjs"])
  if (!read("build", part).equals(readFileSync("public/" + part)))
    throw Error("The website has another version of " + part + ".");

const packed = (entries) =>
  Object.fromEntries(
    entries.map(([title, bytes]) => [title, bytes.toString("base64")]),
  );
const signs = {
  // PDFs never use the maps for UTF-8 and UTF-32.
  maps: packed(
    readdirSync(join(folder, "cmaps"))
      .filter((file) => file.endsWith(".bcmap") && !/UTF(?:8|32)/.test(file))
      .sort()
      .map((file) => [file.slice(0, -".bcmap".length), read("cmaps", file)]),
  ),
  // All other fonts that a PDF may leave out are on every device.
  fonts: packed(
    ["FoxitDingbats.pfb", "FoxitSymbol.pfb"].map((file) => [
      file,
      read("standard_fonts", file),
    ]),
  ),
};
writeFileSync("public/pdf-signs.json", JSON.stringify(signs) + "\n");

const licence = (...path) =>
  read(...path)
    .toString()
    .trim() + "\n";
writeFileSync(
  "public/pdf-signs-license.txt",
  `pdf-signs.json has the character maps and symbol fonts that PDF.js uses for
PDFs which do not contain everything about their signs. They were taken without
changes from the package ${name} ${version}, https://mozilla.github.io/pdf.js/
The maps for UTF-8 and UTF-32 were left out, because PDFs do not use them.

1. Character maps

${licence("cmaps", "LICENSE")}
2. FoxitDingbats.pfb and FoxitSymbol.pfb

${licence("standard_fonts", "LICENSE_FOXIT")}`,
);
console.log(
  Object.keys(signs.maps).length + " maps and",
  Object.keys(signs.fonts).length + " fonts of " + name + " " + version,
);
