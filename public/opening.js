// The logo over the page until the app is ready. In a file of its own, because the page allows no inline scripts.
(function () {
  var splash = document.getElementById("app-splash");
  window.__hideSplash = function () {
    if (!splash) return;
    var gone = splash;
    splash = null;
    gone.classList.add("is-hidden");
    setTimeout(function () { gone.remove(); }, 200);
  };
  setTimeout(window.__hideSplash, 20000);
})();
