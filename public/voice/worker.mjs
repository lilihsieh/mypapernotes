// SPDX-License-Identifier: GPL-3.0
// Margin standalone eSpeak NG synthesis worker. See NOTICE.txt and build.txt.
import create from "./engine.mjs";

async function init() {
  const response = await fetch(new URL("./voices.bin", import.meta.url));
  if (!response.ok) throw Error("Voice pack unavailable");
  const data = await new Response(
    response.body.pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
  const mod = await create({ getPreloadedPackage: () => data });
  return new mod.eSpeakNGWorker();
}
const ready = init();
self.onmessage = async ({ data: { id, text, lang, rate } }) => {
  try {
    const voice = await ready;
    const chinese = lang === "zh-TW";
    if (voice.set_voice("", chinese ? "cmn" : "en-gb") !== 0)
      throw Error("No voice");
    voice.set_rate(Math.round((chinese ? 182 : 158) * rate));
    let length = 0;
    const pieces = [],
      marks = [];
    voice.synthesize(text, (buffer, events) => {
      length += buffer.length;
      pieces.push(buffer);
      for (const e of events)
        if (e.type === "word")
          marks.push([e.audio_position, Math.max(0, e.text_position - 1)]);
    });
    if (!length) throw Error("Empty waveform");
    const samples = new Float32Array(length);
    let n = 0;
    for (const piece of pieces) for (const x of piece) samples[n++] = x / 32768;
    self.postMessage(
      { id, samples, marks, sampleRate: voice.get_samplerate() },
      [samples.buffer],
    );
  } catch {
    self.postMessage({ id, error: true });
  }
};
