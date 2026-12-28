import * as THREE from 'three';

const palette = {
  navy: 0x171b36, blue: 0x4dc8d4, cyan: 0x74e8ed, mint: 0x74e8c1, coral: 0xff796e,
  yellow: 0xf4d264, lilac: 0xa994ff, pink: 0xf395b2, cream: 0xfff2d9,
  dark: 0x20223c, white: 0xfffdf7
};

function mat(color, roughness = .58, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function roundedBox(width, height, depth, radius, color) {
  // A sphere with a box-like silhouette keeps the stage art soft and toy-like.
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), mat(color));
  mesh.scale.set(width / 2, height / 2, depth / 2);
  return mesh;
}

function makeEye(parent, x, y, z, size, irisColor) {
  const white = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 12), mat(palette.white, .28));
  white.position.set(x, y, z); white.scale.z = .55; parent.add(white);
  const iris = new THREE.Mesh(new THREE.SphereGeometry(size * .52, 14, 10), mat(irisColor, .25));
  iris.position.set(x + size * .12, y - size * .02, z + size * .47); iris.scale.z = .42; parent.add(iris);
  const pupil = new THREE.Mesh(new THREE.SphereGeometry(size * .27, 12, 9), mat(0x16192d, .18));
  pupil.position.set(x + size * .14, y - size * .025, z + size * .67); pupil.scale.z = .35; parent.add(pupil);
  const shine = new THREE.Mesh(new THREE.SphereGeometry(size * .11, 8, 6), mat(0xffffff, .12));
  shine.position.set(x + size * .03, y + size * .17, z + size * .8); parent.add(shine);
  return { white, iris, pupil };
}

function makeCharacter(kind, x, name) {
  const root = new THREE.Group(); root.position.x = x;
  const body = new THREE.Group(); root.add(body);
  const isMint = kind === 'mint';
  const coat = isMint ? palette.mint : palette.coral;
  const belly = isMint ? palette.cream : 0xffc687;
  const scale = isMint ? 1 : .94;
  const coatMat = mat(coat);
  const torso = roundedBox(1.2 * scale, 1.45 * scale, .78, .2, coat); torso.material = coatMat;
  torso.position.y = 1.15; body.add(torso);
  const tummy = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat(belly));
  tummy.scale.set(.43 * scale, .52 * scale, .09); tummy.position.set(0, 1.08, .388); body.add(tummy);
  const head = new THREE.Group(); head.position.y = 1.8 * scale; body.add(head);
  const face = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), coatMat);
  face.scale.set(.66 * scale, .55 * scale, .48); head.add(face);
  const eyeY = .075 * scale;
  const leftEye = makeEye(head, -.25 * scale, eyeY, .395, .135 * scale, isMint ? 0x487da8 : 0x624e94);
  const rightEye = makeEye(head, .25 * scale, eyeY, .395, .135 * scale, isMint ? 0x487da8 : 0x624e94);
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), mat(0x542e45, .7));
  mouth.position.set(0, -.2 * scale, .445); mouth.scale.set(.12 * scale, .045 * scale, .045); head.add(mouth);
  const blushMat = mat(isMint ? 0xff9f9a : 0xf74f68);
  for (const side of [-1, 1]) {
    const blush = new THREE.Mesh(new THREE.SphereGeometry(.09 * scale, 12, 8), blushMat);
    blush.scale.y = .58; blush.position.set(side * .43 * scale, -.1 * scale, .365); head.add(blush);
  }
  const armMat = coatMat;
  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.SphereGeometry(.25 * scale, 16, 12), armMat);
    arm.scale.set(.5, 1.1, .7); arm.position.set(side * .64 * scale, 1.14, -.02); body.add(arm); arms.push(arm);
    const foot = roundedBox(.48 * scale, .22, .55, .1, isMint ? 0x438fa4 : 0x724c76);
    foot.position.set(side * .3 * scale, .28, .04); body.add(foot);
  }
  if (isMint) {
    const sideFin = new THREE.Mesh(new THREE.SphereGeometry(.22, 14, 10), mat(0x55b99c));
    sideFin.scale.set(.48, 1.2, .5); sideFin.position.set(-.63, .08, -.02); head.add(sideFin);
    sideFin.position.x = .63;
    const star = new THREE.Mesh(new THREE.IcosahedronGeometry(.095, 0), mat(palette.yellow, .35));
    star.position.set(.29, -.42, .43); head.add(star);
  } else {
    const tuft = new THREE.Mesh(new THREE.SphereGeometry(.2, 14, 10), mat(0xffa88a));
    tuft.scale.set(.62, 1.5, .6); tuft.rotation.z = -.4; tuft.position.set(-.43, .43, -.05); head.add(tuft);
  }
  const antenna = new THREE.Group();
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(.045, .065, .44, 10), mat(0x4a9b9e)); rod.position.y = .66; antenna.add(rod);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(.14, 14, 10), mat(palette.yellow, .28)); bulb.position.y = .9; antenna.add(bulb);
  head.add(antenna);
  const headphones = new THREE.Group();
  const band = new THREE.Mesh(new THREE.TorusGeometry(.52 * scale, .085, 10, 32, Math.PI), mat(palette.yellow, .4));
  band.rotation.z = Math.PI; band.position.set(0, .24 * scale, -.02); headphones.add(band);
  for (const side of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(.14, .14, .16, 16), mat(palette.yellow, .35));
    cup.rotation.z = Math.PI / 2; cup.position.set(side * .58 * scale, .05, -.015); headphones.add(cup);
  }
  head.add(headphones);
  const glasses = new THREE.Group();
  for (const side of [-1, 1]) {
    const frame = new THREE.Mesh(new THREE.TorusGeometry(.15 * scale, .035 * scale, 8, 18), mat(palette.yellow, .26, .2));
    frame.position.set(side * .25 * scale, eyeY, .44); glasses.add(frame);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(.17 * scale, .035 * scale, .035), mat(palette.yellow, .26, .2));
  bridge.position.set(0, eyeY, .44); glasses.add(bridge); head.add(glasses);
  const accessories = { antenna, headphones, glasses };
  const defaultAccessory = isMint ? 'antenna' : 'headphones';
  for (const [key, group] of Object.entries(accessories)) group.visible = key === defaultAccessory;
  root.userData = { body, head, mouth, arms, eyes: [leftEye, rightEye], coatMat, accessories, mood: 'idle', phase: Math.random() * 5, name };
  return root;
}

function makeWheel(scene) {
  const group = new THREE.Group(); group.position.set(3.25, 2.15, -.58);
  const colors = [palette.cyan || 0x74e8ed, palette.coral, palette.yellow, palette.lilac, 0x7ee2a8, 0xf28eb0, 0x5aa5e8, 0xf0a75c];
  const radius = .83;
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2;
    const a1 = ((i + 1) / 8) * Math.PI * 2;
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(Math.cos(a0) * radius, Math.sin(a0) * radius);
    shape.absarc(0, 0, radius, a0, a1, false); shape.lineTo(0, 0);
    const wedge = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: .09, bevelEnabled: false, curveSegments: 5 }), mat(colors[i], .4));
    wedge.position.z = -.02; group.add(wedge);
  }
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, .075, 10, 48), mat(palette.yellow, .38));
  rim.position.z = .13; group.add(rim);
  const hub = new THREE.Mesh(new THREE.SphereGeometry(.19, 16, 12), mat(palette.cream, .28)); hub.position.z = .17; group.add(hub);
  const pointer = new THREE.Mesh(new THREE.ConeGeometry(.13, .32, 3), mat(palette.cream));
  pointer.position.set(0, radius + .17, .16); pointer.rotation.z = Math.PI; group.add(pointer);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(.09, .13, 1.05, 14), mat(palette.lilac));
  post.position.set(0, -1.25, -.04); group.add(post);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(.38, .42, .16, 20), mat(palette.yellow));
  foot.position.set(0, -1.82, 0); group.add(foot);
  scene.add(group);
  return group;
}

function addStage(scene) {
  scene.background = new THREE.Color(0x1b1d3a);
  scene.fog = new THREE.Fog(0x1b1d3a, 8, 18);
  scene.add(new THREE.HemisphereLight(0xb9d8f7, 0x42314f, 2.1));
  const front = new THREE.DirectionalLight(0xffe5c8, 2.4); front.position.set(-3, 7, 6); scene.add(front);
  const fill = new THREE.PointLight(0x5bdde6, 70, 10); fill.position.set(-3, 3.4, 2); scene.add(fill);
  const warm = new THREE.PointLight(0xff7e79, 50, 9); warm.position.set(3, 3.2, 0); scene.add(warm);
  const backPanel = roundedBox(9.5, 5.4, .34, .2, 0x27243f); backPanel.position.set(0, 2.65, -1.85); scene.add(backPanel);
  const arch = new THREE.Mesh(new THREE.TorusGeometry(3.2, .13, 10, 70, Math.PI), mat(0x8b79d7, .32));
  arch.position.set(0, 2.2, -1.53); arch.rotation.z = Math.PI; scene.add(arch);
  const innerArch = new THREE.Mesh(new THREE.TorusGeometry(2.75, .055, 8, 64, Math.PI), mat(0x61cbd4, .32));
  innerArch.position.set(0, 2.17, -1.48); innerArch.rotation.z = Math.PI; scene.add(innerArch);
  for (let i = -5; i <= 5; i++) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(.07, 10, 8), mat(i % 2 ? palette.yellow : 0xffd8aa, .2));
    const x = i * .48;
    bulb.position.set(x, 2.18 + Math.sqrt(Math.max(0, 1 - (x / 2.9) ** 2)) * .63, -1.4); scene.add(bulb);
  }
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(.15, .18, 3.3, 12), mat(side < 0 ? palette.coral : 0x8272d7));
    post.position.set(side * 3.55, 1.7, -1.6); scene.add(post);
    for (let stripe = 0; stripe < 5; stripe++) {
      const drape = roundedBox(.33, .48, .38, .1, side < 0 ? 0x9a506b : 0x514b94);
      drape.position.set(side * (3.55 - stripe * .055), 2.95 - stripe * .54, -1.43); scene.add(drape);
    }
  }
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(3.7, 3.9, .3, 64), mat(0x343052, .42));
  floor.position.set(0, .05, -.05); scene.add(floor);
  const border = new THREE.Mesh(new THREE.TorusGeometry(3.62, .075, 10, 64), mat(palette.cyan, .3));
  border.rotation.x = Math.PI / 2; border.position.y = .21; scene.add(border);
  const center = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.7, .08, 48), mat(0x474064, .38)); center.position.set(0, .24, .05); scene.add(center);
  for (let i = -2; i <= 2; i++) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(.022, .015, 4.1), mat(0x777098, .7));
    line.position.set(i * .62, .285, .1); scene.add(line);
  }
  const wheel = makeWheel(scene);
  return wheel;
}

export function createStage(mount) {
  if (!mount) return null;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  } catch (error) {
    mount.innerHTML = '<div class="three-fallback"><span>✦</span><b>Yankı Sahnesi</b><small>Üç boyutlu sahne bu tarayıcıda açılamadı.</small></div>';
    return { render() {}, setMood() {}, spinWheel() {} };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setClearColor(0x000000, 0);
  mount.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, .1, 45);
  camera.position.set(0, 3.25, 9.5); camera.lookAt(0, 1.65, -.05);
  const wheel = addStage(scene);
  const characters = [
    makeCharacter('mint', -2.25, 'Mimo'),
    makeCharacter('coral', -.75, 'Pof'),
    makeCharacter('mint', .75, 'Lulu'),
    makeCharacter('coral', 2.25, 'Tıkır')
  ];
  scene.add(...characters);
  let active = true;
  let wheelVelocity = 0;
  let wheelTarget = 0;
  let previous = 0;
  let width = 0, height = 0;
  let focusedIndex = -1;
  const applyCamera = () => {
    const focusX = focusedIndex >= 0 ? characters[focusedIndex]?.position.x || 0 : 0;
    const narrow = width < 450;
    camera.position.set(focusX, narrow ? 3.55 : 3.25, focusedIndex >= 0 ? (narrow ? 8.2 : 7.4) : (narrow ? 10.8 : 9.5));
    camera.lookAt(focusX, 1.65, -.05);
    camera.updateProjectionMatrix();
  };
  const resize = () => {
    const nextWidth = Math.max(1, mount.clientWidth);
    const nextHeight = Math.max(1, mount.clientHeight);
    if (nextWidth === width && nextHeight === height) return;
    width = nextWidth; height = nextHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = width < 450 ? 39 : 34;
    applyCamera();
  };
  const resizeObserver = new ResizeObserver(resize); resizeObserver.observe(mount);
  const tick = time => {
    requestAnimationFrame(tick);
    if (!active || document.hidden) return;
    resize();
    const dt = Math.min(.06, (time - previous) / 1000 || .016); previous = time;
    characters.forEach((character, index) => {
      const data = character.userData;
      const idle = Math.sin(time * .0015 + data.phase) * .035;
      const talk = data.mood === 'talk' ? Math.abs(Math.sin(time * .018 + index * 2)) : 0;
      const happy = data.mood === 'happy' ? Math.abs(Math.sin(time * .009 + index)) : 0;
      const sad = data.mood === 'sad' ? 1 : 0;
      data.body.position.y = idle + happy * .22;
      data.body.rotation.z = (index === 0 ? 1 : -1) * (sad * .12);
      data.head.rotation.z = (index === 0 ? -1 : 1) * (idle * 1.3 + sad * .12);
      data.mouth.scale.y = .045 + talk * .19 + happy * .045;
      data.mouth.scale.x = .12 + talk * .08;
      data.arms[0].rotation.z = -.08 - talk * .18 - happy * .5 + sad * .32;
      data.arms[1].rotation.z = .08 + talk * .18 + happy * .5 - sad * .32;
    });
    if (wheelVelocity > 0) {
      wheel.rotation.z += wheelVelocity * dt;
      wheelVelocity = Math.max(0, wheelVelocity - dt * .43);
      if (wheelVelocity === 0) wheel.rotation.z = wheelTarget;
    }
    renderer.render(scene, camera);
  };
  requestAnimationFrame(tick);
  return {
    render() { active = true; resize(); },
    pause() { active = false; },
    setMood(index, mood) { const c = characters[index]; if (c) c.userData.mood = mood; },
    focusPlayer(index) {
      focusedIndex = index >= 0 && index < characters.length ? index : -1;
      characters.forEach((character, slot) => character.scale.setScalar(focusedIndex < 0 || slot === focusedIndex ? 1.12 : .83));
      applyCamera();
    },
    clearFocus() {
      focusedIndex = -1;
      characters.forEach(character => character.scale.setScalar(1));
      applyCamera();
    },
    setAppearance(index, appearance = {}) {
      const c = characters[index]; if (!c) return;
      const colors = { mint:0x74e8c1, coral:0xff796e, violet:0xa994ff, sun:0xf4d264, sky:0x65c9e8, berry:0xe782bd };
      c.userData.coatMat.color.setHex(colors[appearance.color] || colors.mint);
      for (const [key, group] of Object.entries(c.userData.accessories)) group.visible = key === (appearance.accessory || 'antenna');
    },
    spinWheel() { wheelVelocity = 14 + Math.random() * 4; wheelTarget = wheel.rotation.z + 5 * Math.PI + Math.random() * Math.PI * 2; }
  };
}

export function stageMoods(stages, index, mood) {
  for (const stage of stages) stage?.setMood(index, mood);
}
