// Looks at everything that a push to GitHub would publish: GitHub Pages shows
// the whole repository, not only public/. Run it before every push (npm run
// check). GitHub runs it again, in a copy that only has what was pushed.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";

const website = JSON.parse(
  readFileSync(new URL("./public-files.json", import.meta.url), "utf8"),
);
// What belongs to the project besides the website itself.
const project = [
    ".github/workflows/check.yml",
    ".gitignore",
    ".nojekyll",
    "README.md",
    "Start-MyPaperNotes.command",
    "index.html",
    "lib/gemini.mjs",
    "package.json",
  ],
  code = /^(?:scripts|tests)\/[a-z\d-]+(?:\.test)?\.(?:mjs|js|json)$/,
  // With such a file Google sees whose website this is, also later.
  owner = /^(?:public\/)?google[\da-f]{16}\.html$/;
const secrets = [
  /AIza[\w-]{35}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bgh[a-z]_[A-Za-z\d]{36}/,
];

const git = (...args) =>
  execFileSync("git", ["ls-files", "-z", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  })
    .split("\0")
    .filter(Boolean);
function check() {
  const known = git(),
    // A careless "git add" would take these as well.
    loose = git("--others", "--exclude-standard"),
    gone = new Set(git("--deleted")),
    files = [...known, ...loose].filter((path) => !gone.has(path)),
    wrong = [];
  const permitted = new Set([...website, ...project]);
  for (const path of files) {
    if (!permitted.has(path) && !code.test(path) && !owner.test(path))
      wrong.push("不在發布清單內：" + path);
    else if (!lstatSync(path).isFile()) wrong.push("不是一般檔案：" + path);
    else {
      const text = readFileSync(path, "latin1");
      if (secrets.some((secret) => secret.test(text)))
        wrong.push("檔案裡有疑似金鑰的內容：" + path);
    }
  }
  for (const path of permitted)
    if (!files.includes(path)) wrong.push("缺少檔案：" + path);
  return { count: files.length, loose, wrong };
}

let result;
try {
  result = check();
} catch {
  console.error("無法檢查：請在 git 儲存庫的最上層資料夾執行。");
  process.exit(1);
}
const { count, loose, wrong } = result;
if (wrong.length) {
  console.error("請先處理以下問題，再發布：\n- " + wrong.join("\n- "));
  process.exit(1);
}
console.log(count + " 個檔案都在發布清單內。");
if (loose.length)
  console.log("還沒加入 git 的新檔案：\n- " + loose.join("\n- "));
