// Every reader of a PDF holds the whole file and has a worker of its own. So all
// that shows or reads the PDF of the open paper shares one. It is released when
// another paper is open and the last work with it has ended.
const PaperFile = (() => {
  // A loading PDF. Until it is there, and after it failed, it can be ended too.
  function load(file) {
    let task = null,
      ended = false;
    const end = () => {
      ended = true;
      return Promise.resolve(task?.destroy()).catch(() => {});
    };
    const promise = (async () => {
      const lib = await import("./pdf.min.mjs");
      lib.GlobalWorkerOptions.workerSrc = "./pdf.worker.min.mjs";
      const data = new Uint8Array(await file.arrayBuffer());
      if (ended) throw new DOMException("Closed", "AbortError");
      task = lib.getDocument({
        data,
        isEvalSupported: false,
        useSystemFonts: true,
      });
      return task.promise;
    })();
    promise.catch(end);
    return { promise, end };
  }

  let shared = null;
  function finish(entry) {
    if (entry.users || !entry.closed) return;
    entry.pdf?.end();
    entry.pdf = null;
  }
  function close() {
    if (!shared) return;
    shared.closed = true;
    finish(shared);
    shared = null;
  }
  // The paper is open now. "reader" is its PDF, if that was read already.
  function open(paper, reader = null) {
    close();
    shared = { paper, users: 0, closed: false, pdf: null };
    if (reader)
      shared.pdf = {
        promise: Promise.resolve(reader),
        end: () => reader.destroy().catch(() => {}),
      };
  }
  // Runs the work with the PDF of a paper, which stays there until it is done.
  async function use(paper, work) {
    const entry =
      shared?.paper === paper
        ? shared
        : { paper, users: 0, closed: true, pdf: null };
    entry.users++;
    try {
      const pdf = (entry.pdf ||= load(paper.file));
      let reader;
      try {
        reader = await pdf.promise;
      } catch (error) {
        // The next attempt starts again.
        if (entry.pdf === pdf) entry.pdf = null;
        throw error;
      }
      return await work(reader);
    } finally {
      entry.users--;
      finish(entry);
    }
  }
  return { load, open, close, use };
})();
