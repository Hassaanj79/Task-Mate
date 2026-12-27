// The chat button for a website:
//   <script src="https://…/messenger.js" data-key="…" async></script>
// Tag managers that drop data-key can say it in the address: messenger.js?key=…
// Also: data-hidden, data-side="left", data-bottom="80", data-offset="24".
// It draws the button and the bubbles next to it. The chat itself is a page of
// the app in a frame, which is only loaded once it's needed.
(function () {
  "use strict";
  var script = document.currentScript;
  if (!script || !/messenger\.js/.test(script.src)) script = document.querySelector("script[data-key][src*='messenger.js'],script[src*='messenger.js?']");
  if (!script || window.__siteChat) return;
  var source = new URL(script.src, location.href), app = source.origin;
  function option(what) { var v = script.getAttribute("data-" + what); return v === null ? source.searchParams.get(what) : v; }
  var key = option("key");
  if (!key) return console.warn("SiteChat: the script has no data-key.");
  window.__siteChat = true;
  var early = (window.SiteChat && window.SiteChat.q) || [];

  // -- What this browser remembers -------------------------------------------------
  var memory = {};
  var name = function (what) { return "site-chat:" + key.slice(0, 12) + ":" + what; };
  function recall(what) { try { return localStorage.getItem(name(what)); } catch (e) { return memory[what] || null; } }
  function keep(what, value) {
    memory[what] = value;
    try { value === null ? localStorage.removeItem(name(what)) : localStorage.setItem(name(what), value); } catch (e) { /* private window */ }
  }

  /** For as long as this tab is open. */
  function session(what, value) {
    try {
      if (value === undefined) return sessionStorage.getItem(name(what));
      value === null ? sessionStorage.removeItem(name(what)) : sessionStorage.setItem(name(what), value);
    } catch (e) { /* private window */ }
    return null;
  }

  var host = null, slow = null, trouble = null, pageStyle = null;
  var small = window.matchMedia("(max-width:480px),(max-height:480px) and (pointer:coarse)");
  var config = null, frame = null, ready = false, open = false, unread = 0, waiting = [], who = window.SiteChatUser || null;
  var listeners = {}, hidden = option("hidden") !== null && option("hidden") !== "false", shown = {}, root, button, bubble, panel, badge, from = null, opener = null;

  function tell(event, value) { (listeners[event] || []).forEach(function (f) { try { f(value); } catch (e) { console.error(e); } }); }
  function post(message) {
    if (!ready || !frame || !frame.contentWindow) return void waiting.push(message);
    frame.contentWindow.postMessage(message, app);
  }
  function page() {
    // Without what follows the "?": it can hold things that are nobody else's business.
    return { page: location.origin + location.pathname, title: document.title.slice(0, 300), referrer: (document.referrer || "").split("?")[0] };
  }
  function el(tag, props, children) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) { k === "text" ? (node.textContent = props[k]) : k === "on" ? node.addEventListener("click", props[k]) : node.setAttribute(k, props[k]); });
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }
  function icon(path) {
    var ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), p = document.createElementNS(ns, "path");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); p.setAttribute("d", path); svg.appendChild(p);
    return svg;
  }
  // Dark text on light colours.
  function ink(color) {
    var c = [1, 3, 5].map(function (i) { var v = parseInt(color.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 0.4 ? "#141414" : "#ffffff";
  }

  var CSS =
    ":host{all:initial}*{box-sizing:border-box}[hidden]{display:none!important}" +
    ".at{position:fixed;z-index:2147483000;bottom:max(var(--b),env(safe-area-inset-bottom));right:var(--o);font:14px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#141414}" +
    ".left .at{right:auto;left:var(--o)}" +
    "button{font:inherit;color:inherit;border:0;background:none;padding:0;cursor:pointer}" +
    "button:focus-visible{outline:3px solid color-mix(in srgb,var(--c) 45%,white);outline-offset:3px}" +
    ".go{width:56px;height:56px;border-radius:50%;background:var(--c);color:var(--ink);display:grid;place-items:center;position:relative;" +
    "box-shadow:0 2px 6px rgb(0 0 0/.12),0 10px 28px rgb(0 0 0/.2);transition:transform .18s cubic-bezier(.2,.8,.3,1.2)}" +
    ".go:hover{transform:scale(1.06)}.go:active{transform:scale(.95)}" +
    ".go svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;grid-area:1/1;transition:opacity .16s,transform .2s}" +
    ".go .x{opacity:0;transform:rotate(-60deg) scale(.6)}.open .go .x{opacity:1;transform:none}.open .go .c{opacity:0;transform:rotate(40deg) scale(.6)}" +
    ".n{position:absolute;top:-3px;right:-3px;min-width:21px;height:21px;padding:0 6px;border-radius:11px;background:#d92d20;color:#fff;font-size:12px;font-weight:700;line-height:21px;box-shadow:0 0 0 2px #fff}" +
    ".panel{bottom:calc(var(--b) + 72px);width:400px;max-width:calc(100vw - 2*var(--o));height:min(690px,calc(100vh - var(--b) - 96px));height:min(690px,calc(100dvh - var(--b) - 96px));border-radius:18px;overflow:hidden;background:#fff;" +
    "box-shadow:0 4px 12px rgb(0 0 0/.08),0 24px 64px -12px rgb(0 0 0/.32);transform-origin:bottom right;transition:opacity .16s,transform .22s cubic-bezier(.2,.8,.3,1),visibility 0s}" +
    ".left .panel{transform-origin:bottom left}.panel iframe{border:0;width:100%;height:100%;display:block}" +
    ".panel.shut{opacity:0;transform:translateY(12px) scale(.97);visibility:hidden;pointer-events:none;transition:opacity .14s,transform .16s,visibility 0s .16s}" +
    ".say{bottom:calc(var(--b) + 70px);width:300px;max-width:calc(100vw - 2*var(--o));animation:in .3s cubic-bezier(.2,.8,.3,1)}" +
    ".card{display:flex;gap:10px;width:100%;text-align:left;background:#fff;border-radius:16px;padding:14px;box-shadow:0 2px 6px rgb(0 0 0/.08),0 14px 38px -8px rgb(0 0 0/.26)}" +
    ".face{flex:none;width:32px;height:32px;border-radius:50%;object-fit:cover;background:var(--c);color:var(--ink);display:grid;place-items:center;font-weight:600;font-size:13px}" +
    ".card b{display:block;font-size:12.5px;color:#5c5c5c;font-weight:600}.card span.t{display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;white-space:pre-line}" +
    ".no{position:absolute;top:-9px;right:-9px;width:26px;height:26px;border-radius:50%;background:#3d3d3b;color:#fff;display:grid;place-items:center;box-shadow:0 2px 8px rgb(0 0 0/.25)}" +
    ".no svg{width:12px;height:12px;stroke:currentColor;stroke-width:3;stroke-linecap:round}" +
    ".wait{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:12px;padding:32px;text-align:center;background:#fff}" +
    ".spin{width:26px;height:26px;border-radius:50%;border:3px solid #e6e5e1;border-top-color:var(--c);animation:turn .8s linear infinite}" +
    ".again{padding:9px 18px;border-radius:20px;background:var(--c);color:var(--ink);font-weight:600}.wait a{color:#5c5c5c;font-size:13px}" +
    "@keyframes turn{to{transform:rotate(1turn)}}@keyframes in{from{opacity:0;transform:translateY(10px)}}" +
    "@media(max-width:480px),(max-height:480px) and (pointer:coarse){.panel{inset:0;width:100%;max-width:none;height:100vh;height:100dvh;border-radius:0}.left .panel{left:0}.open .go{visibility:hidden}}" +
    "@media(prefers-reduced-motion:reduce){*{animation:none!important;transition-duration:0s!important}}@media print{.at{display:none}}";
  var X = "M6 6l12 12M18 6L6 18";

  function draw() {
    // Its own kind of element, and "important": styles of the website such as div:empty don't reach it.
    host = el("site-chat", { id: "site-chat" });
    host.style.setProperty("all", "initial", "important"); host.style.setProperty("display", "block", "important");
    var shadow = host.attachShadow({ mode: "open" });
    // A sheet made here also works where the website allows no inline styles.
    try { var sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); shadow.adoptedStyleSheets = [sheet]; }
    catch (e) { var style = el("style"); style.textContent = CSS; shadow.appendChild(style); }
    var chat = icon("M7.9 20A9 9 0 1 0 4 16.1L2 22Z"), x = icon(X);
    chat.setAttribute("class", "c"); x.setAttribute("class", "x");
    badge = el("span", { class: "n", hidden: "" });
    button = el("button", { class: "go at", type: "button", "aria-expanded": "false", on: function () { toggle(!open); } }, [chat, x, badge]);
    button.style.position = "fixed";
    // Quicker for whoever is about to click.
    button.addEventListener("pointerenter", load);
    panel = el("div", { class: "panel at shut", role: "dialog", "aria-label": "Chat with " + config.name });
    bubble = el("div", { class: "say at", hidden: "" });
    root = el("div", { class: (option("side") || config.side) === "left" ? "left" : "" }, [panel, bubble, button]);
    root.style.setProperty("--c", config.color); root.style.setProperty("--ink", ink(config.color));
    var px = function (what, usual) { var n = parseInt(option(what), 10); return (n >= 0 && n <= 400 ? n : usual) + "px"; };
    root.style.setProperty("--b", px("bottom", 20)); root.style.setProperty("--o", px("offset", 20));
    shadow.appendChild(root);
    document.body.appendChild(host);
    count();
    // Some websites replace the whole page when someone goes on. The chat stays.
    new MutationObserver(function () {
      if (host.isConnected || !document.body) return;
      // A frame that's moved loads anew.
      if (frame) { ready = false; wait(); if (open && session("at")) waiting.push({ tm: "conversation", id: session("at") }); }
      document.body.appendChild(host);
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
  /** Until the chat is there, and when it doesn't come. */
  function wait(failed) {
    clearTimeout(slow);
    if (trouble) trouble.remove();
    trouble = failed
      ? el("div", { class: "wait", role: "alert" }, [
          el("span", { text: "The chat couldn't be loaded." }),
          el("button", { class: "again", type: "button", text: "Try again", on: function () { unload(); load(); } }),
          el("a", { href: app + "/m/" + encodeURIComponent(key), target: "_blank", rel: "noopener", text: "Open it in a new tab" }),
        ])
      : el("div", { class: "wait", role: "status", "aria-label": "Loading" }, [el("span", { class: "spin" })]);
    panel.appendChild(trouble);
    if (!failed) slow = setTimeout(function () { if (!ready) wait(true); }, 15000);
  }
  function unload() {
    clearTimeout(slow);
    if (frame) frame.remove();
    frame = null; ready = false;
  }
  /** On a phone the chat fills the screen: the page behind it holds still, and it ends where the keyboard begins. */
  function fit() {
    if (!panel) return;
    var full = open && small.matches, view = window.visualViewport, top = document.documentElement;
    if (full && pageStyle === null) { pageStyle = top.style.overflow; top.style.overflow = "hidden"; }
    if (!full && pageStyle !== null) { top.style.overflow = pageStyle; pageStyle = null; }
    var pinched = view && view.scale > 1.01;
    panel.style.height = full && view && !pinched ? view.height + "px" : "";
    panel.style.top = full && view && !pinched ? view.offsetTop + "px" : "";
    panel.style.bottom = full && view && !pinched ? "auto" : "";
  }
  function count() {
    badge.hidden = !unread; badge.textContent = unread > 9 ? "9+" : String(unread);
    button.hidden = hidden && !open;
    button.setAttribute("aria-label", open ? "Close the chat" : unread ? "Open the chat, " + unread + " unread" : "Open the chat");
  }
  function load() {
    if (frame) return;
    frame = el("iframe", { src: app + "/m/" + encodeURIComponent(key), title: "Chat with " + config.name, allow: "clipboard-write" });
    panel.appendChild(frame);
    wait();
  }
  function toggle(next, message, quietly) {
    if (!config) return;
    if (next) { load(); say(null); }
    if (message) post(message);
    if (next === open) return;
    open = next;
    if (open) opener = document.activeElement;
    session("open", open ? "1" : null);
    root.classList.toggle("open", open); panel.classList.toggle("shut", !open);
    button.setAttribute("aria-expanded", String(open));
    count(); post({ tm: "visible", visible: open });
    fit();
    if (quietly) return void tell("open");
    if (open) frame.focus(); else { if (opener && opener.focus && opener !== document.body) opener.focus(); else if (!button.hidden) button.focus({ preventScroll: true }); }
    tell(open ? "open" : "close");
  }
  /** A bubble next to the button: an answer, or a message that opens by itself. */
  function say(m) {
    from = m; bubble.hidden = !m; bubble.textContent = "";
    if (!m) return;
    var sender = m.name || config.name;
    var letter = el("span", { class: "face", text: sender.slice(0, 1).toUpperCase() }), face = letter;
    if (m.avatar && /^https:\/\//.test(m.avatar)) {
      face = el("img", { class: "face", alt: "" });
      // Gone, or the website doesn't allow pictures from there.
      face.addEventListener("error", function () { face.replaceWith(letter); });
      face.src = m.avatar;
    }
    var words = el("span", {}, [el("b", { text: sender }), el("span", { class: "t", text: m.text })]);
    bubble.appendChild(el("button", { class: "card", type: "button", on: function () { toggle(true, m.message); } }, [face, words]));
    bubble.appendChild(el("button", { class: "no", type: "button", "aria-label": "Dismiss", on: function () { if (m.stamp) keep("read", m.stamp); say(null); } }, [icon(X)]));
    bubble.style.animation = "none"; void bubble.offsetWidth; bubble.style.animation = "";
  }

  // -- Messages that open by themselves: once per browser, and not to someone who writes already --
  var timer = null;
  function prompts() {
    clearTimeout(timer);
    if (from && from.prompt) say(null);
    if (open || hidden || recall("key")) return;
    var here = location.pathname + location.search;
    var p = config.prompts.find(function (p) { return !shown[p.id] && !recall("seen:" + p.id) && (!p.page || here.indexOf(p.page) >= 0); });
    if (!p) return;
    timer = setTimeout(function () {
      if (open || from) return;
      shown[p.id] = true; keep("seen:" + p.id, "1");
      say({ prompt: true, name: p.sender && p.sender.name, avatar: p.sender && p.sender.avatar, text: p.body, message: { tm: "prompt", id: p.id } });
    }, p.seconds * 1000);
  }

  // -- The frame ---------------------------------------------------------------------
  window.addEventListener("message", function (e) {
    if (!frame || e.source !== frame.contentWindow || e.origin !== app || !e.data) return;
    var m = e.data;
    if (m.tm === "ready") {
      ready = true; clearTimeout(slow);
      if (trouble) { trouble.remove(); trouble = null; }
      frame.contentWindow.postMessage({ tm: "init", key: recall("key"), who: who, page: page(), visible: open }, app);
      waiting.splice(0).forEach(post);
    } else if (m.tm === "key") { keep("key", m.key); clearTimeout(timer); }
    else if (m.tm === "close") toggle(false);
    // Which conversation is open, to go on with it on the next page.
    else if (m.tm === "at") session("at", typeof m.id === "string" ? m.id : null);
    else if (m.tm === "unread") {
      if (m.count !== unread) { unread = m.count; count(); tell("unread", unread); }
      // Not again on every page, once they've waved it away.
      var stamp = m.news && m.news.id + ":" + m.news.at;
      if (m.news && !open && !hidden && recall("read") !== stamp) say({ name: m.news.name, avatar: m.news.avatar, text: m.news.text, message: { tm: "conversation", id: m.news.id }, stamp: stamp });
    }
  });

  // One-page websites change the address without loading anything.
  var last = location.href;
  function moved() {
    if (location.href === last || !config) return;
    last = location.href;
    // The title often follows a moment later.
    setTimeout(function () { post_page(); prompts(); }, 60);
  }
  if (window.navigation && navigation.addEventListener) navigation.addEventListener("navigatesuccess", moved);
  window.addEventListener("popstate", moved);
  setInterval(moved, 1000);
  function post_page() { if (frame) post({ tm: "page", page: page() }); }

  if (window.visualViewport) { visualViewport.addEventListener("resize", fit); visualViewport.addEventListener("scroll", fit); }
  window.addEventListener("resize", fit);

  // Another tab of this website: they wrote there, or signed out.
  window.addEventListener("storage", function (e) {
    if (e.key !== name("key") || !config || e.newValue === e.oldValue) return;
    // Not from under someone who is writing here.
    if (e.newValue && open) return;
    unload(); waiting = []; unread = 0; say(null); count();
    if (e.newValue || open) load();
  });

  // Links and buttons of the website that open the chat: href="#chat", or data-site-chat="open".
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || !e.target.closest) return;
    var at = e.target.closest("[data-site-chat],a[href='#chat']");
    if (!at || !config || (!at.hasAttribute("data-site-chat") && document.getElementById("chat"))) return;
    var what = (at.getAttribute("data-site-chat") || "open").split(":");
    if (!commands[what[0]]) return;
    e.preventDefault();
    run([what[0]].concat(what.length > 1 ? [what.slice(1).join(":")] : []));
  });

  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && open) toggle(false); });

  // -- SiteChat("open") and so on ------------------------------------------------------
  var commands = {
    open: function (text) { toggle(true, typeof text === "string" ? { tm: "write", text: text } : null); },
    close: function () { toggle(false); },
    toggle: function () { toggle(!open); },
    messages: function () { toggle(true, { tm: "view", view: "messages" }); },
    help: function () { toggle(true, { tm: "view", view: "help" }); },
    show: function () { hidden = false; count(); prompts(); },
    hide: function () { hidden = true; toggle(false); say(null); count(); },
    article: function (id) { toggle(true, { tm: "article", id: String(id) }); },
    identify: function (user) {
      // Websites that draw themselves anew say it many times over.
      if (JSON.stringify(user || null) === JSON.stringify(who)) return;
      who = user || null;
      if (frame) post({ tm: "who", who: who }); else if (who && who.hash) load();
    },
    // When someone signs out of the website, so that the next one starts empty.
    logout: function () {
      who = null; keep("key", null); unread = 0; toggle(false); say(null); count();
      keep("read", null); session("at", null); unload(); waiting = [];
    },
    on: function (event, f) { (listeners[event] = listeners[event] || []).push(f); },
    off: function (event, f) { listeners[event] = (listeners[event] || []).filter(function (x) { return x !== f; }); },
  };
  function run(args) {
    var command = commands[args[0]];
    if (!command) return console.warn("SiteChat: there is no \"" + args[0] + "\"");
    if (!config && args[0] !== "on" && args[0] !== "off") return void early.push(args);
    command.apply(null, [].slice.call(args, 1));
  }

  /** How it looks; asked again a few times when the network or the server falters. */
  function ask(tries) {
    var stop = window.AbortController && new AbortController(), timer = stop && setTimeout(function () { stop.abort(); }, 10000);
    return fetch(app + "/api/messenger/" + encodeURIComponent(key), { credentials: "omit", signal: stop ? stop.signal : undefined }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (c) { clearTimeout(timer); return c; }, function (e) {
      clearTimeout(timer);
      if (tries <= 0) throw e;
      return new Promise(function (go) {
        var wait = setTimeout(go, [30000, 10000, 3000, 1000][tries - 1]);
        window.addEventListener("online", function () { clearTimeout(wait); go(); }, { once: true });
      }).then(function () { return ask(tries - 1); });
    });
  }
  ask(4).then(function (c) {
    if (c.state !== "on") return console.warn("SiteChat: the chat is turned off, or the key isn't right.");
    var here = location.hostname;
    if (c.domains.length && here !== "localhost" && here !== "127.0.0.1" &&
      !c.domains.some(function (d) { return here === d || here.slice(-d.length - 1) === "." + d; }))
      return console.warn("SiteChat: " + here + " isn't on the list of websites for this chat.");
    config = c;
    function start() {
      draw();
      // They had it open on the page before.
      if (session("open") && !hidden && !small.matches) toggle(true, session("at") ? { tm: "conversation", id: session("at") } : null, true);
      early.splice(0).forEach(run);
      // Someone who wrote before may have an answer; someone signed in, from another device.
      if (recall("key") || (who && who.hash)) load();
      prompts();
    }
    if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
  }).catch(function (e) { console.warn("SiteChat: the chat couldn't be loaded.", e); });
  window.SiteChat = function () { run(arguments); };
})();
