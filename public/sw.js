// Until the end of 2026 a program at this address kept a copy of the website in
// the browser and answered with it. This one takes its place and answers nothing,
// so everything comes from the website again. The page then removes the copy
// (forgetCopy in library-tools.js). New readers never get it.
//
// The file has to stay. Without it, a browser that has the former program would
// show its old copy for ever.
self.addEventListener("install", () => {
  // It does not wait until every page is closed, so the next one is up to date.
  // But a page that is just opening needs the copy until all of it is there.
  setTimeout(() => self.skipWaiting(), 3000);
});
