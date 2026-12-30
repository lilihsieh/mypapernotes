// Backups in the reader's own Google Drive. The browser talks to Google itself,
// without a server in between, and Google only lets this website see the files
// that it has put there. Every PDF is there once, under the title of its paper.
// The notes of all papers are in another file, which is the beginning of a normal
// backup. Each browser writes one of those a day, so two devices never replace
// each other's notes.
const Drive = (() => {
  // Google knows the website under this name. It is public and only works at the
  // addresses that the owner of the website has entered there. As long as it is
  // empty, backups in Drive are not offered.
  const client =
    "1091050729614-omr0qr2qsaos3ip0s21d1u1c23t4o1mn.apps.googleusercontent.com";
  const scope = "https://www.googleapis.com/auth/drive.file",
    api = "https://www.googleapis.com/drive/v3/",
    uploads = "https://www.googleapis.com/upload/drive/v3/files",
    folderType = "application/vnd.google-apps.folder",
    // The notes of this many days stay.
    days = 14,
    // Larger files are sent in a way that can go on after an interruption.
    small = 5 * 1048576,
    minute = 60000;

  const failure = (code, message = "") =>
    Object.assign(Error(message), { code });
  const offline = () =>
    failure("OFFLINE", T("連不到 Google Drive，請檢查網路後再試一次。"));
  const pause = (round) =>
    new Promise((go) =>
      setTimeout(go, 2 ** round * 1000 + Math.random() * 1000),
    );

  // ---- The permission. Google gives a website one hour at a time, and only in
  // a window of its own, which a browser opens for a click and nothing else.
  const valid = (pass) => pass?.until > Date.now() + minute;
  const ready = () => !!window.google?.accounts?.oauth2;
  let library;
  function prepare() {
    if (ready()) return Promise.resolve();
    return (library ||= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onerror = () => {
        script.remove();
        library = null;
        reject(offline());
      };
      script.onload = () => (ready() ? resolve() : script.onerror());
      document.head.append(script);
    }));
  }
  const open = (email) =>
    new Promise((resolve, reject) =>
      window.google.accounts.oauth2
        .initTokenClient({
          client_id: client,
          scope,
          // With an account that has agreed before, the window closes by itself.
          prompt: email ? "" : "select_account",
          ...(email && { login_hint: email }),
          callback({ access_token, expires_in, scope: given = "" }) {
            if (access_token && given.split(" ").includes(scope))
              resolve({
                token: access_token,
                until: Date.now() + expires_in * 1000,
              });
            else
              reject(
                failure(
                  "DENIED",
                  T("你沒有允許存取 Google Drive，所以不能備份到那裡。"),
                ),
              );
          },
          error_callback: ({ type }) =>
            reject(
              type === "popup_failed_to_open"
                ? failure(
                    "BLOCKED",
                    T(
                      "瀏覽器擋住了 Google 的視窗，請再按一次。還是沒有出現的話，請允許這個網站開啟彈出式視窗。",
                    ),
                  )
                : failure("CLOSED", T("Google 的視窗關掉了，請再按一次。")),
            ),
        })
        .requestAccessToken(),
    );
  // Nothing may come between the click and the window.
  const sign = (email) =>
    ready() ? open(email) : prepare().then(() => open(email));

  // ---- Questions to Google
  async function refusal(answer) {
    const { status } = answer,
      { error } = await answer.json().catch(() => ({})),
      reasons = [...(error?.errors || []), ...(error?.details || [])].map(
        ({ reason }) => reason,
      ),
      has = (...names) => names.some((name) => reasons.includes(name));
    if (status === 401) return failure("PASS");
    if (status === 404) return failure("GONE");
    if (has("storageQuotaExceeded"))
      return failure(
        "FULL",
        T("你的 Google Drive 空間滿了。請清出空間，再按「再試一次」。"),
      );
    if (has("accessNotConfigured", "SERVICE_DISABLED"))
      return failure(
        "SETUP",
        T("這個網站還沒有開通 Google Drive，請通知網站主人。"),
      );
    if (has("domainPolicy"))
      return failure(
        "SCHOOL",
        T("管理這個 Google 帳號的學校或公司不開放這個功能，請改用個人的帳號。"),
      );
    if (
      status === 429 ||
      status >= 500 ||
      has("rateLimitExceeded", "userRateLimitExceeded")
    )
      return failure("BUSY", T("Google Drive 現在沒有回應，稍後會再試一次。"));
    return failure(
      "REFUSED",
      T("Google Drive 沒有接受這次的要求（代碼 {0}）。", status),
    );
  }
  const passing = ({ code }) => code === "BUSY" || code === "OFFLINE";
  // Asks again when Google is busy or the connection breaks, each time after a
  // longer wait. "take" gets what is needed out of the answer.
  async function ask(
    { token, until },
    url,
    { size = 0, take = (answer) => answer.json(), ...options } = {},
  ) {
    for (let round = 0; ; round++) {
      if (until < Date.now()) throw failure("PASS");
      const headers = { ...options.headers, Authorization: "Bearer " + token },
        answer = await send(url, { ...options, headers }, size);
      let error = offline();
      if (answer?.ok)
        try {
          return await take(answer);
        } catch {}
      else if (answer) error = await refusal(answer);
      if (!passing(error) || round > 3 || navigator.onLine === false)
        throw error;
      await pause(round);
    }
  }
  // Nothing comes back when there is no connection. A large file may take long.
  const send = (url, options, size) =>
    fetch(url, {
      ...options,
      signal: AbortSignal.timeout(minute + Math.round(size / 10)),
    }).catch(() => null);
  const json = (method, details) => ({
    method,
    headers: { "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify(details),
  });
  const change = (pass, id, details) =>
    ask(pass, api + "files/" + id + "?fields=id", json("PATCH", details));

  // The account, so that Google does not have to ask for it again.
  const account = async (pass) =>
    (await ask(pass, api + "about?fields=user(emailAddress)")).user
      ?.emailAddress || "";

  // Everything that this website has stored there. What the reader has moved to
  // the trash does not count.
  async function files(pass) {
    const all = [];
    let more = "";
    do {
      const page = await ask(
        pass,
        api +
          "files?" +
          new URLSearchParams({
            q: "trashed = false",
            orderBy: "createdTime",
            pageSize: 1000,
            fields: "nextPageToken,files(id,size,sha256Checksum,appProperties)",
            ...(more && { pageToken: more }),
          }),
      );
      all.push(...(page.files || []));
      more = page.nextPageToken;
    } while (more);
    const kind = (name) =>
        all.filter(({ appProperties: own }) => own?.kind === name),
      whole = ({ sha256Checksum: now, appProperties: { sum } }) =>
        !now || now === sum;
    return {
      folder: kind("folder")[0]?.id,
      pdfs: new Map(
        kind("pdf")
          .filter(whole)
          .map((file) => [file.appProperties.sum, file]),
      ),
      notes: kind("notes")
        .map(({ id, size, appProperties: own }) => ({
          id,
          size: Number(size) || 0,
          device: own.device,
          label: own.label || "",
          day: own.day || "",
          time: Number(own.time) || 0,
          papers: Number(own.papers) || 0,
        }))
        .sort((a, b) => b.time - a.time),
    };
  }

  // One file and its details in a single message.
  function inOne(details, file, type) {
    const mark = crypto.randomUUID(),
      line = "\r\n--" + mark;
    return {
      headers: { "Content-Type": "multipart/related; boundary=" + mark },
      body: new Blob([
        "--" + mark,
        "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n",
        JSON.stringify(details),
        line,
        "\r\nContent-Type: " + type + "\r\n\r\n",
        file,
        line + "--",
      ]),
    };
  }
  // A large file goes to an address of its own. After an interruption Google
  // tells how much of it has arrived, and the rest follows.
  async function inPieces(pass, url, method, details, file, type) {
    const request = json(method, details);
    Object.assign(request.headers, {
      "X-Upload-Content-Type": type,
      "X-Upload-Content-Length": file.size,
    });
    const session = await ask(pass, url + "resumable", {
        ...request,
        take: ({ headers }) =>
          headers.get("Location") ||
          url + "resumable&upload_id=" + headers.get("X-GUploader-UploadID"),
      }),
      put = (range, body) =>
        send(
          session,
          { method: "PUT", headers: { "Content-Range": range }, body },
          file.size,
        );
    let at = 0;
    for (let round = 0; round < 5; round++) {
      let answer = await put(
        "bytes " + at + "-" + (file.size - 1) + "/" + file.size,
        file.slice(at),
      );
      if (!answer || answer.status >= 500) {
        if (navigator.onLine === false) break;
        await pause(round);
        answer = await put("bytes */" + file.size);
      }
      if (answer?.ok) return answer.json();
      if (answer && answer.status !== 308 && answer.status < 500)
        throw await refusal(answer);
      const range = answer?.headers.get("Range")?.match(/-(\d+)$/);
      at = range ? Number(range[1]) + 1 : 0;
    }
    throw offline();
  }
  // Stores a file, or a new version of the one with this id. It only counts when
  // Google has received exactly what was sent.
  async function store(pass, { id, details, file, type, sum }) {
    const url =
        uploads +
        (id ? "/" + id : "") +
        "?fields=id,size,sha256Checksum&uploadType=",
      method = id ? "PATCH" : "POST",
      made = await (file.size > small
        ? inPieces(pass, url, method, details, file, type)
        : ask(pass, url + "multipart", {
            method,
            size: file.size,
            ...inOne(details, file, type),
          }));
    if (
      made.sha256Checksum
        ? made.sha256Checksum === sum
        : Number(made.size) === file.size
    )
      return;
    if (!id) await change(pass, made.id, { trashed: true }).catch(() => {});
    throw failure(
      "BUSY",
      T("Google Drive 收到的檔案和原本的不一樣，稍後會再試一次。"),
    );
  }
  const plain = (title) =>
    title
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 150);

  // Stores a complete backup. PDFs that are there already are not sent again. The
  // notes come last, so they never speak of a PDF that is not there yet.
  async function save(pass, backup, { device, label, day, time }, step) {
    const { head, pdfs, count } = await MarginBackup.apart(backup),
      there = await files(pass),
      missing = [...pdfs].filter(([sum]) => !there.pdfs.has(sum));
    const folder =
      there.folder ||
      (
        await ask(
          pass,
          api + "files?fields=id",
          json("POST", {
            name: T("My Paper Notes 備份"),
            mimeType: folderType,
            appProperties: { kind: "folder" },
          }),
        )
      ).id;
    for (const [n, [sum, { title, file }]] of missing.entries()) {
      step(n, missing.length);
      // Safari cannot read a file any more once its paper has been saved again.
      const bytes = await file.arrayBuffer().catch(() => {
        throw failure("AGAIN");
      });
      await store(pass, {
        details: {
          name: (plain(title) || "PDF") + ".pdf",
          parents: [folder],
          appProperties: { kind: "pdf", sum },
        },
        file: new Blob([bytes]),
        type: "application/pdf",
        sum,
      });
    }
    step(missing.length, missing.length);
    const own = there.notes.filter((file) => file.device === device),
      today = own.find((file) => file.day === day),
      details = {
        name: T("筆記備份 {0} {1}", day, label) + ".mypapernotes",
        appProperties: {
          kind: "notes",
          device,
          label,
          day,
          time: String(time),
          papers: String(count),
        },
      },
      notes = {
        file: head,
        type: "application/octet-stream",
        sum: await MarginBackup.mark(head),
      },
      fresh = () =>
        store(pass, { details: { ...details, parents: [folder] }, ...notes });
    if (!today) await fresh();
    else
      await store(pass, { id: today.id, details, ...notes }).catch((error) => {
        // The reader has just deleted it.
        if (error.code !== "GONE") throw error;
        return fresh();
      });
    // Of each day one file stays. Older ones go to the trash, and only those of
    // this browser.
    const kept = new Set([day]);
    for (const file of own) {
      if (file === today) continue;
      if (!kept.has(file.day) && kept.size < days) kept.add(file.day);
      else await change(pass, file.id, { trashed: true }).catch(() => {});
    }
  }

  // The backups of all devices, the latest first.
  const list = async (pass) => (await files(pass)).notes;
  // Puts a stored backup together again. "here" are PDFs by their checksum that
  // do not have to be downloaded. What is downloaded is added to them, so a second
  // attempt goes on where the first one ended.
  async function load(pass, id, here, step) {
    const get = ({ id, size }) =>
        ask(pass, api + "files/" + id + "?alt=media", {
          size: Number(size),
          take: (answer) => answer.blob(),
        }),
      { pdfs, notes } = await files(pass),
      head = await get(notes.find((file) => file.id === id) || { id, size: 0 });
    return MarginBackup.together(head, async (sum, n, all) => {
      step(n, all);
      if (!here.has(sum) && pdfs.has(sum)) {
        const file = await get(pdfs.get(sum)).catch((error) => {
          if (error.code !== "GONE") throw error;
        });
        if (file) here.set(sum, file);
      }
      return here.get(sum);
    });
  }

  // How a backup is called in the list, for example "Mac Safari".
  function label({ userAgent: name, maxTouchPoints }) {
    const first = (pairs) => pairs.find(([sign]) => sign.test(name))?.[1];
    const system =
        maxTouchPoints > 1 && /Macintosh/.test(name)
          ? "iPad"
          : first([
              [/iPhone/, "iPhone"],
              [/iPad/, "iPad"],
              [/Android/, "Android"],
              [/CrOS/, "Chromebook"],
              [/Windows/, "Windows"],
              [/Mac/, "Mac"],
              [/Linux/, "Linux"],
            ]),
      browser = first([
        [/Edg/, "Edge"],
        [/OPR/, "Opera"],
        [/Firefox|FxiOS/, "Firefox"],
        [/Chrome|CriOS/, "Chrome"],
        [/Safari/, "Safari"],
      ]);
    return [system, browser].filter(Boolean).join(" ");
  }
  return {
    offered: !!client,
    valid,
    ready,
    prepare,
    sign,
    account,
    save,
    list,
    load,
    label,
  };
})();
