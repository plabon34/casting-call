import { Matrix4, Euler } from './assets/three.module.min.js';

const main = document.querySelector('#cc-main');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = matchMedia('(pointer: fine)');
let unmount = () => {};

function mount() {
  unmount();
  unmount = () => {};
  const carousel = main.querySelector('.cc-casting-carousel');
  if (!carousel) return;
  const track = carousel.querySelector('.cc-slide-track');
  const slides = [...track.children];
  const play = carousel.querySelector('[data-slide="play"]');
  const position = carousel.querySelector('[data-position]');
  const previews = carousel.querySelectorAll('[data-preview]');
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const matrix = new Matrix4();
  const rotation = new Euler();
  let index = 0;
  let timer;
  let start;
  let paused = reducedMotion.matches;
  let hovering = false;

  function schedule() {
    clearTimeout(timer);
    play.textContent = paused ? '▶' : 'Ⅱ';
    play.setAttribute('aria-label', paused ? 'Play slideshow' : 'Pause slideshow');
    if (!paused && !hovering && !document.hidden) timer = setTimeout(() => advance(1), 6000);
  }
  function advance(direction) {
    slides[index].querySelector('img').style.removeProperty('transform');
    index = (index + direction + slides.length) % slides.length;
    track.style.transform = 'translateX(-' + (100 * index) + '%)';
    slides.forEach((slide, i) => slide.setAttribute('aria-hidden', String(i !== index)));
    position.textContent = (index + 1) + ' / ' + slides.length;
    for (const preview of previews) {
      const nextIndex = (index + Number(preview.dataset.preview)) % slides.length;
      preview.querySelector('img').src = slides[nextIndex].querySelector('img').src;
      preview.setAttribute('aria-label', 'Show portrait ' + (nextIndex + 1));
    }
    schedule();
  }
  function manual(direction) {
    paused = true;
    advance(direction);
  }
  carousel.addEventListener('click', event => {
    const preview = event.target.closest('[data-preview]');
    if (preview) return manual(Number(preview.dataset.preview));
    const action = event.target.closest('[data-slide]')?.dataset.slide;
    if (action === 'play') { paused = !paused; schedule(); }
    if (action === 'prev') manual(-1);
    if (action === 'next') manual(1);
  }, options);
  carousel.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    manual(event.key === 'ArrowLeft' ? -1 : 1);
  }, options);
  carousel.addEventListener('pointerdown', event => {
    if (event.target.closest('button')) return;
    start = [event.clientX, event.clientY];
    carousel.setPointerCapture(event.pointerId);
  }, options);
  carousel.addEventListener('pointercancel', () => { start = null; }, options);
  carousel.addEventListener('pointerup', event => {
    if (!start) return;
    const dx = event.clientX - start[0];
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(event.clientY - start[1])) manual(dx < 0 ? 1 : -1);
    start = null;
  }, options);
  carousel.addEventListener('pointerenter', event => { hovering = event.pointerType === 'mouse'; schedule(); }, options);
  carousel.addEventListener('pointerleave', () => {
    hovering = false;
    slides[index].querySelector('img').style.removeProperty('transform');
    schedule();
  }, options);
  carousel.addEventListener('pointermove', event => {
    if (reducedMotion.matches || !finePointer.matches || event.pointerType !== 'mouse') return;
    const bounds = carousel.getBoundingClientRect();
    rotation.set((0.5 - (event.clientY - bounds.top) / bounds.height) * 0.035,
      ((event.clientX - bounds.left) / bounds.width - 0.5) * 0.04, 0);
    matrix.makeRotationFromEuler(rotation);
    slides[index].querySelector('img').style.transform = 'perspective(900px) scale(1.035) matrix3d(' + matrix.elements.join(',') + ')';
  }, options);
  carousel.addEventListener('focusin', event => {
    if (event.target.matches(':focus-visible')) { paused = true; schedule(); }
  }, options);
  reducedMotion.addEventListener('change', () => {
    paused = reducedMotion.matches;
    slides[index].querySelector('img').style.removeProperty('transform');
    schedule();
  }, options);
  document.addEventListener('visibilitychange', schedule, options);
  schedule();
  unmount = () => { clearTimeout(timer); controller.abort(); };
}
new MutationObserver(mount).observe(main, { childList: true });
mount();
