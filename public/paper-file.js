// Every reader of a PDF holds the whole file and has a worker of its own. So all
// that shows or reads the PDF of the open paper shares one. It is released when
// another paper is open and the last work with it has ended.
const PaperFile = (() => {
  // Many Chinese PDFs only name the place of a sign in a common collection, and
  // some PDFs leave out the font with symbols. One file has the maps and fonts
  // for that. It is loaded when a PDF asks for it, and again after a failure.
  let signs = null;
  function allSigns() {
    const loading = (signs ||= (async () => {
      const file = await fetch("./pdf-signs.json");
      if (!file.ok) throw Error("This file is not available.");
      return file.json();
    })());
    loading.catch(() => {
      if (signs === loading) signs = null;
    });
    return loading;
  }

  // A loading PDF. Until it is there, and after it failed, it can be ended too.
  function load(file) {
    let ended = false;
    const tasks = new Set(),
      close = (task) => {
        tasks.delete(task);
        return Promise.resolve(task?.destroy()).catch(() => {});
      },
      end = () => {
        ended = true;
        return Promise.all([...tasks].map(close)).then(() => {});
      };
    async function find(kind, name) {
      const all = await allSigns().catch((error) => {
        pdf.incomplete = true;
        throw error;
      });
      if (!Object.hasOwn(all[kind], name)) throw Error("Unknown: " + name);
      return Uint8Array.from(atob(all[kind][name]), (c) => c.charCodeAt(0));
    }
    async function read(more) {
      const lib = await import("./pdf.min.mjs");
      lib.GlobalWorkerOptions.workerSrc = "./pdf.worker.min.mjs";
      const data = new Uint8Array(await file.arrayBuffer());
      if (ended) throw new DOMException("Closed", "AbortError");
      const task = lib.getDocument({
        ...more,
        data,
        isEvalSupported: false,
        useSystemFonts: true,
        CMapReaderFactory: class {
          async fetch({ name }) {
            return { cMapData: await find("maps", name), isCompressed: true };
          }
        },
        StandardFontDataFactory: class {
          fetch({ filename }) {
            return find("fonts", filename);
          }
        },
      });
      tasks.add(task);
      return { lib, task, reader: await task.promise };
    }
    const promise = read().then(({ reader }) => reader);
    promise.catch((error) => {
      // What is wrong with the file itself has a name that ends like this.
      // Anything else means that the library could not be loaded.
      if (!/Exception$/.test(error?.name)) pdf.incomplete = true;
      end();
    });
    // A second reader knows what the fonts call their signs. It is only there
    // while a page needs it, because it takes more room.
    let second = null;
    // A font arrives a moment after the page that needs it.
    const fontOf = (page, name) =>
        new Promise((done) => {
          const late = setTimeout(done, 3000);
          page.commonObjs.get(name, (font) => {
            clearTimeout(late);
            done(font);
          });
        }),
      // Whether the signs of a font can stand for others. Its name or its
      // drawings tell, and one page is enough to learn it.
      strange = new Map();
    // A page as the reader sees it that knows the fonts.
    async function known(number) {
      const { lib, reader } = await (second ||= read({
          fontExtraProperties: true,
        })),
        page = await reader.getPage(number),
        [{ items }, operators] = await Promise.all([
          page.getTextContent({ disableNormalization: true }),
          page.getOperatorList(),
        ]),
        fonts = new Map(
          await Promise.all(
            [...new Set(items.map((item) => item.fontName))].map(
              async (name) => [name, await fontOf(page, name)],
            ),
          ),
        );
      page.cleanup();
      return { lib, items, operators, fonts };
    }
    async function misleading(name, facts) {
      if (FontSigns.special(name)) return true;
      if (!FontSigns.unknown(name)) return false;
      const { fonts } = await facts();
      return [...fonts.values()].some(
        (font) => font?.name === name && FontShapes.misleading(font),
      );
    }
    async function doubtful(number, items, tex, facts) {
      if (FontSigns.odd(items, tex)) return true;
      const names = FontSigns.rare(items),
        open = names.filter((name) => !strange.has(name));
      if (open.length && strange.size < 60) {
        const page = await (await promise).getPage(number);
        await page.getOperatorList();
        for (const name of open)
          strange.set(
            name,
            await misleading((await fontOf(page, name))?.name, facts),
          );
        page.cleanup();
      }
      return names.some((name) => strange.get(name));
    }
    const signs = {
      async of(number, items, tex) {
        const whole = (all) => FontSigns.accented(all, tex);
        let page = null;
        const facts = () => (page ||= known(number));
        try {
          if (!(await doubtful(number, items, tex, facts))) return whole(items);
          const { lib, items: own, operators, fonts } = await facts();
          return whole(
            FontSigns.repair(
              items,
              own,
              operators,
              (name) => fonts.get(name),
              lib.OPS,
            ),
          );
        } catch {
          // These signs stay as they are.
          return whole(items);
        }
      },
      async end() {
        const last = second;
        second = null;
        await last?.then(({ task }) => close(task)).catch(() => {});
      },
    };
    // Its text and pictures have gaps when the signs could not be loaded, and
    // there is nothing of it without the library.
    const pdf = { promise, end, signs, incomplete: false };
    return pdf;
  }

  let shared = null;
  function finish(entry) {
    if (entry.users || !(entry.closed || entry.pdf?.incomplete)) return;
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
  // The work can ask afterwards whether the PDF is incomplete.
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
      return await work(reader, pdf);
    } finally {
      entry.users--;
      finish(entry);
    }
  }
  return { load, open, close, use };
})();
