// The part of the page that talks to Gemini, without the windows for the reader.
import { readFileSync } from "node:fs";

const src = (name) => readFileSync("public/" + name + ".js", "utf8");
export const clientSource =
  src("outline") +
  "\n" +
  src("evidence") +
  "\n" +
  src("gemini").split(
    "\n// The connection ended or changed without a click here",
  )[0] +
  "\nreturn Gemini";
// A connection lasts for hours. Its timer must not keep a test running.
export const patient = (fn, ms) => {
  const timer = setTimeout(fn, ms);
  timer.unref();
  return timer;
};
