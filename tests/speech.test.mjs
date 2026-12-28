import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import assert from "node:assert/strict";
import "./language.mjs";

const S = Function(
  "icons",
  readFileSync("public/speech.js", "utf8") + "\nreturn ParagraphSpeech;",
)({});
const voices = ["en-US", "en-GB", "zh_CN", "zh-TW"].map((lang) => ({
  localService: true,
  lang,
}));

test("Long English and Mandarin paragraphs split at natural pauses without missing letters or splitting surrogate pairs", () => {
  assert.equal(
    S.clean("inter-\nnational   stu\u00addies"),
    "international studies",
  );
  for (const [lang, raw] of [
    ["en-GB", "A long paragraph, including several words. ".repeat(75)],
    ["zh-TW", "在手機上閱讀時，大家可以隨時停下來。📱".repeat(50)],
    ["en-GB", "a" + "📱".repeat(300)],
  ]) {
    const text = S.clean(raw);
    const parts = S.chunks(text, lang).map(({ start, end }) =>
      text.slice(start, end),
    );
    assert.ok(parts.length > 1);
    assert.ok(
      parts.every(
        (t) =>
          t.length <= (lang === "zh-TW" ? 68 : 170) &&
          !/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u.test(t),
      ),
    );
    assert.equal(parts.join("").replace(/\s/g, ""), text.replace(/\s/g, ""));
  }
  assert.equal(S.pickVoice(voices, S.language("手機使用行為")).lang, "zh-TW");
  assert.equal(
    S.pickVoice(voices, S.language("A study of reading")).lang,
    "en-GB",
  );
  assert.equal(
    S.pickVoice([{ localService: false, lang: "en-GB" }], "en-GB"),
    undefined,
  );
  assert.equal(S.language("UX", true), "zh-TW");
});
function setup(options = {}) {
  const spoken = [],
    updates = [];
  const engine = {
    paused: false,
    getVoices: () => voices,
    speak(u) {
      spoken.push(u);
      u.onstart();
    },
    pause() {
      this.paused = true;
    },
    resume() {
      this.paused = false;
    },
    cancel() {
      this.paused = false;
    },
  };
  class Utterance {
    constructor(text) {
      this.text = text;
    }
  }
  const player = S.create({
    engine,
    Utterance,
    changed: (x) => updates.push(x),
    failed: (message) => assert.fail(message),
    ...options,
  });
  return { player, spoken, updates, engine };
}
test("Translated playback and replay use a local voice for the selected language", () => {
  const { player, spoken, engine } = setup();
  engine.getVoices = () => [
    ...voices,
    { lang: "ja", localService: false },
    { lang: "ja_JP", localService: true },
  ];
  player.start("p1", "研究", true, "ja");
  assert.equal(spoken.at(-1).lang, "ja-JP");
  spoken.at(-1).onend();
  player.toggle();
  assert.equal(spoken.at(-1).lang, "ja-JP");
  player.start("p1", "研究", true, "zh-CN");
  assert.equal(spoken.at(-1).lang, "zh-CN");
  player.start("p1", "Research", true, "en");
  assert.equal(spoken.at(-1).lang, "en-GB");
  player.start("p1", "A study", false, "ja");
  assert.equal(spoken.at(-1).lang, "en-GB");
  player.stop();
});
test("The bundled voice is used only for supported languages, including after voice errors", () => {
  const errors = [],
    offline = [];
  const options = {
    failed: (message) => errors.push(message),
    fallback: {
      warm() {},
      cancel() {},
      speak(u) {
        offline.push(u.lang);
        u.onstart();
      },
    },
  };
  const { player } = setup({ ...options, engine: null });
  player.start("p", "研究", true, "zh-CN");
  player.start("p", "Research", true, "en");
  player.start("p", "Recherche", true, "fr");
  assert.equal(player.current, null);
  assert.match(errors[0], /朗讀語音/);
  const local = setup(options);
  local.engine.getVoices = () => [{ lang: "fr-FR", localService: true }];
  local.player.start("p", "Recherche", true, "fr");
  local.spoken[0].onerror({ error: "synthesis-failed" });
  assert.equal(local.player.current, null);
  assert.equal(errors.length, 2);
  assert.deepEqual(offline, ["zh-TW", "en-GB"]);
});
test("Pause, speed changes, replay and paragraph switches honour real progress and ignore old callbacks", () => {
  const { player, spoken, updates, engine } = setup();
  player.start("p1", "People read on the bus.");
  assert.equal(updates[0].percent, 0);
  const first = spoken[0],
    oldEnd = first.onend;
  first.onboundary({ charIndex: 7 });
  const pct = updates.at(-1).percent;
  assert.ok(pct > 0 && pct < 100);
  player.toggle();
  first.onboundary({ charIndex: 12 });
  assert.equal(updates.at(-1).percent, pct);
  assert.ok(engine.paused);
  player.setRate(1.25);
  assert.equal(spoken.length, 1);
  player.toggle();
  assert.equal(spoken[1].text, "read on the bus.");
  assert.equal(spoken[1].rate, 1.25);
  player.start("p1", "他們在公車上看書。", true);
  oldEnd();
  assert.equal(spoken.at(-1).lang, "zh-TW");
  assert.equal(updates.at(-1).state, "playing");
  spoken.at(-1).onend();
  assert.equal(updates.at(-1).percent, 100);
  assert.equal(updates.at(-1).state, "ended");
  player.toggle();
  assert.equal(spoken.at(-1).text, "他們在公車上看書。");
  const delayed = spoken.at(-1).onend;
  player.stop();
  delayed();
  assert.equal(updates.at(-1), null);
  assert.equal(player.current, null);
});
test("An error that arrives after pausing, stopping or switching never starts a sound", () => {
  const start = () => {
    const bundled = [],
      errors = [],
      fallback = {
        paused: false,
        warm() {},
        cancel() {},
        pause() {
          this.paused = true;
        },
        resume() {
          this.paused = false;
        },
        speak(u) {
          bundled.push(u);
          u.onstart();
        },
      };
    const failed = (message) => errors.push(message);
    return { ...setup({ fallback, failed }), bundled, errors };
  };
  const late = { error: "synthesis-failed" };
  const paused = start();
  paused.player.start("p1", "People read on the bus.");
  const [first] = paused.spoken,
    { onerror, onend } = first;
  first.onboundary({ charIndex: 7 });
  paused.player.toggle();
  onerror(late);
  assert.equal(paused.bundled.length, 0);
  assert.equal(paused.updates.at(-1).state, "paused");
  // The same error twice, or another event of the same sentence.
  onerror(late);
  onend();
  assert.equal(paused.updates.at(-1).state, "paused");
  // Only now the bundled voice goes on, from the same word.
  paused.player.toggle();
  assert.equal(paused.spoken.length, 1);
  assert.equal(paused.bundled.length, 1);
  assert.equal(paused.bundled[0].text, "read on the bus.");
  assert.equal(paused.updates.at(-1).state, "playing");
  assert.equal(paused.updates.at(-1).offline, true);
  // Another speed keeps the voice that works.
  paused.player.setRate(1.25);
  assert.equal(paused.spoken.length, 1);
  assert.equal(paused.bundled.length, 2);
  paused.player.stop();
  // Something else on the device took the sound: the reader can go on later.
  for (const error of ["interrupted", "canceled", "not-allowed"]) {
    const other = start();
    other.player.start("p1", "People read on the bus.");
    other.player.toggle();
    other.spoken[0].onerror({ error });
    assert.equal(other.updates.at(-1).state, "paused", error);
    assert.deepEqual(other.errors, []);
    other.player.toggle();
    assert.equal(other.spoken.length, 2);
    assert.equal(other.bundled.length, 0);
    other.player.stop();
  }
  const stopped = start();
  stopped.player.start("p1", "People read on the bus.");
  const old = stopped.spoken[0].onerror;
  stopped.player.stop();
  old(late);
  assert.equal(stopped.player.current, null);
  assert.equal(stopped.bundled.length, 0);
  stopped.player.start("p2", "Others read at home.");
  old(late);
  assert.equal(stopped.updates.at(-1).key, "p2");
  assert.equal(stopped.updates.at(-1).state, "playing");
  assert.equal(stopped.bundled.length, 0);
  // While it plays, the bundled voice still takes over at once.
  stopped.spoken.at(-1).onerror(late);
  assert.equal(stopped.bundled.length, 1);
  assert.equal(stopped.updates.at(-1).state, "playing");
  stopped.player.stop();
});
test("The local engine produces non-silent audio and timed word events for both languages", async () => {
  const { default: create } = await import("../public/voice/engine.mjs");
  const data = gunzipSync(readFileSync("public/voice/voices.bin"));
  const mod = await create({
    getPreloadedPackage: () =>
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
  });
  const voice = new mod.eSpeakNGWorker();
  for (const [lang, text] of [
    ["en-gb", "Readers selected one paragraph."],
    ["cmn", "他們在公車上看書。"],
  ]) {
    assert.equal(voice.set_voice("", lang), 0);
    let audible = false,
      timed = false;
    voice.synthesize(text, (samples, events) => {
      audible ||= samples.some((x) => Math.abs(x) > 200);
      timed ||= events.some((e) => e.type === "word" && e.audio_position > 0);
    });
    assert.ok(audible && timed);
  }
});
