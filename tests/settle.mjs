// Waits until nothing is going on any more. Hashes and the content of files come
// from other threads. On a busy computer they take longer than any fixed number
// of turns, so turns only count while nothing of that kind is on its way.
let busy = 0;
function watch(thing, ...names) {
  for (const name of names) {
    const real = thing[name];
    thing[name] = async function (...values) {
      busy++;
      try {
        return await real.apply(this, values);
      } finally {
        busy--;
      }
    };
  }
}
watch(Object.getPrototypeOf(crypto.subtle), "digest");
watch(Blob.prototype, "arrayBuffer", "text");
export async function settle(turns = 60) {
  for (let n = 0; n < turns; n++) {
    await new Promise((go) => setImmediate(go));
    if (busy) n = -1;
  }
}
