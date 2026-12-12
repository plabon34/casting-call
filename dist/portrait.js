import * as THREE from './assets/three.module.min.js';

// The photograph stays in place until its WebGL counterpart is ready.
const main = document.querySelector('#cc-main');
const motion = matchMedia('(prefers-reduced-motion: no-preference) and (pointer: fine)');
let dispose = () => {};

function mount() {
  dispose();
  dispose = () => {};
  const hero = main.querySelector('.cc-landing');
  const frame = hero?.querySelector('.cc-landing-image');
  if (!frame || !motion.matches) return;
  const image = frame.querySelector('img');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  } catch {
    return;
  }

  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.filter = getComputedStyle(image).filter;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 20);
  camera.position.z = 3;
  const geometry = new THREE.PlaneGeometry(1, 1);
  const texture = new THREE.Texture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const portrait = new THREE.Mesh(geometry, material);
  scene.add(portrait);
  let animation = 0;

  function draw() {
    animation = 0;
    if (!image.naturalWidth || !frame.clientWidth || !frame.clientHeight) return;
    renderer.render(scene, camera);
    if (!canvas.parentNode) frame.append(canvas);
  }
  function resize() {
    if (!image.naturalWidth || !frame.clientHeight) return;
    camera.aspect = frame.clientWidth / frame.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(frame.clientWidth, frame.clientHeight, false);
    const height = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const width = height * camera.aspect;
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight) * 1.035;
    portrait.scale.set(image.naturalWidth * scale, image.naturalHeight * scale, 1);
    const [focalX, focalY] = getComputedStyle(image).objectPosition.split(' ').map(value => parseFloat(value) / 100);
    portrait.position.x = (portrait.scale.x - width) * (0.5 - focalX);
    portrait.position.y = (portrait.scale.y - height) * (focalY - 0.5);
    texture.needsUpdate = true;
    draw();
  }
  function tilt(event) {
    const rect = hero.getBoundingClientRect();
    portrait.rotation.y = event.type === 'pointerleave' ? 0 : ((event.clientX - rect.left) / rect.width - 0.5) * 0.04;
    portrait.rotation.x = event.type === 'pointerleave' ? 0 : ((event.clientY - rect.top) / rect.height - 0.5) * 0.025;
    if (!animation) animation = requestAnimationFrame(draw);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(frame);
  image.addEventListener('load', resize);
  hero.addEventListener('pointermove', tilt);
  hero.addEventListener('pointerleave', tilt);
  resize();
  dispose = () => {
    observer.disconnect();
    cancelAnimationFrame(animation);
    image.removeEventListener('load', resize);
    hero.removeEventListener('pointermove', tilt);
    hero.removeEventListener('pointerleave', tilt);
    canvas.remove();
    geometry.dispose();
    material.dispose();
    texture.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };
}
new MutationObserver(mount).observe(main, { childList: true });
motion.addEventListener('change', mount);
mount();
