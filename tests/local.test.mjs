// The server of the Mac version, asked over real connections as a browser does.
// Only Google is a stand-in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { Agent, request } from "node:http";
import { createReader, origin } from "../scripts/local.mjs";

const address = new URL(origin).host,
  key = "invalid_test_key_0123456789",
  json = { origin, "content-type": "application/json" };
const nothing = () => assert.fail("nothing may be sent");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (ready) => {
  for (let n = 0; n < 400 && !ready(); n++) await pause(5);
  assert.ok(ready(), "never happened: " + ready);
};
async function serve(t, google = nothing) {
  const server = createReader(google);
  let connections = 0;
  server.on("connection", () => connections++);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address();
  // Starts to ask. The caller decides what is sent, and when it stops.
  const ask = (path, { headers, ...options } = {}) => {
    const req = request({
      host: "127.0.0.1",
      port,
      path,
      ...options,
      headers: { host: address, ...headers },
    });
    const reply = new Promise((resolve, reject) => {
      req.on("response", resolve);
      req.on("error", reject);
    });
    reply.catch(() => {});
    return { req, reply };
  };
  const load = async (path, { body, ...options } = {}) => {
    const { req, reply } = ask(path, options);
    req.end(body);
    const res = await reply,
      parts = [];
    for await (const part of res) parts.push(part);
    return {
      status: res.statusCode,
      headers: res.headers,
      body: Buffer.concat(parts),
    };
  };
  const post = (data) =>
    load("/api/gemini", {
      method: "POST",
      headers: json,
      body: JSON.stringify(data),
    });
  return { ask, load, post, connections: () => connections };
}

test("Files arrive whole, with their type and the rules for the page", async (t) => {
  const { load } = await serve(t);
  for (const [path, file, type] of [
    ["/", "index.html", "text/html; charset=utf-8"],
    ["/app.js?v=19", "app.js", "text/javascript; charset=utf-8"],
    ["/ocr/eng.traineddata", "ocr/eng.traineddata", "application/octet-stream"],
  ]) {
    const { status, headers, body } = await load(path);
    assert.equal(status, 200, path);
    assert.ok(body.equals(readFileSync("public/" + file)), path);
    assert.equal(headers["content-type"], type);
    assert.match(headers["content-security-policy"], /^default-src 'self';/);
    assert.match(headers["content-security-policy"], /frame-ancestors 'none'$/);
    assert.equal(headers["x-content-type-options"], "nosniff");
    const head = await load(path, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers["content-type"], type);
    assert.equal(head.body.length, 0);
  }
});
test("Nothing else is answered: other files, other names, other ways to ask", async (t) => {
  const { load } = await serve(t);
  for (const path of [
    "/package.json",
    "/../package.json",
    "/%2e%2e/package.json",
    "/ocr/../../package.json",
    "/libraries-license.txt",
    "/no-such-file",
  ])
    assert.equal((await load(path)).status, 404, path);
  for (const method of ["POST", "PUT", "DELETE"])
    assert.equal((await load("/", { method })).status, 405, method);
  for (const [path, host] of [
    ["/", "elsewhere.invalid"],
    ["/", "localhost:43186"],
    ["//elsewhere.invalid/app.js", address],
    ["http://elsewhere.invalid/", address],
  ])
    assert.equal((await load(path, { headers: { host } })).status, 403, path);
  const other = { ...json, origin: "https://elsewhere.invalid" };
  for (const headers of [other, { "content-type": json["content-type"] }]) {
    const reply = await load("/api/gemini", {
      method: "POST",
      headers,
      body: "{}",
    });
    assert.equal(reply.status, 403);
  }
});
test("A question that is far too long is refused, and the server goes on", async (t) => {
  const { ask, load, connections } = await serve(t);
  const options = { method: "POST", headers: json },
    long = "x".repeat(3000000),
    agent = new Agent({ keepAlive: true, maxSockets: 1 });
  t.after(() => agent.destroy());
  assert.equal(
    (await load("/api/gemini", { ...options, body: long, agent })).status,
    413,
  );
  // The connection stays. If it broke while the browser is still sending, the
  // answer could get lost.
  assert.equal((await load("/", { agent })).status, 200);
  assert.equal(connections(), 1);
  // Without telling the length first, in small pieces.
  const { req, reply } = ask("/api/gemini", options);
  req.on("error", () => {});
  for (let n = 0; n < 20 && !req.destroyed; n++) {
    req.write(long.slice(0, 10000));
    await pause(1);
  }
  assert.equal((await reply).statusCode, 413);
  req.destroy();
  assert.equal((await load("/")).status, 200);
});

// Google answers a request for a research card field by field.
const card = [0, 1, 2],
  row = (field) =>
    JSON.stringify({ field, text: "答案 " + field, sources: [0] }),
  piece = (text, finishReason) =>
    "data: " +
    JSON.stringify({
      candidates: [{ content: { parts: [{ text }] }, finishReason }],
    }) +
    "\r\n\r\n";
function google() {
  const seen = { asked: 0, signal: null, feed: null, left: false };
  const call = async (link, { method, signal }) => {
    if (method === "GET")
      return Response.json({ name: "models/gemini-3.5-flash-lite" });
    seen.asked++;
    seen.signal = signal;
    const body = new ReadableStream({
      start: (feed) => void (seen.feed = feed),
      cancel: () => void (seen.left = true),
    });
    return new Response(body, {
      headers: { "content-type": "text/event-stream" },
    });
  };
  const send = (...args) =>
    seen.feed.enqueue(new TextEncoder().encode(piece(...args)));
  return { seen, call, send };
}
async function start(t, side) {
  const server = await serve(t, side.call),
    login = await server.post({ action: "connect", confirmFree: true, key });
  assert.equal(login.status, 200);
  const { session } = JSON.parse(login.body);
  assert.ok(!login.body.includes(key));
  const body = JSON.stringify({
    action: "card",
    stream: true,
    session,
    fields: card,
    excerpts: ["Example paragraph"],
  });
  return { ...server, body };
}
const question = { method: "POST", headers: json };

test("An answer arrives piece by piece, not only when it is complete", async (t) => {
  const side = google(),
    { ask, body } = await start(t, side),
    { req, reply } = ask("/api/gemini", question);
  req.end(body);
  await until(() => side.seen.feed);
  side.send('{"fields":[' + row(0));
  const res = await reply,
    lines = res.setEncoding("utf8")[Symbol.asyncIterator]();
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["content-type"], /ndjson/);
  assert.deepEqual(JSON.parse((await lines.next()).value), { progress: 1 });
  side.send("," + row(1));
  assert.deepEqual(JSON.parse((await lines.next()).value), { progress: 2 });
  side.send("," + row(2) + "]}", "STOP");
  side.seen.feed.close();
  let rest = "";
  for await (const text of lines) rest += text;
  const last = JSON.parse(rest.trim().split("\n").at(-1));
  assert.deepEqual(
    last.fields.map((f) => f.text),
    ["答案 0", "答案 1", "答案 2"],
  );
  assert.equal(side.seen.asked, 1);
});
test("Leaving in the middle of an answer also ends the request to Google", async (t) => {
  const side = google(),
    { ask, body, load } = await start(t, side),
    { req, reply } = ask("/api/gemini", question);
  req.end(body);
  await until(() => side.seen.feed);
  side.send('{"fields":[' + row(0));
  const res = await reply;
  await once(res, "data");
  assert.equal(side.seen.signal.aborted, false);
  res.destroy();
  await until(() => side.seen.signal.aborted && side.seen.left);
  assert.equal((await load("/")).status, 200);
});
test("Leaving before Google has answered ends the request as well", async (t) => {
  const side = google();
  let signal;
  const { ask, body } = await start(t, {
    call: (link, options) => {
      if (options.method === "GET") return side.call(link, options);
      signal = options.signal;
      return new Promise((_, refuse) =>
        signal.addEventListener("abort", () => refuse(signal.reason)),
      );
    },
  });
  const { req } = ask("/api/gemini", question);
  req.on("error", () => {});
  req.end(body);
  await until(() => signal);
  assert.equal(signal.aborted, false);
  req.destroy();
  await until(() => signal.aborted);
});
test("A question that stops on its way is never sent to Google", async (t) => {
  const side = google(),
    { ask, body, load } = await start(t, side);
  for (const part of [0, 40, body.length - 1]) {
    const { req } = ask("/api/gemini", {
      ...question,
      headers: { ...json, "content-length": Buffer.byteLength(body) },
    });
    req.on("error", () => {});
    req.flushHeaders();
    if (part) req.write(body.slice(0, part));
    await pause(20);
    req.destroy();
    await pause(20);
    assert.equal(side.seen.asked, 0, part + " letters arrived");
  }
  assert.equal((await load("/")).status, 200);
});
