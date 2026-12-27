// The opening film over the page until the app is ready. In a file of its own, because the page allows no inline scripts.
(function () {
  var splash = document.getElementById("app-splash");
  var shown = Date.now(), first = false, film = null, waiting = 0;
  try {
    var inApp = document.referrer.indexOf("android-app://com.gurava947.inchat") === 0 || window.matchMedia("(display-mode: standalone)").matches;
    var calm = window.matchMedia("(min-aspect-ratio: 3/4), (prefers-reduced-motion: reduce)").matches;
    if (inApp && !calm) {
      // The first time in the installed app the whole story is shown. After that only its round, and only until the app is there.
      first = !localStorage.getItem("inchat-story-seen");
      if (first) { localStorage.setItem("inchat-story-seen", "1"); splash.classList.add("is-first"); }
      // As one piece, because the service worker keeps whole files and the round needs to jump back.
      fetch("/brand/opening.mp4").then(function (answer) { return answer.ok ? answer.blob() : Promise.reject(); }).then(function (file) {
        if (splash.dataset.done) return;
        film = document.createElement("video");
        film.muted = true;
        film.playsInline = true;
        film.src = URL.createObjectURL(file) + (first ? "" : "#t=5");
        film.addEventListener("playing", function () { film.classList.add("is-on"); });
        film.addEventListener("ended", function () { if (!film || splash.dataset.done) return; film.currentTime = 5; film.play().catch(function () {}); });
        splash.appendChild(film);
        film.play().catch(function () {});
      }).catch(function () {});
    }
  } catch (e) {}
  window.__hideSplash = function () {
    if (!splash || splash.dataset.done || waiting) return;
    var leave = function () {
      // The story is told to its end, but nobody waits for a film that does not come.
      if (first && Date.now() - shown < 8000 && !(film && film.currentTime >= 5)) return;
      clearInterval(waiting);
      splash.dataset.done = "1";
      splash.classList.add("is-hidden");
      setTimeout(function () {
        splash.remove();
        if (!film) return;
        // Gives the phone's video decoder back at once. Left to the browser, it stays taken while people scroll.
        var link = film.src.split("#")[0];
        film.pause();
        film.removeAttribute("src");
        film.load();
        URL.revokeObjectURL(link);
        film = null;
      }, 400);
    };
    waiting = setInterval(leave, 100);
    leave();
  };
  setTimeout(window.__hideSplash, 20000);
})();
