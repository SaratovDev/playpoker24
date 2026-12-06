import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * 3D-сцена товара: фишка на пьедестале в бархате.
 *
 * Одна сцена на карточку магазина. Параметры (надписи, цвета) приходят из
 * каталога, поэтому новый товар = новая строка в базе, а не новый код.
 *
 * Важные компромиссы ради телефона:
 *  - рисуем только пока карточка на экране (IntersectionObserver);
 *  - при «уменьшить движение» рисуем один кадр и останавливаемся;
 *  - если WebGL недоступен — показываем градиент с названием, магазин живёт.
 */

export interface ChipSceneProps {
  /** Две строки на лицевой стороне: «GOLD» / «BANNER». */
  face: [string, string];
  /** Надпись на обратной стороне. */
  back: string;
  /** Текст по ободу. */
  rim: string;
  /** Гравировка на пьедестале. */
  engraving: string;
  /** Акцентный цвет: золото, неон, изумруд. */
  accent: string;
  /** Цвет бархата под фишкой. */
  velvet: string;
  className?: string;
}

const FONT = 'Georgia, "Times New Roman", serif';
const BG = 0x080506;

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Подбирает кегль так, чтобы текст влез в ширину. */
function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  start: number,
  weight = 'bold',
): number {
  let size = start;
  ctx.font = `${weight} ${size}px ${FONT}`;
  while (ctx.measureText(text).width > maxWidth && size > 12) {
    size -= 2;
    ctx.font = `${weight} ${size}px ${FONT}`;
  }
  return size;
}

function makeVelvetNoise(): THREE.Texture {
  const small = document.createElement('canvas');
  small.width = small.height = 64;
  const smallCtx = small.getContext('2d')!;
  const image = smallCtx.createImageData(64, 64);
  for (let index = 0; index < 64 * 64; index += 1) {
    const value = (Math.random() * 255) | 0;
    image.data[index * 4] = value;
    image.data[index * 4 + 1] = value;
    image.data[index * 4 + 2] = value;
    image.data[index * 4 + 3] = 255;
  }
  smallCtx.putImageData(image, 0, 0);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, 512, 512);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(14, 14);
  texture.anisotropy = 4;
  return texture;
}

/** Общий фон фишки: бархат, восемь меток и золотые кольца. */
function paintVelvetBase(
  ctx: CanvasRenderingContext2D,
  size: number,
  velvet: string,
  accent: string,
): void {
  const center = size / 2;
  const radius = size / 2;

  ctx.fillStyle = velvet;
  ctx.fillRect(0, 0, size, size);

  const radial = ctx.createRadialGradient(
    center - radius * 0.22,
    center - radius * 0.28,
    radius * 0.04,
    center,
    center,
    radius,
  );
  radial.addColorStop(0, 'rgba(255,190,210,0.16)');
  radial.addColorStop(0.45, 'rgba(255,190,210,0.02)');
  radial.addColorStop(1, 'rgba(0,0,0,0.65)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(center, center);
  for (let index = 0; index < 8; index += 1) {
    ctx.save();
    ctx.rotate((index * Math.PI * 2) / 8);
    roundRect(ctx, -radius * 0.072, -radius * 0.945, radius * 0.144, radius * 0.135, radius * 0.03);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  ctx.beginPath();
  ctx.arc(center, center, radius * 0.745, 0, Math.PI * 2);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = radius * 0.013;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(center, center, radius * 0.7, 0, Math.PI * 2);
  ctx.globalAlpha = 0.32;
  ctx.lineWidth = radius * 0.005;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function makeFaceTexture(
  lines: [string, string],
  velvet: string,
  accent: string,
): THREE.Texture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const center = size / 2;
  const radius = size / 2;

  paintVelvetBase(ctx, size, velvet, accent);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxWidth = radius * 1.02;
  const sizeA = fitFont(ctx, lines[0], maxWidth, 190);
  const sizeB = fitFont(ctx, lines[1], maxWidth, 190);
  const fontSize = Math.min(sizeA, sizeB);
  ctx.font = `bold ${fontSize}px ${FONT}`;

  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillText(lines[0], center, center - radius * 0.19 + 5);
  ctx.fillText(lines[1], center, center + radius * 0.19 + 5);

  ctx.fillStyle = accent;
  ctx.fillText(lines[0], center, center - radius * 0.19);
  ctx.fillText(lines[1], center, center + radius * 0.19);

  ctx.beginPath();
  ctx.moveTo(center - radius * 0.3, center);
  ctx.lineTo(center - radius * 0.06, center);
  ctx.moveTo(center + radius * 0.06, center);
  ctx.lineTo(center + radius * 0.3, center);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = radius * 0.008;
  ctx.stroke();
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeBackTexture(text: string, velvet: string, accent: string): THREE.Texture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const center = size / 2;
  const radius = size / 2;

  paintVelvetBase(ctx, size, velvet, accent);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxWidth = radius * 1.18;
  let fontSize = 200;
  ctx.font = `italic bold ${fontSize}px ${FONT}`;
  while (ctx.measureText(text).width > maxWidth && fontSize > 20) {
    fontSize -= 4;
    ctx.font = `italic bold ${fontSize}px ${FONT}`;
  }

  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillText(text, center, center + 7);
  ctx.fillStyle = accent;
  ctx.fillText(text, center, center);
  ctx.fillStyle = 'rgba(255,245,215,0.35)';
  ctx.fillText(text, center, center - 3);

  ctx.beginPath();
  ctx.moveTo(center - radius * 0.34, center + radius * 0.3);
  ctx.lineTo(center - radius * 0.07, center + radius * 0.3);
  ctx.moveTo(center + radius * 0.07, center + radius * 0.3);
  ctx.lineTo(center + radius * 0.34, center + radius * 0.3);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = radius * 0.007;
  ctx.stroke();
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeRimTexture(text: string, velvet: string, accent: string): THREE.Texture {
  const width = 4096;
  const height = 192;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = velvet;
  ctx.fillRect(0, 0, width, height);

  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, 'rgba(0,0,0,0.55)');
  gradient.addColorStop(0.42, 'rgba(255,200,220,0.06)');
  gradient.addColorStop(0.58, 'rgba(255,200,220,0.06)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  ctx.font = `bold 100px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillText(text, width / 2, height * 0.5 + 4);
  ctx.fillStyle = accent;
  ctx.fillText(text, width / 2, height * 0.5);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.repeat.x = 2;
  texture.anisotropy = 4;
  return texture;
}

function makeEngravingTexture(text: string, accent: string): THREE.Texture {
  const width = 1024;
  const height = 180;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const size = fitFont(ctx, text, width * 0.86, 130);
  ctx.font = `bold ${size}px ${FONT}`;
  ctx.fillStyle = 'rgba(0,0,0,0.95)';
  ctx.fillText(text, width / 2, height / 2 + 4);
  ctx.fillStyle = accent;
  ctx.fillText(text, width / 2, height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Собирает сцену в контейнер и возвращает функцию остановки.
 * Всё создаётся внутри: React только даёт div и параметры.
 */
function buildScene(host: HTMLDivElement, props: ChipSceneProps): () => void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.setSize(host.clientWidth, host.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = 'block';
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 10, 22);

  const camera = new THREE.PerspectiveCamera(
    42,
    host.clientWidth / Math.max(1, host.clientHeight),
    0.1,
    100,
  );
  camera.position.set(0, 2.5, 5.5);
  camera.lookAt(0, 1.4, 0);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  scene.add(new THREE.HemisphereLight(0xffd9e6, 0x1a0a10, 0.3));

  const key = new THREE.DirectionalLight(0xfff0e0, 3);
  key.position.set(3.5, 6, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 20;
  key.shadow.camera.left = -4.5;
  key.shadow.camera.right = 4.5;
  key.shadow.camera.top = 4.5;
  key.shadow.camera.bottom = -4.5;
  key.shadow.bias = -0.0006;
  scene.add(key);

  const rimLight = new THREE.DirectionalLight(0xff4d7a, 2.2);
  rimLight.position.set(-5, 2.5, -3);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0x8a5cff, 1.1);
  fillLight.position.set(4, 2, -4);
  scene.add(fillLight);

  const spark = new THREE.PointLight(0xffd9a0, 22, 10, 2);
  spark.position.set(0, 2.2, 1.7);
  scene.add(spark);

  const velvetBase = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(props.velvet),
    roughness: 0.93,
    metalness: 0,
    sheen: 1,
    sheenRoughness: 0.35,
    sheenColor: new THREE.Color(props.accent),
    bumpMap: makeVelvetNoise(),
    bumpScale: 0.25,
  });

  const pedestalMaterial = new THREE.MeshStandardMaterial({
    color: 0x14100f,
    roughness: 0.34,
    metalness: 0.85,
  });

  const pedestal = new THREE.Group();
  const addPart = (geometry: THREE.BufferGeometry, y: number, radius: number): void => {
    const mesh = new THREE.Mesh(geometry, pedestalMaterial);
    mesh.position.y = y;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    pedestal.add(mesh);
    void radius;
  };

  addPart(new THREE.CylinderGeometry(1.45, 1.55, 0.1, 96), 0.05, 1.5);
  addPart(new THREE.CylinderGeometry(1.2, 1.2, 0.5, 96), 0.35, 1.2);
  addPart(new THREE.CylinderGeometry(1.32, 1.32, 0.08, 96), 0.64, 1.32);
  scene.add(pedestal);

  const engravingMaterial = new THREE.MeshStandardMaterial({
    map: makeEngravingTexture(props.engraving, props.accent),
    transparent: true,
    depthWrite: false,
    metalness: 0.9,
    roughness: 0.28,
    emissive: new THREE.Color(props.accent),
    emissiveIntensity: 0.5,
    side: THREE.DoubleSide,
  });
  const engraving = new THREE.Mesh(
    new THREE.CylinderGeometry(1.203, 1.203, 0.26, 72, 1, true, -0.475, 0.95),
    engravingMaterial,
  );
  engraving.position.y = 0.35;
  scene.add(engraving);

  const chipPivot = new THREE.Group();
  scene.add(chipPivot);

  const chip = new THREE.Group();
  chip.rotation.x = Math.PI / 2;
  chip.position.y = 1.73;
  chipPivot.add(chip);

  const CHIP_R = 1;
  const CHIP_T = 0.2;

  const rimMaterial = velvetBase.clone();
  rimMaterial.map = makeRimTexture(props.rim, props.velvet, props.accent);
  rimMaterial.color.set(0xffffff);

  const faceMaterial = velvetBase.clone();
  faceMaterial.map = makeFaceTexture(props.face, props.velvet, props.accent);
  faceMaterial.color.set(0xffffff);

  const backMaterial = velvetBase.clone();
  backMaterial.map = makeBackTexture(props.back, props.velvet, props.accent);
  backMaterial.color.set(0xffffff);

  const rim = new THREE.Mesh(new THREE.CylinderGeometry(CHIP_R, CHIP_R, CHIP_T, 160, 1, true), rimMaterial);
  rim.castShadow = true;
  rim.receiveShadow = true;
  chip.add(rim);

  const topGeometry = new THREE.CircleGeometry(CHIP_R, 160);
  topGeometry.rotateX(-Math.PI / 2);
  const frontFace = new THREE.Mesh(topGeometry, faceMaterial);
  frontFace.position.y = CHIP_T / 2;
  frontFace.castShadow = true;
  chip.add(frontFace);

  const bottomGeometry = new THREE.CircleGeometry(CHIP_R, 160);
  bottomGeometry.rotateX(Math.PI / 2);
  bottomGeometry.rotateY(Math.PI);
  const backFace = new THREE.Mesh(bottomGeometry, backMaterial);
  backFace.position.y = -CHIP_T / 2;
  backFace.castShadow = true;
  chip.add(backFace);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(14, 48),
    new THREE.MeshStandardMaterial({ color: 0x0a0608, roughness: 1, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Блюм только на широких экранах: на телефоне он съедает кадры.
  const useBloom = host.clientWidth >= 360 && !reduced;
  let composer: EffectComposer | null = null;
  let bloom: UnrealBloomPass | null = null;

  if (useBloom) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(
      new THREE.Vector2(host.clientWidth, host.clientHeight),
      0.28,
      0.55,
      0.9,
    );
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  const fitCamera = (): void => {
    const aspect = host.clientWidth / Math.max(1, host.clientHeight);
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const distanceWidth = 4 / (2 * Math.tan(vFov / 2) * aspect);
    const distanceHeight = 3.4 / (2 * Math.tan(vFov / 2));
    const distance = Math.max(distanceWidth, distanceHeight, 4.5);

    const direction = new THREE.Vector3(0, 0.25, 0.97).normalize();
    camera.position.set(0, 1.4, 0).addScaledVector(direction, distance);
    camera.lookAt(0, 1.4, 0);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  };
  fitCamera();

  const resize = (): void => {
    const width = host.clientWidth;
    const height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height);
    if (composer) composer.setSize(width, height);
    if (bloom) bloom.setSize(width, height);
    fitCamera();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);

  let frame = 0;
  let visible = true;
  const clock = new THREE.Clock();

  const renderFrame = (): void => {
    const time = clock.getElapsedTime();
    chipPivot.rotation.y = time * 0.34;
    chip.position.y = 1.73 + Math.sin(time * 1.05) * 0.025;
    engravingMaterial.emissiveIntensity = 0.42 + Math.sin(time * 1.6) * 0.14;
    spark.position.x = Math.sin(time * 0.55) * 2;
    spark.position.z = Math.cos(time * 0.55) * 2 + 0.4;
    spark.position.y = 1.9 + Math.sin(time * 0.9) * 0.35;

    if (composer) composer.render();
    else renderer.render(scene, camera);
  };

  const loop = (): void => {
    if (!visible) {
      frame = 0;
      return;
    }
    renderFrame();
    frame = requestAnimationFrame(loop);
  };

  if (reduced) {
    renderFrame();
  } else {
    frame = requestAnimationFrame(loop);
  }

  const intersection = new IntersectionObserver((entries) => {
    const entry = entries[0];
    if (!entry) return;
    visible = entry.isIntersecting;
    if (visible && !reduced && frame === 0) frame = requestAnimationFrame(loop);
  });
  intersection.observe(host);

  return () => {
    cancelAnimationFrame(frame);
    intersection.disconnect();
    observer.disconnect();
    renderer.dispose();
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
  };
}

export function ChipScene(props: ChipSceneProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cleanup: (() => void) | null = null;
    let failed = false;

    try {
      cleanup = buildScene(host, props);
    } catch {
      failed = true;
      host.dataset.failed = 'true';
    }

    return () => {
      if (failed) return;
      cleanup?.();
    };
    // Сцену пересобираем только при смене товара: параметры внутри неизменны.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    props.face[0],
    props.face[1],
    props.back,
    props.rim,
    props.engraving,
    props.accent,
    props.velvet,
  ]);

  return (
    <div
      ref={hostRef}
      className={props.className ? `chip-scene ${props.className}` : 'chip-scene'}
      aria-hidden="true"
    />
  );
}
