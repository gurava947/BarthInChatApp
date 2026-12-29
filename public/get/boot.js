// Before the install page is drawn: day or night and the language, as the app keeps them (src/utils/keptPrefs.ts). In a
// file of its own, because the page allows no inline scripts (server/csp.mjs).
(function () {
  var kept = {};
  try { kept = JSON.parse(localStorage.getItem("inchat-prefs") || "{}"); } catch (error) { /* nothing kept */ }
  var mode = kept.themeMode, hour = new Date().getHours();
  var night = mode === "dark" || (mode !== "light" && (mode === "schedule" ? hour >= 19 || hour < 7 : matchMedia("(prefers-color-scheme: dark)").matches));
  var root = document.documentElement;
  root.classList.toggle("theme-dark", night);
  root.lang = kept.language || (/^te\b/i.test((navigator.languages || [navigator.language]).join(" ")) ? "te" : "en");
})();
