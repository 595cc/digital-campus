import '../styles/base.css';

const emblem = document.getElementById('school-toggle');
const schoolName = document.getElementById('school-name');
function showSchoolName(open) {
  schoolName.hidden = !open;
  emblem.setAttribute('aria-expanded', String(open));
}
emblem.addEventListener('click', () => showSchoolName(schoolName.hidden));
document.addEventListener('pointerdown', event => {
  if (!schoolName.hidden && !event.target.closest('.identity')) showSchoolName(false);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || schoolName.hidden) return;
  event.stopImmediatePropagation();
  showSchoolName(false);
  emblem.focus({ preventScroll: true });
}, true);

async function launch() {
  try {
    const { App } = await import('./core/App.js');
    const app = new App(document.querySelector('#scene'));
    window.__app = app;
    app.start();
  } catch (error) {
    console.error(error);
    document.querySelector('.spinner').hidden = true;
    document.getElementById('progress').textContent = '场景未能加载，请确认已启用 WebGL 2 并刷新页面。';
  }
}
launch();
