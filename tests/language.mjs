// The scripts expect the texts of the site. Tests see the Chinese version, and get
// the English one with load("en").
import { readFileSync } from "node:fs";
const script = ["english", "language"]
  .map((name) => readFileSync("public/" + name + ".js", "utf8"))
  .join("\n");
export const load = (language = "zh") => {
  const classes = new Set(),
    page = {
      documentElement: {
        classList: {
          add: (name) => classes.add(name),
          remove: (name) => classes.delete(name),
        },
      },
    };
  return {
    ...Function(
      "localStorage",
      "document",
      script + "\nreturn { T, english, englishText }",
    )({ getItem: () => language }, page),
    classes,
    page,
  };
};
const { T, english } = load();
Object.assign(globalThis, { T, english });
