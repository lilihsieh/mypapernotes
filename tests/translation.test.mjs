import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { serveGemini } from "../lib/gemini.mjs";
import { handle, origin as mac } from "../scripts/local.mjs";
import "./language.mjs";
import { clientSource, patient } from "./client.mjs";

const src = (path) => readFileSync(path, "utf8");
const T = Function(
  src("public/flow.js") + src("public/translation.js") + "\nreturn Translation",
)();
const model = "models/gemini-3.5-flash-lite";
const secret = "33".repeat(32);
const origin = "https://margin.invalid";
// Only the Mac reader's address has a server. Unless a test says otherwise, use that.
globalThis.location = new URL(mac);
const req = (b) =>
  new Request(origin + "/api/gemini", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(b),
  });
const fixture = {
  action: "connect",
  confirmFree: true,
  key: "test_translation_123456789",
};
const mockModel = () => Response.json({ name: model });
const message = (text, finishReason) =>
  "data: " +
  JSON.stringify({
    candidates: [{ content: { parts: [{ text }] }, finishReason }],
  }) +
  "\r\n\r\n";
const headers = { "content-type": "text/event-stream" };
const sse = (text, reason = "STOP") =>
  new Response(message(text, reason), { headers });
function client(outbound) {
  return Function(
    "fetch",
    "sessionStorage",
    "setTimeout",
    clientSource,
  )(
    (_, opts) => {
      const b = JSON.parse(opts.body);
      return serveGemini(
        req(b),
        "test",
        secret,
        b.action === "connect" ? mockModel : outbound,
      );
    },
    null,
    patient,
  );
}
const hooks = { checkpoint() {}, report() {}, async wait() {} };
const signal = () => new AbortController().signal;
const problem = (code) => Object.assign(Error(code), { code });

test("Every selectable target reaches the streaming server with the matching language instruction", async () => {
  const instructions = [];
  const C = client((_, opts) => {
    instructions.push(JSON.parse(opts.body).systemInstruction.parts[0].text);
    return sse("Translated text");
  });
  const s = signal();
  await C.connect(fixture.key, true, s);
  for (const [code, label] of Object.entries(T.languages)) {
    const draft = T.prepare("Original text", null, false, code);
    const result = await T.run(draft, s, { ...hooks, translate: C.translate });
    assert.equal(result, "Translated text");
    const language = code === "zh-TW" ? "台灣繁體中文" : label;
    assert.ok(instructions.at(-1).includes("翻成" + language), code);
    if (code !== "zh-TW") assert.doesNotMatch(instructions.at(-1), /繁體中文/);
  }
  assert.equal(instructions.length, Object.keys(T.languages).length);
  assert.equal(T.language("__proto__"), "zh-TW");
  assert.equal(T.language(null), "zh-TW");
});
test("Resuming a draft never mixes languages, including legacy Chinese drafts", async () => {
  const source = "This is the first sentence in the original English passage.";
  const prior = { source, chunks: [source], outputs: ["先前的譯文"] };
  assert.equal(T.prepare(source, prior, true, "zh-TW"), prior);
  const draft = T.prepare(source, prior, true, "en");
  assert.deepEqual(draft.outputs, []);
  draft.chunks.push("Another sentence.");
  const sent = [];
  const result = await T.run(draft, signal(), {
    ...hooks,
    translate: async (part, signal, progress, language) => {
      sent.push(language);
      if (sent.length === 1) throw problem("BUSY");
      return part;
    },
  });
  assert.deepEqual(sent, ["en", "en", "en"]);
  assert.equal(result, source + " Another sentence.");
  assert.notEqual(T.prepare(source, draft, true, "ja"), draft);
});

test("Long selected passages preserve numbers and non-BMP letters across requests", () => {
  const source =
    "a".repeat(2199) +
    "📚" +
    "Evidence: 19.5% of 25 cases. ".repeat(100) +
    "認知負荷。".repeat(545);
  const { chunks } = T.prepare(source);
  assert.ok(chunks.length >= 3);
  assert.equal(chunks.join("").replace(/\s/g, ""), source.replace(/\s/g, ""));
  assert.ok(chunks.every((c) => c.length <= 2200 && c.isWellFormed()));
});
test("Selection uses a single streaming request. Progress counts contain no unvalidated model text", async () => {
  const calls = [];
  const C = client((url, opts) => {
    calls.push({ url, payload: JSON.parse(opts.body) });
    return new Response(message("注意力") + message("與記憶", "STOP"), {
      headers,
    });
  });
  const s = signal(),
    progress = [];
  await C.connect(fixture.key, true, s);
  const selection = "Attention and memory";
  const result = await T.run(T.prepare(selection), s, {
    ...hooks,
    translate: C.translate,
    report: (event) => progress.push(event),
  });
  assert.equal(result, "注意力與記憶");
  assert.equal(calls.length, 1);
  const instruction = calls[0].payload.systemInstruction.parts[0].text;
  for (const term of [
    "台灣",
    "繁體中文",
    "語序",
    "長句",
    "因果",
    "引文",
    "數字",
    "只輸出譯文",
  ])
    assert.ok(instruction.includes(term));
  assert.match(calls[0].url, /:streamGenerateContent\?alt=sse$/);
  assert.equal(
    JSON.parse(calls[0].payload.contents[0].parts[0].text),
    selection,
  );
  assert.ok(progress.some((p) => p.count === 3));
  assert.ok(!JSON.stringify(progress).includes("注意力"));
});
test("One short retry covers a transient service error. Refused requests never retry or discard earlier segments", async () => {
  for (const code of [
    "QUOTA",
    "KEY",
    "EXPIRED",
    "DENIED",
    "BLOCKED",
    "BAD_REQUEST",
    "BILLING",
    "LOGIN",
    "BUSY",
    "TIMEOUT",
    "GOOGLE_SERVER",
    "NETWORK",
  ]) {
    const draft = T.prepare("One sentence.");
    let n = 0,
      delays = 0;
    const work = T.run(draft, signal(), {
      ...hooks,
      async translate() {
        n++;
        if (n === 1) throw problem(code);
        return "測試。";
      },
      wait: async () => {
        delays++;
      },
    });
    if (["BUSY", "TIMEOUT", "GOOGLE_SERVER", "NETWORK"].includes(code)) {
      assert.equal(await work, "測試。");
      assert.equal(n, 2);
      assert.equal(delays, 1);
    } else {
      await assert.rejects(work, (e) => e.code === code);
      assert.equal(n, 1);
      assert.equal(delays, 0);
      assert.deepEqual(draft.outputs, []);
    }
  }
});
test("A timeout inside a long paragraph reduces segment size and resumes from local progress after reload", async () => {
  const source = "A".repeat(1800) + "\n\n" + "B".repeat(1680);
  const requests = [];
  let snapshot;
  let draft = T.prepare(source);
  const work = {
    ...hooks,
    checkpoint: () => {
      snapshot = JSON.stringify(draft);
    },
    translate: async (part) => {
      requests.push(part);
      if (requests.length === 2 || requests.length === 3)
        throw problem("TIMEOUT");
      return "譯文" + part[0] + part.length;
    },
  };
  await assert.rejects(
    T.run(draft, signal(), work),
    (e) => e.code === "TIMEOUT",
  );
  assert.ok(requests[2].length < requests[1].length);
  draft = T.prepare(source, JSON.parse(snapshot));
  assert.deepEqual(draft.outputs, ["譯文A1800"]);
  const done = await T.run(draft, signal(), work);
  assert.equal(requests.filter((x) => x.startsWith("A")).length, 1);
  assert.equal(requests[3] + requests[4], requests[1]);
  assert.equal(done, draft.outputs.join("\n\n"));
  assert.equal(T.prepare("Different paper", draft).outputs.length, 0);
});
test("A cancelled request cannot commit to the previous paper or start another request", async () => {
  const ctrl = new AbortController(),
    draft = T.prepare("text ".repeat(850));
  let saves = 0;
  await assert.rejects(
    T.run(draft, ctrl.signal, {
      ...hooks,
      translate: async () => {
        ctrl.abort();
        return "已過期";
      },
      checkpoint: () => saves++,
    }),
    (e) => e.name === "AbortError",
  );
  assert.equal(saves, 0);
  assert.equal(draft.outputs.length, 0);
});
test("Blocked, truncated or dropped streams never become a completed translation", async () => {
  for (const [reason, code] of [
    ["SAFETY", "BLOCKED"],
    ["MAX_TOKENS", "TRUNCATED"],
    [undefined, "RESPONSE"],
  ]) {
    const C = client(
      () => new Response(message("不可儲存的半句", reason), { headers }),
    );
    const s = signal();
    await C.connect(fixture.key, true, s);
    await assert.rejects(
      C.translate("test", s),
      (e) => e.code === code && !e.message.includes("不可儲存"),
    );
  }
});
test("A stream can remain productive beyond 70 seconds. Silence times out without returning partial text", async () => {
  for (const silent of [true, false]) {
    const timers = new Map();
    let next = 1,
      now = 0;
    const set = (f, ms) => {
      const n = next++;
      timers.set(n, { f, t: now + ms });
      return n;
    };
    const advance = (ms) => {
      now += ms;
      for (const [key, { t, f }] of timers) {
        if (t <= now) {
          timers.delete(key);
          f();
        }
      }
    };
    const worker = Function(
      "setTimeout",
      "clearTimeout",
      src("public/gemini-core.mjs").replace(/^export /gm, "") +
        "\nreturn askGemini",
    )(set, (n) => timers.delete(n));
    const data = {
      action: "translate",
      text: "The first study",
      stream: true,
    };
    let controller;
    const stream = new ReadableStream({
      start(c) {
        controller = c;
      },
    });
    const r = await worker(
      data,
      fixture.key,
      undefined,
      () => new Response(stream, { headers }),
    );
    const reader = r.body.getReader(),
      encoder = new TextEncoder();
    const line = async () =>
      JSON.parse(new TextDecoder().decode((await reader.read()).value));
    const push = (t, end) =>
      controller.enqueue(encoder.encode(message(t, end)));
    // Cold starts over 45 s must not be interrupted.
    advance(62000);
    push("甲");
    assert.deepEqual(await line(), { progress: 1 });
    if (silent) {
      advance(46000);
      assert.deepEqual(await line(), { error: "TIMEOUT" });
    } else {
      advance(38000);
      push("乙".repeat(40));
      assert.deepEqual(await line(), { progress: 41 });
      advance(38000);
      push("丙", "STOP");
      assert.deepEqual(await line(), { text: "甲" + "乙".repeat(40) + "丙" });
    }
    assert.ok((await reader.read()).done);
    assert.equal(timers.size, 0);
  }
});

test("The Mac reader forwards only the chosen text and returns verified translation segments in order", async () => {
  const chunks = [];
  const google = async (link, opts) => {
    if (opts.method === "GET") return mockModel();
    const payload = JSON.parse(opts.body);
    chunks.push([link, JSON.parse(payload.contents[0].parts[0].text)]);
    return new Response(
      message("注意力") + message("與記憶" + chunks.length, "STOP"),
      { headers },
    );
  };
  const C = Function(
    "fetch",
    "sessionStorage",
    "setTimeout",
    clientSource,
  )(
    (path, opt) =>
      handle(
        new Request(mac + path, {
          method: "POST",
          headers: {
            host: new URL(mac).host,
            origin: mac,
            "content-type": "application/json",
          },
          body: opt.body,
        }),
        google,
      ),
    null,
    patient,
  );
  const s = signal();
  await C.connect(fixture.key, true, s);
  const source =
    "First test sentence. ".repeat(80).trim() +
    "\n\n" +
    "Next paragraph. ".repeat(90).trim();
  const draft = T.prepare(source);
  const done = await T.run(draft, s, { ...hooks, translate: C.translate });
  assert.equal(done, "注意力與記憶1\n\n注意力與記憶2");
  assert.deepEqual(
    chunks.map((c) => c[1]),
    source.split("\n\n"),
  );
  assert.ok(
    chunks.every(
      (c) =>
        c[0] ===
        "https://generativelanguage.googleapis.com/v1beta/" +
          model +
          ":streamGenerateContent?alt=sse",
    ),
  );
});

test("A long body paragraph is split for transport, recombined once, and empty results retry only once", async () => {
  const text = "We tested attention with a recall task. ".repeat(108);
  const draft = T.prepare(text, null, true);
  assert.ok(draft.chunks.length >= 3);
  assert.equal(draft.chunks.join(" "), text.trim());
  assert.ok(draft.chunks.every((t) => t.length <= 1500 && t.endsWith(".")));
  let n = 0;
  const result = await T.run(draft, signal(), {
    ...hooks,
    translate: async () => (++n % 2 ? " " : "我們用回憶測驗來評估注意力。"),
  });
  assert.equal(n, draft.chunks.length * 2);
  assert.equal(
    result,
    "我們用回憶測驗來評估注意力。".repeat(draft.chunks.length),
  );
  let attempts = 0;
  await assert.rejects(
    T.run(T.prepare("A short paragraph."), signal(), {
      ...hooks,
      translate: async () => {
        attempts++;
        return "";
      },
    }),
    (e) => e.code === "RESPONSE",
  );
  assert.equal(attempts, 2);
});

test("Echoed English prose is not saved as a successful translation, but terms and statistics can stay unchanged", async () => {
  const text = "The participants were asked to read the news before dinner.";
  let calls = 0;
  const draft = T.prepare(text);
  const translated = await T.run(draft, signal(), {
    ...hooks,
    translate: async (t) =>
      ++calls === 1 ? t : "研究人員請受試者在晚餐前閱讀新聞。",
  });
  assert.equal(calls, 2);
  assert.equal(translated, "研究人員請受試者在晚餐前閱讀新聞。");
  assert.deepEqual(draft.outputs, [translated]);
  const symbol = "p < .001";
  assert.equal(
    await T.run(T.prepare(symbol), signal(), {
      ...hooks,
      translate: async (t) => t,
    }),
    symbol,
  );
});
