(async function () {
  const App = await window.App.ready;
  document.querySelectorAll('.js-mail').forEach((a) => {
    a.textContent = App.config.supportEmail;
    a.href = 'mailto:' + App.config.supportEmail;
  });
  document.querySelectorAll('.js-site').forEach((el) => (el.textContent = App.config.siteName));
  document.querySelectorAll('.js-date').forEach((el) => (el.textContent = new Date(document.lastModified).toLocaleDateString()));
})();
