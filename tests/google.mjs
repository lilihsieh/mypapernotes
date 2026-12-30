// A small Google Drive in memory, with the rules of the real one that matter here:
// every question needs a permission that is still valid, the details of a file are
// short, a file can be in the trash, and a large one may arrive in pieces.
import { createHash } from "node:crypto";

export function google({ account = "reader@example.com" } = {}) {
  const files = new Map(),
    passes = new Set(["pass"]),
    uploads = new Map(),
    log = [];
  const drive = {
    files,
    passes,
    account,
    // What was asked, as "POST files" or "GET files/f3?alt=media".
    log,
    // How many bytes fit, how many files come in one answer, and after how many
    // bytes the connection breaks once.
    room: Infinity,
    page: 1000,
    cut: 0,
    // Whether a file with this name gets damaged on its way.
    spoil: () => false,
    // Something else than the usual answer: a Response, or null for no answer.
    instead: () => undefined,
    of: (kind) => present().filter((file) => file.appProperties.kind === kind),
    fetch,
  };
  // What is in a folder goes to the trash together with it.
  const present = () =>
    [...files.values()].filter(
      (file) =>
        !file.trashed &&
        !file.parents?.some((id) => files.get(id)?.trashed !== false),
    );
  const answer = (body, status = 200, headers = {}) =>
      new Response(JSON.stringify(body), { status, headers }),
    refuse = (status, reason) =>
      answer({ error: { code: status, errors: [{ reason }] } }, status);
  drive.refuse = refuse;
  const details = (file, fields) =>
    Object.fromEntries(
      Object.entries({
        ...file,
        size: file.data && String(file.data.length),
        sha256Checksum:
          file.data && createHash("sha256").update(file.data).digest("hex"),
      }).filter(([key]) => fields.split(",").includes(key)),
    );
  function put(id, { appProperties, ...rest }, data) {
    const used = [...files.values()].reduce(
      (sum, file) => sum + (file.data?.length || 0),
      0,
    );
    if (data && used + data.length > drive.room)
      return refuse(403, "storageQuotaExceeded");
    const file = files.get(id) || {
      id: "f" + (files.size + 1),
      trashed: false,
    };
    Object.assign(file, rest, data && { data });
    if (data && drive.spoil(file.name))
      file.data = Buffer.from(data).fill(0, 9, 10);
    file.appProperties = { ...file.appProperties, ...appProperties };
    for (const [key, value] of Object.entries(file.appProperties))
      if (typeof value !== "string" || Buffer.byteLength(key + value) > 124)
        return refuse(400, "invalid");
    files.set(file.id, file);
    return file;
  }
  // The two parts of a message with a file and its details.
  function parts(body, type) {
    const mark = "--" + type.match(/^multipart\/related; boundary=(.+)$/)[1],
      pieces = body.toString("latin1").split(mark);
    if (pieces.length !== 4 || pieces[0] || pieces[3] !== "--")
      throw Error("This is no message in two parts.");
    return pieces.slice(1, 3).map((piece) => {
      const at = piece.indexOf("\r\n\r\n") + 4;
      return Buffer.from(piece.slice(at, -2), "latin1");
    });
  }
  function piece(upload, body, range) {
    const [, from] = range.match(/^bytes (\d+)-/) || [];
    if (from) {
      if (Number(from) !== upload.data.length) return refuse(400, "range");
      const part = drive.cut ? body.subarray(0, drive.cut) : body;
      upload.data = Buffer.concat([upload.data, part]);
      if (drive.cut) return void (drive.cut = 0);
    }
    if (upload.data.length < upload.size)
      return answer(
        {},
        308,
        upload.data.length
          ? { Range: "bytes=0-" + (upload.data.length - 1) }
          : {},
      );
    return put(upload.id, upload.details, upload.data);
  }
  async function fetch(url, { method = "GET", headers = {}, body } = {}) {
    const { pathname, searchParams } = new URL(url),
      ask = (name) => searchParams.get(name),
      [, id] = pathname.match(/\/files\/([^/]+)$/) || [],
      way = ask("uploadType"),
      fields = ask("fields") || "";
    log.push(
      method +
        " " +
        pathname.replace(/^.*\/v3\//, "") +
        (way ? " " + way : "") +
        (ask("alt") ? "?alt=media" : ""),
    );
    const other = drive.instead(log.at(-1), headers);
    if (other === null) throw TypeError("Load failed");
    if (other) return other;
    const sent = Buffer.from(await new Response(body).arrayBuffer());
    let made;
    if (ask("upload_id"))
      made = piece(
        uploads.get(ask("upload_id")),
        sent,
        headers["Content-Range"],
      );
    else if (!passes.has(headers.Authorization?.replace("Bearer ", "")))
      return refuse(401, "authError");
    else if (pathname.endsWith("/about"))
      return answer({ user: { emailAddress: drive.account } });
    else if (id && !files.has(id)) return refuse(404, "notFound");
    else if (ask("alt")) return new Response(files.get(id).data);
    else if (way === "multipart") {
      const [about, data] = parts(sent, headers["Content-Type"]);
      made = put(id, JSON.parse(about), data);
    } else if (way) {
      const key = "u" + (uploads.size + 1);
      uploads.set(key, {
        id,
        details: JSON.parse(sent),
        size: Number(headers["X-Upload-Content-Length"]),
        data: Buffer.alloc(0),
      });
      return answer({}, 200, { Location: url + "&upload_id=" + key });
    } else if (method !== "GET") made = put(id, JSON.parse(sent));
    else {
      const all = present(),
        from = Number(ask("pageToken")) || 0,
        to = from + drive.page;
      return answer({
        files: all
          .slice(from, to)
          .map((file) => details(file, fields.match(/files\((.+)\)/)[1])),
        nextPageToken: to < all.length ? String(to) : undefined,
      });
    }
    if (!made) throw TypeError("Load failed");
    return made instanceof Response ? made : answer(details(made, fields));
  }
  return drive;
}
