// Before the app: a new version's files, and what to say when the app cannot start. In a file of its own, because the page
// allows no inline scripts (server/csp.mjs).
// If a file of the app cannot be loaded, what this browser kept of the app is thrown away, its files are asked for
// again from the server, and the page opens once more. If that does not help it says which file it was.
(function () {
  var busy = false;
  var ours = /\/app\//;
  function files() {
    return Array.prototype.map.call(document.querySelectorAll("script[src], link[href]"), function (item) { return item.src || item.href; }).filter(function (name) { return ours.test(name); });
  }
  function forget() {
    var kept = "caches" in window ? caches.keys().then(function (names) {
      return Promise.all(names.filter(function (name) { return name.indexOf("inchat-shell-") === 0; }).map(function (name) { return caches.delete(name); }));
    }) : Promise.resolve();
    var fresh = files().map(function (name) { return fetch(name, { cache: "reload" }).catch(function () {}); });
    return Promise.all([kept].concat(fresh));
  }
  function again() {
    if (busy) return;
    busy = true;
    var go = function () { location.reload(); };
    forget().then(go, go);
    setTimeout(go, 8000);
  }
  function ask(file) {
    if (window.__inchatStarted || document.getElementById("app-stuck")) return;
    var box = document.createElement("div");
    box.id = "app-stuck";
    box.setAttribute("role", "alert");
    box.innerHTML = "<p>INChat is not opening.</p><button type=\"button\">Try again</button><small></small>";
    box.children[1].onclick = again;
    document.body.appendChild(box);
    var note = box.children[2];
    if (!file) { note.textContent = "The connection is slow."; return; }
    var name = file.split("/").pop();
    note.textContent = name;
    fetch(file, { cache: "no-store" }).then(function (answer) { note.textContent = name + " \u00b7 " + answer.status + " \u00b7 " + (answer.headers.get("content-type") || "?"); }, function () { note.textContent = name + " \u00b7 no connection"; });
  }
  window.addEventListener("error", function (event) {
    var file = event.target && (event.target.src || event.target.href) || "";
    if (window.__inchatStarted) return;
    // An error inside the code itself: opening again would only repeat it, so it is shown.
    if (!file) { if (event.message) setTimeout(function () { ask(); var note = document.querySelector("#app-stuck small"); if (note) note.textContent = String(event.message).slice(0, 160); }, 1500); return; }
    if (navigator.onLine === false || !ours.test(file)) return;
    var tried = "1";
    try { tried = sessionStorage.getItem("inchat-repaired"); sessionStorage.setItem("inchat-repaired", "1"); } catch (e) {}
    if (tried) ask(file); else again();
  }, true);
  setTimeout(function () { ask(); }, 15000);
  // A sign-in kept on this device: the sign-in library is asked for now, with the app, because the app needs it first.
  try {
    var signIn = document.querySelector("meta[name=inchat-sign-in]");
    var kept = Object.keys(localStorage).some(function (key) { return /^sb-.+-auth-token(-code-verifier)?$/.test(key); });
    if (signIn && (kept || /access_token|refresh_token|[?&#]code=|type=recovery/.test(location.href))) {
      var early = document.createElement("link");
      early.rel = "modulepreload";
      early.href = signIn.content;
      document.head.appendChild(early);
    }
  } catch (e) {}
})();
