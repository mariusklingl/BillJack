// Sets data-theme on <html> before the first paint, so the page never flashes the wrong
// theme. A separate same-origin file instead of an inline script: the Content-Security-Policy
// forbids inline scripts (docs/security.md). Keep in sync with ui/theme/theme.ts
// (a test runs this file against the same cases).
(function () {
  function storedChoice() {
    try {
      return localStorage.getItem('billjack.theme');
    } catch {
      return null;
    }
  }
  var choice = storedChoice();
  var dark =
    choice === 'dark' ||
    (choice !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
