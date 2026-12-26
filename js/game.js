import * as THREE from "three";

/* ঢাকা স্ট্রিটস 3D — নিজস্ব ওপেন-ওয়ার্ল্ড গেম */
const bn = n => String(Math.round(n)).replace(/\d/g, d => "০১২৩৪৫৬৭৮৯"[d]);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.domElement.className = "game";
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b5d9);
scene.fog = new THREE.Fog(0x87b5d9, 90, 260);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 500);

scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x3f5a3a, 0.95));
const sun = new THREE.DirectionalLight(0xfff2d9, 1.9);
sun.position.set(70, 110, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -90; sun.shadow.camera.right = 90;
sun.shadow.camera.top = 90; sun.shadow.camera.bottom = -90;
scene.add(sun);

/* ---------- শহর ---------- */
const CITY = 220, BLOCK = 44, ROAD = 14;
const colliders = []; // {x,z,hw,hd}
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(CITY * 2, CITY * 2),
  new THREE.MeshLambertMaterial({ color: 0x4a7c59 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const roadMat = new THREE.MeshLambertMaterial({ color: 0x2b2f36 });
const lineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
for (let i = -2; i <= 2; i++) {
  const p = i * BLOCK;
  for (const vertical of [true, false]) {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(vertical ? ROAD : CITY * 2, vertical ? CITY * 2 : ROAD), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(vertical ? p : 0, 0.02, vertical ? 0 : p);
    road.receiveShadow = true;
    scene.add(road);
    for (let d = -CITY; d < CITY; d += 8) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(vertical ? 0.35 : 3.4, vertical ? 3.4 : 0.35), lineMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(vertical ? p : d, 0.04, vertical ? d : p);
      scene.add(dash);
    }
  }
}

const buildingColors = [0xb45309, 0x9a3412, 0x78716c, 0xa16207, 0x0f766e, 0x1d4ed8, 0xbe185d, 0x6d28d9, 0xc2410c, 0x57534e];
const windowMat = new THREE.MeshBasicMaterial({ color: 0xfde68a });
function makeBuilding(x, z) {
  const w = rand(11, 17), d = rand(11, 17), h = rand(12, 46);
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({ color: pick(buildingColors) }));
  body.position.y = h / 2;
  body.castShadow = body.receiveShadow = true;
  g.add(body);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.7, 0.8, d + 0.7),
    new THREE.MeshLambertMaterial({ color: 0x292524 }));
  roof.position.y = h + 0.4;
  g.add(roof);
  const cols = Math.floor(w / 3), rows = Math.floor(h / 4);
  const winGeo = new THREE.PlaneGeometry(1.15, 1.5);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (Math.random() < 0.35) continue;
    const win = new THREE.Mesh(winGeo, windowMat);
    win.position.set(-w / 2 + 1.8 + c * 3, 2.6 + r * 4, d / 2 + 0.03);
    g.add(win);
  }
  g.position.set(x, 0, z);
  scene.add(g);
  colliders.push({ x, z, hw: w / 2 + 0.6, hd: d / 2 + 0.6 });
}
for (let bx = -2; bx < 2; bx++) for (let bz = -2; bz < 2; bz++) {
  const cx = bx * BLOCK + BLOCK / 2, cz = bz * BLOCK + BLOCK / 2;
  makeBuilding(cx - 9, cz - 9);
  makeBuilding(cx + 9, cz + 9);
  if (Math.random() < 0.75) makeBuilding(cx + 9, cz - 9);
  if (Math.random() < 0.75) makeBuilding(cx - 9, cz + 9);
}
/* কার্জন হল-ধাঁচের লাল ভবন (নিজস্ব মডেল) */
(function curzon() {
  const g = new THREE.Group();
  const red = new THREE.MeshLambertMaterial({ color: 0x991b1b });
  const cream = new THREE.MeshLambertMaterial({ color: 0xf5e6c8 });
  const main = new THREE.Mesh(new THREE.BoxGeometry(34, 13, 15), red);
  main.position.y = 6.5; main.castShadow = true; g.add(main);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(6.4, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), cream);
  dome.position.y = 13; g.add(dome);
  for (const sx of [-14, 14]) {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.9, 17, 12), red);
    tower.position.set(sx, 8.5, 0); tower.castShadow = true; g.add(tower);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), cream);
    cap.position.set(sx, 17, 0); g.add(cap);
  }
  for (let i = -4; i <= 4; i++) {
    const arch = new THREE.Mesh(new THREE.PlaneGeometry(2, 4.6), windowMat);
    arch.position.set(i * 3.6, 4.4, 7.56); g.add(arch);
  }
  g.position.set(0, 0, -BLOCK * 1.5);
  scene.add(g);
  colliders.push({ x: 0, z: -BLOCK * 1.5, hw: 17.6, hd: 8.1 });
})();
/* গাছ ও ল্যাম্প */
const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5b3a1e });
const leafMat = new THREE.MeshLambertMaterial({ color: 0x2f7d32 });
for (let i = 0; i < 90; i++) {
  const x = rand(-CITY + 8, CITY - 8), z = rand(-CITY + 8, CITY - 8);
  if (Math.abs(x % BLOCK) < ROAD / 2 + 2 || Math.abs(z % BLOCK) < ROAD / 2 + 2) continue;
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 2.6, 7), trunkMat);
  trunk.position.y = 1.3; trunk.castShadow = true; tree.add(trunk);
  const leaves = new THREE.Mesh(new THREE.SphereGeometry(rand(1.7, 2.6), 10, 8), leafMat);
  leaves.position.y = 4.1; leaves.castShadow = true; tree.add(leaves);
  tree.position.set(x, 0, z);
  scene.add(tree);
}

/* ---------- চরিত্র ---------- */
function makePerson(shirt, pants, skin = 0xc68642) {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.95, 0.42),
    new THREE.MeshLambertMaterial({ color: shirt }));
  torso.position.y = 1.25; torso.castShadow = true; g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 12),
    new THREE.MeshLambertMaterial({ color: skin }));
  head.position.y = 2.05; head.castShadow = true; g.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2.4),
    new THREE.MeshLambertMaterial({ color: 0x1c1917 }));
  hair.position.y = 2.1; g.add(hair);
  const limbs = {};
  for (const [name, x, y, len, color] of [
    ["armL", -0.48, 1.62, 0.85, shirt], ["armR", 0.48, 1.62, 0.85, shirt],
    ["legL", -0.2, 0.78, 0.8, pants], ["legR", 0.2, 0.78, 0.8, pants]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    const limb = new THREE.Mesh(new THREE.BoxGeometry(0.24, len, 0.26),
      new THREE.MeshLambertMaterial({ color }));
    limb.position.y = -len / 2; limb.castShadow = true;
    pivot.add(limb); g.add(pivot); limbs[name] = pivot;
  }
  g.userData.limbs = limbs;
  return g;
}
const player = makePerson(0xdc2626, 0x1e3a8a);
player.position.set(4, 0, 10);
scene.add(player);

/* পথচারী */
const peds = [];
for (let i = 0; i < 16; i++) {
  const p = makePerson(pick(buildingColors), pick([0x334155, 0x111827, 0x713f12, 0x365314]));
  const vertical = Math.random() < 0.5;
  const lane = pick([-2, -1, 0, 1, 2]) * BLOCK + (Math.random() < 0.5 ? -ROAD / 2 + 1.6 : ROAD / 2 - 1.6);
  p.position.set(vertical ? lane : rand(-CITY, CITY), 0, vertical ? rand(-CITY, CITY) : lane);
  scene.add(p);
  peds.push({ obj: p, vertical, dir: Math.random() < 0.5 ? 1 : -1, speed: rand(1.1, 2.1), phase: rand(0, 9) });
}

/* ---------- গাড়ি ---------- */
function makeCar(color, isPolice = false) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color: isPolice ? 0xf8fafc : color });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.72, 4.5), bodyMat);
  body.position.y = 0.72; body.castShadow = true; g.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.68, 2.25),
    new THREE.MeshLambertMaterial({ color: 0x172554 }));
  cabin.position.set(0, 1.36, -0.15); cabin.castShadow = true; g.add(cabin);
  if (isPolice) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.34, 4.52),
      new THREE.MeshLambertMaterial({ color: 0x1d4ed8 }));
    stripe.position.y = 0.72; g.add(stripe);
    const lightBar = new THREE.Group();
    const red = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.24, 0.5),
      new THREE.MeshBasicMaterial({ color: 0xef4444 }));
    red.position.x = -0.42;
    const blue = red.clone();
    blue.material = new THREE.MeshBasicMaterial({ color: 0x3b82f6 });
    blue.position.x = 0.42;
    lightBar.add(red, blue);
    lightBar.position.set(0, 1.86, -0.15);
    g.add(lightBar);
    g.userData.lightBar = lightBar;
  }
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 14);
  const wheelMat = new THREE.MeshLambertMaterial({ color: 0x111827 });
  g.userData.wheels = [];
  for (const [x, z] of [[-0.95, 1.5], [0.95, 1.5], [-0.95, -1.5], [0.95, -1.5]]) {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(x, 0.42, z);
    g.add(w); g.userData.wheels.push(w);
  }
  for (const x of [-0.68, 0.68]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.08),
      new THREE.MeshBasicMaterial({ color: 0xfef9c3 }));
    hl.position.set(x, 0.78, 2.27); g.add(hl);
  }
  return g;
}
const cars = [];
const carColors = [0xdc2626, 0x2563eb, 0xf59e0b, 0x16a34a, 0xe5e7eb, 0x111827, 0xdb2777, 0x0891b2];
for (let i = 0; i < 14; i++) {
  const car = makeCar(pick(carColors));
  const vertical = Math.random() < 0.5;
  const roadLine = pick([-2, -1, 0, 1, 2]) * BLOCK;
  const dir = Math.random() < 0.5 ? 1 : -1;
  const laneOff = dir * 3.4;
  car.position.set(vertical ? roadLine + laneOff : rand(-CITY, CITY), 0,
    vertical ? rand(-CITY, CITY) : roadLine - laneOff);
  car.rotation.y = vertical ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
  scene.add(car);
  cars.push({ obj: car, vertical, dir, speed: rand(9, 16), ai: true, heading: car.rotation.y, vel: 0 });
}
const police = { obj: makeCar(0xffffff, true), heading: 0, vel: 0, active: false };
police.obj.visible = false;
scene.add(police.obj);

/* ---------- গেম অবস্থা ---------- */
const state = {
  started: false, money: 500, health: 100, wanted: 0,
  inCar: null, vy: 0, grounded: true, walkPhase: 0,
  heading: 0, camYaw: 0, missionIdx: 0,
};
const keys = {};
addEventListener("keydown", e => { keys[e.code] = true; if (e.code === "KeyE") toggleCar(); });
addEventListener("keyup", e => keys[e.code] = false);
if ("ontouchstart" in window || navigator.maxTouchPoints > 0) document.body.classList.add("touch");

/* জয়স্টিক */
const joy = { x: 0, y: 0, active: false };
const joyEl = document.getElementById("joystick"), stickEl = document.getElementById("stick");
function joyMove(e) {
  const r = joyEl.getBoundingClientRect();
  let dx = (e.clientX - r.left - r.width / 2) / (r.width / 2);
  let dy = (e.clientY - r.top - r.height / 2) / (r.height / 2);
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  joy.x = dx; joy.y = dy;
  stickEl.style.left = 36 + dx * 34 + "px";
  stickEl.style.top = 36 + dy * 34 + "px";
}
joyEl.addEventListener("pointerdown", e => { joy.active = true; joyEl.setPointerCapture(e.pointerId); joyMove(e); });
joyEl.addEventListener("pointermove", e => joy.active && joyMove(e));
const joyEnd = () => { joy.active = false; joy.x = joy.y = 0; stickEl.style.left = "36px"; stickEl.style.top = "36px"; };
joyEl.addEventListener("pointerup", joyEnd);
joyEl.addEventListener("pointercancel", joyEnd);
let touchRun = false;
document.getElementById("btnRun").addEventListener("pointerdown", () => touchRun = true);
document.getElementById("btnRun").addEventListener("pointerup", () => touchRun = false);
document.getElementById("btnJump").addEventListener("pointerdown", jump);
document.getElementById("btnAction").addEventListener("pointerdown", toggleCar);
/* ক্যামেরা ঘোরানো (ড্র্যাগ) */
let dragging = false, lastX = 0;
renderer.domElement.addEventListener("pointerdown", e => { dragging = true; lastX = e.clientX; });
addEventListener("pointermove", e => {
  if (!dragging) return;
  state.camYaw -= (e.clientX - lastX) * 0.006;
  lastX = e.clientX;
});
addEventListener("pointerup", () => dragging = false);

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.style.opacity = 1;
  clearTimeout(t._h); t._h = setTimeout(() => t.style.opacity = 0, 2600);
}
function updateHud() {
  document.getElementById("money").textContent = "৳ " + bn(state.money);
  document.getElementById("stars").textContent = "★".repeat(state.wanted) + "☆".repeat(5 - state.wanted);
  document.getElementById("healthFill").style.width = Math.max(0, state.health) + "%";
}
function jump() {
  if (state.inCar || !state.grounded) return;
  state.vy = 7.2; state.grounded = false;
}
function toggleCar() {
  if (!state.started) return;
  if (state.inCar) {
    const car = state.inCar;
    player.position.set(car.obj.position.x + 2.2, 0, car.obj.position.z);
    player.visible = true;
    car.ai = false; car.vel = 0;
    state.inCar = null;
    document.querySelector("#btnAction small").textContent = "ওঠো";
    toast("গাড়ি থেকে নামলে");
    return;
  }
  let best = null, bestD = 4.2;
  for (const car of cars) {
    const d = car.obj.position.distanceTo(player.position);
    if (d < bestD) { bestD = d; best = car; }
  }
  if (!best) { toast("কাছে কোনো গাড়ি নেই"); return; }
  state.inCar = best;
  best.ai = false;
  player.visible = false;
  document.querySelector("#btnAction small").textContent = "নামো";
  toast("গাড়িতে উঠলে 🚗 চালাও!");
  if (state.wanted === 0 && Math.random() < 0.5) addWanted(1, "গাড়ি নেওয়ায় পুলিশ খবর পেয়েছে!");
}
function addWanted(n, msg) {
  state.wanted = Math.min(5, state.wanted + n);
  if (msg) toast("⭐ " + msg);
  updateHud();
}

/* ---------- মিশন ---------- */
const missionMarker = new THREE.Mesh(
  new THREE.CylinderGeometry(2.6, 2.6, 14, 24, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.32, side: THREE.DoubleSide }));
missionMarker.position.y = 7;
scene.add(missionMarker);
const missions = [
  { title: "মিশন ১: কার্জন হল", text: "লাল কার্জন হলের সামনে যাও", x: 0, z: -BLOCK * 1.5 + 13, reward: 300 },
  { title: "মিশন ২: প্যাকেজ পৌঁছাও", text: "গাড়ি নিয়ে হলুদ চিহ্নে প্যাকেজ পৌঁছাও", x: BLOCK, z: BLOCK, reward: 600, needCar: true },
  { title: "মিশন ৩: টিএসসি আড্ডা", text: "টিএসসি মোড়ে বন্ধুদের কাছে যাও", x: -BLOCK, z: 0, reward: 400 },
  { title: "মিশন ৪: রেস", text: "গাড়ি চালিয়ে শহরের অন্য প্রান্তে পৌঁছাও", x: BLOCK * 2, z: -BLOCK * 2, reward: 1000, needCar: true },
  { title: "মিশন ৫: হাসপাতাল", text: "জরুরি ওষুধ পৌঁছাও হলুদ চিহ্নে", x: -BLOCK * 2, z: BLOCK * 2, reward: 800 },
];
function setMission() {
  const m = missions[state.missionIdx % missions.length];
  document.getElementById("missionTitle").textContent = m.title;
  document.getElementById("missionText").textContent = m.text + " • পুরস্কার ৳" + bn(m.reward);
  missionMarker.position.x = m.x;
  missionMarker.position.z = m.z;
}
function checkMission() {
  const m = missions[state.missionIdx % missions.length];
  const pos = state.inCar ? state.inCar.obj.position : player.position;
  if (Math.hypot(pos.x - m.x, pos.z - m.z) < 4) {
    if (m.needCar && !state.inCar) { toast("এই মিশনে গাড়ি লাগবে 🚗"); return; }
    state.money += m.reward;
    state.health = Math.min(100, state.health + 25);
    toast("🎉 মিশন শেষ! +৳" + bn(m.reward));
    state.missionIdx++;
    setMission(); updateHud();
  }
}

/* ---------- সংঘর্ষ ---------- */
function collide(pos, radius) {
  pos.x = THREE.MathUtils.clamp(pos.x, -CITY - 30, CITY + 30);
  pos.z = THREE.MathUtils.clamp(pos.z, -CITY - 30, CITY + 30);
  for (const c of colliders) {
    const dx = pos.x - c.x, dz = pos.z - c.z;
    if (Math.abs(dx) < c.hw + radius && Math.abs(dz) < c.hd + radius) {
      const pushX = c.hw + radius - Math.abs(dx);
      const pushZ = c.hd + radius - Math.abs(dz);
      if (pushX < pushZ) pos.x = c.x + Math.sign(dx || 1) * (c.hw + radius);
      else pos.z = c.z + Math.sign(dz || 1) * (c.hd + radius);
      return true;
    }
  }
  return false;
}

/* ---------- মিনিম্যাপ ---------- */
const mm = document.getElementById("minimap").getContext("2d");
function drawMinimap() {
  const S = 150, scale = S / (CITY * 2.4);
  mm.clearRect(0, 0, S, S);
  mm.fillStyle = "#14532d"; mm.fillRect(0, 0, S, S);
  mm.strokeStyle = "#475569"; mm.lineWidth = 5;
  for (let i = -2; i <= 2; i++) {
    const p = S / 2 + i * BLOCK * scale;
    mm.beginPath(); mm.moveTo(p, 0); mm.lineTo(p, S); mm.stroke();
    mm.beginPath(); mm.moveTo(0, p); mm.lineTo(S, p); mm.stroke();
  }
  const m = missions[state.missionIdx % missions.length];
  mm.fillStyle = "#fbbf24";
  mm.beginPath(); mm.arc(S / 2 + m.x * scale, S / 2 + m.z * scale, 6, 0, 7); mm.fill();
  if (police.active) {
    mm.fillStyle = "#3b82f6";
    mm.beginPath(); mm.arc(S / 2 + police.obj.position.x * scale, S / 2 + police.obj.position.z * scale, 5, 0, 7); mm.fill();
  }
  const pos = state.inCar ? state.inCar.obj.position : player.position;
  mm.fillStyle = "#ef4444";
  mm.beginPath(); mm.arc(S / 2 + pos.x * scale, S / 2 + pos.z * scale, 5, 0, 7); mm.fill();
  mm.strokeStyle = "#fff"; mm.lineWidth = 2; mm.stroke();
}

/* ---------- মূল লুপ ---------- */
const clock = new THREE.Clock();
let wantedTimer = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  missionMarker.rotation.y += dt * 1.4;
  missionMarker.material.opacity = 0.24 + Math.sin(t * 4) * 0.1;

  /* AI গাড়ি */
  for (const car of cars) {
    if (!car.ai) continue;
    const p = car.obj.position;
    if (car.vertical) p.z += car.dir * car.speed * dt;
    else p.x += car.dir * car.speed * dt;
    if (Math.abs(p.x) > CITY + 25 || Math.abs(p.z) > CITY + 25) {
      car.dir *= -1;
      car.obj.rotation.y += Math.PI;
    }
    car.obj.userData.wheels.forEach(w => w.rotation.x += car.speed * dt * 2.2);
  }
  /* পথচারী */
  for (const ped of peds) {
    const p = ped.obj.position;
    if (ped.vertical) { p.z += ped.dir * ped.speed * dt; ped.obj.rotation.y = ped.dir > 0 ? 0 : Math.PI; }
    else { p.x += ped.dir * ped.speed * dt; ped.obj.rotation.y = ped.dir > 0 ? Math.PI / 2 : -Math.PI / 2; }
    if (Math.abs(p.x) > CITY || Math.abs(p.z) > CITY) ped.dir *= -1;
    ped.phase += dt * 7;
    const L = ped.obj.userData.limbs, s = Math.sin(ped.phase) * 0.55;
    L.armL.rotation.x = s; L.armR.rotation.x = -s;
    L.legL.rotation.x = -s; L.legR.rotation.x = s;
  }

  if (state.started) {
    const fwdIn = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - joy.y;
    const sideIn = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + joy.x;

    if (state.inCar) {
      const car = state.inCar;
      const accel = fwdIn * 26, maxSpeed = 42;
      car.vel += accel * dt;
      car.vel -= car.vel * 0.55 * dt;
      if (keys.Space) car.vel -= car.vel * 3.2 * dt;
      car.vel = THREE.MathUtils.clamp(car.vel, -14, maxSpeed);
      car.heading -= sideIn * dt * 1.55 * Math.sign(car.vel || 1) * Math.min(1, Math.abs(car.vel) / 9);
      const p = car.obj.position;
      p.x += Math.sin(car.heading) * car.vel * dt;
      p.z += Math.cos(car.heading) * car.vel * dt;
      if (collide(p, 1.7)) {
        if (Math.abs(car.vel) > 13) {
          state.health -= 7; updateHud();
          toast("💥 ধাক্কা! সাবধানে চালাও");
          if (state.wanted < 3) addWanted(1);
        }
        car.vel *= -0.25;
      }
      car.obj.rotation.y = car.heading;
      car.obj.userData.wheels.forEach(w => w.rotation.x += car.vel * dt * 2.2);
      player.position.copy(p);
      document.getElementById("speed").textContent = bn(Math.abs(car.vel) * 3.6) + " কিমি/ঘণ্টা";
      state.camYaw += ((car.heading + Math.PI) - state.camYaw) * Math.min(1, dt * 2.2);
    } else {
      document.getElementById("speed").textContent = "";
      const running = keys.ShiftLeft || keys.ShiftRight || touchRun;
      const speed = running ? 10.5 : 5.6;
      const move = new THREE.Vector2(sideIn, fwdIn);
      if (move.length() > 0.12) {
        move.normalize();
        const angle = Math.atan2(move.x, move.y) + state.camYaw + Math.PI;
        state.heading = angle;
        player.position.x += Math.sin(angle) * speed * dt;
        player.position.z += Math.cos(angle) * speed * dt;
        state.walkPhase += dt * (running ? 13 : 9);
      }
      if (keys.Space) jump();
      if (!state.grounded) {
        player.position.y += state.vy * dt;
        state.vy -= 22 * dt;
        if (player.position.y <= 0) { player.position.y = 0; state.grounded = true; }
      }
      collide(player.position, 0.65);
      player.rotation.y = state.heading;
      const L = player.userData.limbs, s = Math.sin(state.walkPhase) * 0.7;
      const moving = move.length() > 0.12;
      L.armL.rotation.x = moving ? s : 0; L.armR.rotation.x = moving ? -s : 0;
      L.legL.rotation.x = moving ? -s : 0; L.legR.rotation.x = moving ? s : 0;
    }

    /* পুলিশ */
    if (state.wanted > 0) {
      if (!police.active) {
        police.active = true; police.obj.visible = true;
        const pos = player.position;
        police.obj.position.set(pos.x + rand(-55, 55), 0, pos.z + rand(-55, 55));
        toast("🚓 পুলিশ তোমাকে খুঁজছে!");
      }
      const target = state.inCar ? state.inCar.obj.position : player.position;
      const dx = target.x - police.obj.position.x, dz = target.z - police.obj.position.z;
      const dist = Math.hypot(dx, dz);
      police.heading = Math.atan2(dx, dz);
      police.vel = THREE.MathUtils.lerp(police.vel, dist > 7 ? 30 : 0, dt);
      police.obj.position.x += Math.sin(police.heading) * police.vel * dt;
      police.obj.position.z += Math.cos(police.heading) * police.vel * dt;
      collide(police.obj.position, 1.7);
      police.obj.rotation.y = police.heading;
      const lb = police.obj.userData.lightBar;
      if (lb) lb.children.forEach((c, i) => c.visible = Math.floor(t * 6) % 2 === i);
      if (dist < 4.5 && !state.inCar) {
        state.health -= 14 * dt; updateHud();
        if (state.health <= 0) gameOver("পুলিশ তোমাকে ধরে ফেলেছে!");
      }
      wantedTimer += dt;
      if (wantedTimer > 45) { wantedTimer = 0; state.wanted--; updateHud(); toast("⭐ পুলিশের নজর কমেছে"); }
    } else if (police.active) {
      police.active = false; police.obj.visible = false;
    }
    if (state.health <= 0) gameOver("তুমি অজ্ঞান হয়ে গেছো!");
    checkMission();
  }

  /* ক্যামেরা */
  const focus = state.inCar ? state.inCar.obj.position : player.position;
  const camDist = state.inCar ? 13 : 9.5;
  const camPos = new THREE.Vector3(
    focus.x + Math.sin(state.camYaw) * camDist,
    focus.y + (state.inCar ? 6 : 5),
    focus.z + Math.cos(state.camYaw) * camDist);
  camera.position.lerp(camPos, Math.min(1, dt * 5));
  camera.lookAt(focus.x, focus.y + 2, focus.z);
  sun.position.set(focus.x + 70, 110, focus.z + 40);
  sun.target.position.copy(focus);

  drawMinimap();
  renderer.render(scene, camera);
}
function gameOver(msg) {
  toast("🚨 " + msg + " হাসপাতালে নেওয়া হলো, ৳২০০ কাটা গেল");
  state.money = Math.max(0, state.money - 200);
  state.health = 100; state.wanted = 0;
  if (state.inCar) toggleCar();
  player.position.set(4, 0, 10);
  updateHud();
}
document.getElementById("startBtn").addEventListener("click", () => {
  document.getElementById("startScreen").style.display = "none";
  state.started = true;
  setMission(); updateHud();
  toast("🎮 শহরে স্বাগতম! গাড়ির কাছে গিয়ে E চাপো");
});
setMission(); updateHud();
window.__gameReady = true;
animate();
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
