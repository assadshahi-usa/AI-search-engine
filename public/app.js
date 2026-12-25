import { marked } from "./vendor/marked.js";
import DOMPurify from "./vendor/dompurify.js";

// Answers often mention HTML tags, so show raw HTML as text instead of rendering it.
marked.use({
  renderer: {
    html: ({ text }) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  },
});

const HOME_PLACEHOLDER = "Ask how to build it";
const form = document.querySelector("#search");
const input = document.querySelector("#question");
const submit = document.querySelector("#submit");
const results = document.querySelector("#results");
const newSearch = document.querySelector("#new-search");
const setup = document.querySelector("#setup");
const saved = document.querySelector("#saved");
const savedList = saved.querySelector("ul");
const showAll = saved.querySelector("#show-all");

const SAVED_SHOWN = 5;

const login = document.querySelector("#login");
const examples = document.querySelector("#examples");

let hosted = false; // the published site keeps searches in this browser, not on the server
let current = null; // the open search, on the published site
let conversationId = null;
let running = null; // AbortController while an answer is streaming

/** Saved searches in this browser, for the published site. Newest first. */
const browserSearches = {
  all() {
    try {
      return JSON.parse(localStorage.getItem("searches")) ?? [];
    } catch {
      return [];
    }
  },
  write(list) {
    // Browsers limit how much a site can store, so drop the oldest searches if it's full.
    for (let keep = list.length; keep >= 0; keep = keep > 1 ? Math.floor(keep / 2) : keep - 1) {
      try {
        return localStorage.setItem("searches", JSON.stringify(list.slice(0, keep)));
      } catch {}
    }
  },
  save(search) {
    this.write([search, ...this.all().filter(({ id }) => id !== search.id)]);
  },
  remove(id) {
    this.write(this.all().filter((search) => search.id !== id));
  },
};

async function loadSearch(id) {
  if (hosted) {
    const search = browserSearches.all().find((item) => item.id === id);
    if (!search) throw new Error("That search is no longer saved.");
    return search;
  }
  const response = await fetch(`/api/searches/${encodeURIComponent(id)}`);
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? "Could not open that search.");
  return response.json();
}

async function removeSearch(id) {
  if (hosted) browserSearches.remove(id);
  else await fetch(`/api/searches/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Only ordinary web links are allowed through as sources. */
function safeUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

/** One question with its search steps, answer and sources. */
function createEntry(question) {
  const article = el("article");
  const steps = el("ul", "steps");
  const body = el("div", "answer");
  article.append(el("h2", "", question), steps, body);
  results.append(article);

  const sources = new Map(); // number -> { url, title }
  let otherPages = []; // found while searching, but not cited in the text
  let markdown = "";
  let frame = 0;

  /** The whole answer as a Markdown document, with its sources. */
  function toMarkdown() {
    const lines = [`# ${question}`, "", markdown.trim()];
    const list = [...sources].sort((a, b) => a[0] - b[0]);
    if (list.length) lines.push("", "## Sources", "", ...list.map(([n, s]) => `${n}. ${s.title}: ${s.href}`));
    return lines.join("\n") + "\n";
  }

  function addActions() {
    const bar = el("div", "actions");
    const copy = el("button", "", "Copy answer");
    copy.type = "button";
    copy.addEventListener("click", () => copyText(copy, toMarkdown()));
    const save = el("button", "", "Save as file");
    save.type = "button";
    save.addEventListener("click", () => {
      const link = el("a");
      link.href = URL.createObjectURL(new Blob([toMarkdown()], { type: "text/markdown" }));
      link.download = (question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || "answer") + ".md";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
    bar.append(copy, save);
    article.append(bar);
  }

  function addLinks(heading, listTag, links) {
    const section = el("section", "sources");
    const list = el(listTag);
    for (const { n, url, title } of links) {
      const item = el("li");
      if (n) item.value = n;
      const link = el("a", "", title);
      link.href = url.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      item.append(link, " ", el("small", "", url.hostname.replace(/^www\./, "")));
      list.append(item);
    }
    section.append(el("h3", "", heading), list);
    article.append(section);
  }

  function render(final = false) {
    cancelAnimationFrame(frame);
    frame = 0;
    // The answer is model output that quotes the web, so sanitize it before showing it.
    const fragment = DOMPurify.sanitize(marked.parse(markdown), {
      RETURN_DOM_FRAGMENT: true,
      FORBID_TAGS: ["img", "style", "form", "input", "button", "textarea", "select", "video", "audio", "svg", "math"],
      FORBID_ATTR: ["style", "class", "id", "name"],
    });
    for (const link of fragment.querySelectorAll("a")) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const source = sources.get(Number(link.textContent));
      if (source && link.href === source.href) {
        link.className = "cite";
        link.title = source.title;
        link.setAttribute("aria-label", `Source ${link.textContent}: ${source.title}`);
      }
    }
    for (const table of fragment.querySelectorAll("table")) {
      const wrap = el("div", "table");
      table.replaceWith(wrap);
      wrap.append(table);
    }
    for (const pre of fragment.querySelectorAll("pre")) {
      const wrap = el("div", "code");
      pre.replaceWith(wrap);
      wrap.append(pre);
      if (final) {
        const copy = el("button", "copy", "Copy");
        copy.type = "button";
        wrap.append(copy);
      }
    }
    body.replaceChildren(fragment);
  }

  function scheduleRender() {
    frame ||= requestAnimationFrame(() => render());
  }

  function settleStep() {
    steps.querySelector(".active")?.classList.remove("active");
  }

  function addStep(text) {
    settleStep();
    steps.append(el("li", "active", text));
  }

  addStep("Thinking about your question");

  return {
    article,
    text(chunk) {
      if (!markdown) settleStep();
      markdown += chunk;
      scheduleRender();
    },
    search(query) {
      addStep(query ? `Searching for “${query}”` : "Searching the web");
      if (markdown) markdown += "\n\n";
    },
    read(title) {
      addStep(`Reading “${title}”`);
    },
    pages(pages) {
      otherPages = pages;
    },
    citation({ n, url, title }) {
      const parsed = safeUrl(url);
      if (!parsed) return;
      // Encode characters that would end a Markdown link or table cell early.
      const href = parsed.href.replace(/[()|<>*_`~\\]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
      sources.set(n, { href: new URL(href).href, url: parsed, title });
      if (markdown.trimEnd().endsWith(`[${n}](${href})`)) return; // same source twice in a row
      // Keep the marker on the same line as the sentence it supports.
      markdown = markdown.replace(/\s*$/, (space) => ` [${n}](${href})${space}`);
      scheduleRender();
    },
    message(text, isError = false) {
      article.append(el("p", isError ? "message error" : "message", text));
    },
    finish() {
      settleStep();
      if (steps.children.length === 1) steps.remove(); // no searches were needed
      render(true);
      if (sources.size) {
        const cited = [...sources].sort((a, b) => a[0] - b[0]);
        addLinks("Sources", "ol", cited.map(([n, source]) => ({ n, ...source })));
      }
      const others = otherPages
        .map(({ url, title }) => ({ url: safeUrl(url), title }))
        .filter(({ url }) => url);
      if (others.length) addLinks(sources.size ? "Other pages it found" : "Pages it found", "ul", others);
      if (markdown.trim()) addActions();
    },
  };
}

/** Copy text and briefly say so on the button. */
async function copyText(button, text) {
  const label = button.dataset.label ??= button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Copy failed";
  }
  setTimeout(() => (button.textContent = label), 1500);
}

/** Apply one event, either live from the server or from a saved search. */
function applyEvent(entry, event) {
  if (event.type === "text") entry.text(event.text);
  else if (event.type === "search") entry.search(event.query);
  else if (event.type === "read") entry.read(event.title);
  else if (event.type === "pages") entry.pages(event.pages);
  else if (event.type === "citation") entry.citation(event);
  else if (event.type === "notice") entry.message(event.message);
  else if (event.type === "error") entry.message(event.message, true);
}

/** Read newline-separated JSON events as they arrive. */
async function* readEvents(response) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) if (line) yield JSON.parse(line);
  }
}

function setRunning(controller) {
  running = controller;
  submit.textContent = controller ? "Stop" : "Search";
  results.setAttribute("aria-busy", String(Boolean(controller)));
}

function showResults() {
  document.body.classList.remove("home");
  newSearch.hidden = false;
  input.value = "";
  input.placeholder = "Ask a follow-up";
  resizeInput();
}

/** Remember the open search in the address, so refreshing the page keeps it. */
function setConversation(id) {
  conversationId = id;
  history.replaceState(null, "", id ? `#${id}` : location.pathname);
}

async function ask(question) {
  const controller = new AbortController();
  setRunning(controller);
  showResults();

  const entry = createEntry(question);
  entry.article.scrollIntoView();
  let settled = false;
  const search = current ?? { id: crypto.randomUUID?.(), title: question, messages: [], turns: [] };
  const events = [];

  try {
    const response = await fetch("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        conversationId,
        projectType: new FormData(form).get("projectType"),
        ...(hosted && { history: search.messages.slice(-6) }),
      }),
      signal: controller.signal,
    });

    if (response.status === 401) {
      // The sign-in ran out: go back to the password box and keep the question.
      settled = true;
      setRunning(null);
      goHome();
      input.value = question;
      return;
    }
    if (!response.ok) {
      const { error } = await response.json().catch(() => ({}));
      entry.message(error ?? "The server returned an error.", true);
      settled = true;
      return;
    }

    for await (const event of readEvents(response)) {
      // "New search" may have replaced the page while events were still arriving.
      if (controller.signal.aborted) break;
      applyEvent(entry, event);
      if (event.type === "done" && hosted) {
        search.messages.push(...event.messages);
        search.turns.push({ question, events });
        search.updated = Date.now();
        current = search;
        browserSearches.save(search);
        setConversation(search.id);
      } else if (event.type === "done") {
        setConversation(event.conversationId);
      } else if (event.type === "text" && events.at(-1)?.type === "text") {
        events.at(-1).text += event.text;
      } else {
        events.push({ ...event });
      }
      if (event.type === "done" || event.type === "error") settled = true;
    }
    if (!settled && !controller.signal.aborted) {
      entry.message("The connection closed before the answer finished. Try again.", true);
    }
  } catch (error) {
    if (controller.signal.aborted) {
      entry.message("Stopped. This answer won't be remembered in follow-ups.");
    } else {
      console.error(error);
      entry.message("Could not reach the app's server. Check that it is still running.", true);
    }
  } finally {
    entry.finish();
    if (running === controller) setRunning(null);
  }
}

function resizeInput() {
  input.style.height = "auto";
  input.style.height = `${input.scrollHeight + 2}px`;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const question = input.value.trim();
  if (!running && question) ask(question);
});

// While an answer is streaming, the same button stops it.
submit.addEventListener("click", (event) => {
  if (!running) return;
  event.preventDefault();
  running.abort();
});

input.addEventListener("input", resizeInput);
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!running) form.requestSubmit();
  }
});

examples.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || running) return;
  form.elements.projectType.value = button.dataset.type;
  ask(button.textContent);
});

results.addEventListener("click", (event) => {
  const button = event.target.closest(".copy");
  if (button) copyText(button, button.parentElement.querySelector("pre").textContent);
});

/** Show a saved search again, ready for more follow-ups. */
async function openSaved(id) {
  const search = await loadSearch(id);
  current = hosted ? search : null;
  results.replaceChildren();
  showResults();
  for (const turn of search.turns) {
    const entry = createEntry(turn.question);
    for (const event of turn.events) applyEvent(entry, event);
    entry.finish();
  }
  setConversation(id);
  window.scrollTo(0, 0);
}

/** Update the home page: saved searches, and a reminder if the key is missing. */
async function refreshHome() {
  const getJson = (url) => fetch(url).then((response) => (response.ok ? response.json() : null), () => null);
  const status = await getJson("/api/status");
  hosted = Boolean(status?.hosted);
  const locked = hosted && !status.signedIn;
  login.hidden = !locked;
  form.hidden = locked;
  examples.hidden = locked;
  const searches = locked ? [] : hosted ? browserSearches.all() : await getJson("/api/searches");
  setup.querySelector(".key").hidden = !status || status.ready || hosted;
  setup.querySelector(".owner").hidden = !hosted || status.ready;
  setup.querySelector(".restart").hidden = Boolean(status);
  setup.hidden = Boolean(status?.ready);

  savedList.replaceChildren(
    ...(searches ?? []).map(({ id, title, updated }) => {
      const item = el("li");
      const open = el("button", "open");
      open.type = "button";
      open.append(el("span", "", title), el("small", "", new Date(updated).toLocaleDateString(undefined, { day: "numeric", month: "short" })));
      open.addEventListener("click", () => openSaved(id).catch((error) => { open.append(el("small", "", error.message)); }));
      const remove = el("button", "delete", "Delete");
      remove.type = "button";
      remove.setAttribute("aria-label", `Delete ${title}`);
      // Deleting can't be undone, so it takes a second click.
      remove.addEventListener("click", async () => {
        if (!remove.classList.contains("sure")) {
          remove.classList.add("sure");
          remove.textContent = "Really delete?";
          remove.setAttribute("aria-label", `Really delete ${title}?`);
          return;
        }
        await removeSearch(id);
        refreshHome();
      });
      remove.addEventListener("blur", () => {
        remove.classList.remove("sure");
        remove.textContent = "Delete";
        remove.setAttribute("aria-label", `Delete ${title}`);
      });
      item.append(open, remove);
      return item;
    }),
  );
  saved.hidden = !savedList.children.length;
  limitSaved(!showAll.dataset.open);
}

function limitSaved(limited) {
  [...savedList.children].forEach((item, i) => (item.hidden = limited && i >= SAVED_SHOWN));
  showAll.hidden = !limited || savedList.children.length <= SAVED_SHOWN;
}

showAll.addEventListener("click", () => {
  showAll.dataset.open = "true";
  limitSaved(false);
});

function goHome() {
  running?.abort();
  current = null;
  setConversation(null);
  results.replaceChildren();
  document.body.classList.add("home");
  newSearch.hidden = true;
  input.placeholder = HOME_PLACEHOLDER;
  input.focus();
  refreshHome();
}

newSearch.addEventListener("click", goHome);

login.addEventListener("submit", async (event) => {
  event.preventDefault();
  const note = login.querySelector(".note");
  const button = login.querySelector("button");
  button.disabled = true;
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: login.elements.password.value }),
    });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? "Could not sign in. Try again.");
    login.reset();
    await start();
    input.focus();
  } catch (error) {
    note.textContent = error instanceof TypeError ? "Could not reach the site. Check your connection." : error.message;
    note.classList.add("error");
  } finally {
    button.disabled = false;
  }
});

// Coming back from Notepad after saving the key should clear the reminder.
window.addEventListener("focus", () => {
  if (!setup.hidden) refreshHome();
});

/** Load the home page, then reopen the search named in the address, if any. */
async function start() {
  await refreshHome();
  if (login.hidden && location.hash.length > 1) {
    await openSaved(location.hash.slice(1)).catch(() => setConversation(null));
  }
}
start();
