// VOLTLINE: Midnight Moto Brawl
// An original arcade racer: ride a street motorcycle through a city at night,
// fight rival riders with a club, dodge traffic, grab nitro canisters
// and burn them for boost.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;

// ---------- world settings ----------
const SEG = 200;              // length of one road segment
const ROAD_W = 2000;          // half-width of the road
const LANES = 3;
const DRAW = 240;             // how many segments we draw ahead
const CAM_H = 1000;
const CAM_DEPTH = 1 / Math.tan((100 / 2) * Math.PI / 180);
const PLAYER_Z = CAM_H * CAM_DEPTH;
const MAX_SPEED = SEG * 45;
const ACCEL = MAX_SPEED / 4.5;
const BRAKE = -MAX_SPEED * 1.1;
const DECEL = -MAX_SPEED / 6;
const OFF_DECEL = -MAX_SPEED / 1.6;
const OFF_LIMIT = MAX_SPEED / 3.5;
const CENTRIFUGAL = 0.28;
const LAPS = 3;
const LANE_X = [-0.66, 0, 0.66];

const BIKE_W = 0.18, POD_W = 0.34, CELL_W = 0.1, BOARD_W = 0.7;

// ---------- helpers ----------
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, p) => a + (b - a) * p;
const easeIn = (a, b, p) => a + (b - a) * p * p;
const easeOut = (a, b, p) => a + (b - a) * (1 - (1 - p) * (1 - p));
const easeInOut = (a, b, p) => a + (b - a) * ((-Math.cos(p * Math.PI) / 2) + 0.5);
const overlap = (x1, w1, x2, w2) => Math.abs(x1 - x2) < (w1 + w2) / 2;

// ---------- track ----------
let segments = [];
let trackLen = 0;

function lastY() { return segments.length ? segments[segments.length - 1].p2.world.y : 0; }

function addSeg(curve, y) {
  const n = segments.length;
  segments.push({
    index: n,
    p1: { world: { y: lastY(), z: n * SEG }, camera: {}, screen: {} },
    p2: { world: { y: y, z: (n + 1) * SEG }, camera: {}, screen: {} },
    curve: curve, sprites: [], cars: [], dark: Math.floor(n / 3) % 2 === 1, clip: H
  });
}

function addRoad(enter, hold, leave, curve, hills) {
  const startY = lastY(), endY = startY + hills * SEG, total = enter + hold + leave;
  for (let i = 0; i < enter; i++) addSeg(easeIn(0, curve, i / enter), easeInOut(startY, endY, i / total));
  for (let i = 0; i < hold; i++) addSeg(curve, easeInOut(startY, endY, (enter + i) / total));
  for (let i = 0; i < leave; i++) addSeg(easeOut(curve, 0, i / leave), easeInOut(startY, endY, (enter + hold + i) / total));
}

function buildTrack() {
  segments = [];
  addRoad(30, 30, 30, 0, 0);
  addRoad(40, 60, 40, 3, 20);
  addRoad(30, 40, 30, 0, -30);
  addRoad(40, 50, 40, -5, 0);
  addRoad(25, 25, 25, 0, 40);
  addRoad(30, 40, 30, 6, -20);
  addRoad(20, 30, 20, -2, 30);
  addRoad(40, 40, 40, -4, -40);
  addRoad(25, 50, 25, 0, 0);
  addRoad(30, 30, 30, 4, 25);
  addRoad(30, 30, 30, -6, -25);
  addRoad(40, 60, 40, 2, 10);
  addRoad(30, 30, 30, 0, 0);
  addRoad(50, 50, 50, 0, -lastY() / SEG); // back to ground level
  trackLen = segments.length * SEG;

  // ---- route zones: city -> coast & beaches -> mountains -> forest -> back into town
  const L = segments.length;
  segments.forEach(s => {
    const f = s.index / L;
    s.biome = f < 0.14 ? 'city' : f < 0.4 ? 'coast' : f < 0.66 ? 'mountain' : f < 0.88 ? 'forest' : 'city';
  });
  const solid = (type, offset, w, cw, msg, extra) => Object.assign({ type, offset, w, solid: true, cw, msg }, extra || {});
  for (let n = 6; n < L; n++) {
    const s = segments[n], b = s.biome, side = () => (Math.random() < 0.5 ? -1 : 1);
    if (b === 'city') {
      if (n % 10 === 0) { s.sprites.push(solid('lamp', -1.2, 0.05, 0.12, 'LAMP POST!')); s.sprites.push(solid('lamp', 1.2, 0.05, 0.12, 'LAMP POST!')); }
      if (n % 5 === 0) {
        const sd = side();
        s.sprites.push(solid('building', sd * rand(2.3, 3.2), rand(0.9, 1.4), 1.2, 'WALL!', { h: rand(1.2, 3.2), col: pick(['#b9a48c', '#9aa3ad', '#c7b9a3', '#8d7f74', '#a8b4b8']) }));
      }
      if (n % 23 === 0) s.sprites.push(solid('tree', side() * 1.45, 0.4, 0.15, 'TREE!', { shade: 0 }));
    } else if (b === 'coast') {
      if (n % 7 === 0) s.sprites.push(solid('palm', -rand(1.35, 1.8), 0.55, 0.12, 'PALM TREE!'));
      if (n % 9 === 0) s.sprites.push(solid('palm', -rand(2.2, 4), 0.55, 0.12, 'PALM TREE!'));
      if (n % 11 === 0) s.sprites.push(solid('palm', rand(1.4, 1.75), 0.5, 0.12, 'PALM TREE!'));
      if (n % 13 === 0) s.sprites.push({ type: 'umbrella', offset: rand(1.5, 1.95), w: 0.4, col: pick(['#e94b3c', '#2f80ed', '#f2c94c', '#27ae60']) });
      if (n % 17 === 0) s.sprites.push(solid('rock', -rand(1.3, 1.6), 0.35, 0.25, 'ROCKS!'));
    } else if (b === 'mountain') {
      if (n % 3 === 0) { s.sprites.push(solid('rail', -1.15, 0.06, 0.08, 'BARRIER!')); s.sprites.push(solid('rail', 1.15, 0.06, 0.08, 'BARRIER!')); }
      if (n % 2 === 0) s.sprites.push(solid('pine', side() * rand(1.5, 4.5), rand(0.35, 0.55), 0.15, 'TREE!'));
      if (n % 9 === 0) s.sprites.push(solid('rock', side() * rand(1.35, 2.5), rand(0.3, 0.6), 0.3, 'ROCKS!'));
    } else {
      if (n % 3 === 0) s.sprites.push(solid('tree', side() * rand(1.5, 4.5), rand(0.45, 0.7), 0.15, 'TREE!', { shade: Math.random() }));
      if (n % 5 === 0) s.sprites.push(solid('pine', side() * rand(2, 5), rand(0.4, 0.55), 0.15, 'TREE!'));
      if (n % 4 === 0) { s.sprites.push(solid('fence', -1.3, 0.05, 0.08, 'FENCE!')); s.sprites.push(solid('fence', 1.3, 0.05, 0.08, 'FENCE!')); }
      if (n % 7 === 0) s.sprites.push({ type: 'bush', offset: side() * rand(1.3, 2), w: 0.25 });
    }
  }
  // billboards
  const words = ['VOLTLINE', 'NO BRAKES', 'FULL THROTTLE', 'MOTO GARAGE', 'ROUTE 9', 'NIGHT RUN'];
  for (let n = 60; n < segments.length - 40; n += 110) {
    if (segments[n].biome !== 'city' && segments[n].biome !== 'forest') continue;
    const side = Math.random() < 0.5 ? -1 : 1;
    segments[n].sprites.push({ type: 'board', offset: side * 1.9, w: BOARD_W, text: pick(words), hue: pick([190, 300, 50]) });
  }
  // charge cells, in little runs of three
  for (let n = 120; n < segments.length - 20; n += 70) {
    const lane = pick(LANE_X);
    for (let k = 0; k < 3; k++) segments[n + k * 4].sprites.push({ type: 'cell', offset: lane, w: CELL_W, gone: 0 });
  }
  // start / finish gate
  for (let n = 0; n < 3; n++) segments[n].finish = true;
  segments[2].sprites.push({ type: 'gate', offset: 0, w: 2.6 });
}

function findSeg(z) {
  return segments[Math.floor(z / SEG) % segments.length];
}

// ---------- game state ----------
const RIVALS = [
  { name: 'Kestrel', color: '#ff3b6b' },
  { name: 'Jinx Varga', color: '#ffb020' },
  { name: 'Static Mo', color: '#7cff4f' },
  { name: 'Rook', color: '#b06bff' },
  { name: 'Nova Pell', color: '#4fd8ff' },
  { name: 'Grinder', color: '#ff7a2b' },
  { name: 'Tamsin Hex', color: '#f0f0ff' }
];

let state, pos, speed, playerX, playerVX, pdist, hp, charge, kos, raceTime;
let cars, rivals, place, finishPlace, countdown, invul, pcd, pswing, shake;
let messages, particles, skyOffset, lean, boosting, stars, city, bgw;

function reset() {
  buildTrack();
  pos = 0; speed = 0; playerX = 0; playerVX = 0; hp = 100; charge = 40; kos = 0;
  raceTime = 0; invul = 0; pcd = 0; pswing = null; shake = 0; lean = 0; boosting = false;
  messages = []; particles = []; skyOffset = 0; finishPlace = 0;
  pdist = PLAYER_Z;

  cars = []; rivals = [];
  RIVALS.forEach((r, i) => {
    const c = {
      kind: 'rival', name: r.name, color: r.color,
      dist: PLAYER_Z + SEG * (4 + i * 5), offset: LANE_X[i % 3] + rand(-0.1, 0.1),
      speed: 0, base: MAX_SPEED * rand(0.86, 0.97), hp: 100, down: 0, cd: rand(1, 3),
      aggr: rand(0.6, 1.4), targetX: LANE_X[i % 3], laneT: rand(1, 4), swing: 0, swingDir: 1, flash: 0
    };
    c.z = c.dist % trackLen;
    c.pants = pick(['#2b3a55', '#1c1e26', '#3a3a3a', '#4a3b2b', '#22324a']);
    c.helmet = pick(['#15151a', '#f0f0f0', '#9b1c1c', '#1d3f8a', '#2d2d2d']);
    rivals.push(c); cars.push(c);
  });
  for (let i = 0; i < 26; i++) {
    const z = (40 + i * Math.floor(segments.length / 26)) * SEG;
    cars.push({ kind: 'pod', z: z, offset: pick(LANE_X), speed: MAX_SPEED * rand(0.2, 0.38), hue: pick([0, 210, 45, 160, 120]) });
  }
  cars.forEach(c => { c.seg = findSeg(c.z); c.seg.cars.push(c); });

  // background layers (each is 2 screens wide so it can scroll around)
  const ridge = (n, lo, hi, rough) => {
    const pts = []; let h = rand(lo, hi);
    for (let i = 0; i <= n; i++) { h = clamp(h + rand(-rough, rough), lo, hi); pts.push(h); }
    pts[n] = pts[0]; return pts;
  };
  stars = { far: ridge(48, 90, 200, 55), near: ridge(36, 40, 120, 35), hills: ridge(24, 20, 60, 12),
            clouds: Array.from({ length: 9 }, () => ({ x: rand(0, W * 2), y: rand(30, 170), s: rand(0.6, 1.4) })) };
  city = [];
  let x = 0;
  while (x < W * 2) { const w = rand(24, 70); city.push({ x, w, h: rand(30, 130), c: pick(['#8e9aa8', '#9ea7b0', '#7f8b99', '#a9a39a']) }); x += w + rand(0, 6); }
  bgw = { city: 1, coast: 0, mountain: 0, forest: 0 };
  countdown = 3.5;
  state = 'title';
}

// ---------- input ----------
const keys = {};
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Enter') {
    Sound.start();
    if (state === 'title') state = 'countdown';
    else if (state === 'finished' || state === 'wrecked') { reset(); state = 'countdown'; }
  }
  if (e.code === 'KeyM') say(Sound.toggleMute() ? 'MUSIC OFF' : 'MUSIC ON', '#ccf');
  if (e.code === 'KeyJ' || e.code === 'KeyZ') strike(-1);
  if (e.code === 'KeyK' || e.code === 'KeyX') strike(1);
  if (e.code === 'KeyQ') strike(-1, true);
  if (e.code === 'KeyE') strike(1, true);
});
addEventListener('keyup', e => { keys[e.code] = false; });
const k = {
  left: () => keys.ArrowLeft || keys.KeyA,
  right: () => keys.ArrowRight || keys.KeyD,
  gas: () => keys.ArrowUp || keys.KeyW,
  brake: () => keys.ArrowDown || keys.KeyS,
  boost: () => keys.ShiftLeft || keys.ShiftRight || keys.Space
};

function say(text, color) { messages.push({ text, color: color || '#fff', t: 1.8 }); }

function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) particles.push({ x, y, vx: rand(-260, 260), vy: rand(-300, 60), t: rand(0.3, 0.7), color });
}

// ---------- combat ----------
function strike(dir, kick) {
  if (state !== 'race' || pcd > 0) return;
  pcd = kick ? 0.5 : 0.42;
  pswing = { dir, t: 0.22, kind: kick ? 'kick' : 'club' };
  const reach = kick ? 0.48 : 0.62;
  let best = null, bestGap = 1e9;
  for (const c of rivals) {
    if (c.down > 0) continue;
    const gap = c.dist - pdist, side = (c.offset - playerX) * dir;
    if (gap > -SEG * 1.2 && gap < SEG * 2.4 && side > 0.03 && side < reach && Math.abs(gap) < bestGap) { best = c; bestGap = Math.abs(gap); }
  }
  if (!best) return;
  const dmg = kick ? (boosting ? 26 : 18) : (boosting ? 40 : 28);
  best.hp -= dmg; best.offset += dir * (kick ? 0.5 : 0.2); best.speed *= kick ? 0.8 : 0.85; best.flash = 0.2;
  best.targetX = best.offset;
  if (kick && best.hp > 0) say('KICKED  ' + best.name.toUpperCase(), '#ffd84f');
  shake = Math.max(shake, 6);
  Sound.hit();
  burst(W / 2 + dir * 120, H - 150, '#9ff', 14);
  if (best.hp <= 0) {
    best.down = 3.2; kos++;
    charge = Math.min(100, charge + 35);
    say('KNOCKOUT  ' + best.name.toUpperCase(), '#7cf');
    Sound.ko();
    shake = 12;
  }
}

function hurt(amount, pushDir, push) {
  if (invul > 0) return;
  Sound.hurt();
  hp -= amount; playerVX += pushDir * (push || 1.6); shake = Math.max(shake, 9); invul = 0.35;
  burst(W / 2, H - 120, '#f4a', 18);
  if (hp <= 0) { hp = 0; state = 'wrecked'; speed = 0; say('WRECKED', '#f45'); Sound.crash(); }
}

// ---------- update ----------
function updateCars(dt) {
  for (const c of cars) {
    if (c.kind === 'pod') {
      if (state === 'race' || state === 'finished') c.z = (c.z + c.speed * dt) % trackLen;
    } else updateRival(c, dt);
    const seg = findSeg(c.z);
    if (seg !== c.seg) {
      c.seg.cars.splice(c.seg.cars.indexOf(c), 1);
      seg.cars.push(c); c.seg = seg;
    }
  }
}

function updateRival(c, dt) {
  c.flash = Math.max(0, c.flash - dt);
  c.swing = Math.max(0, c.swing - dt);
  if (state === 'countdown' || state === 'title') return;
  if (c.down > 0) {
    c.down -= dt;
    c.speed = Math.max(0, c.speed - MAX_SPEED * 1.5 * dt);
    if (c.down <= 0) { c.hp = 100; c.offset = clamp(c.offset, -0.9, 0.9); }
  } else {
    let target = c.base;
    const gap = c.dist - pdist;
    if (gap < -SEG * 40) target *= 1.12;           // catch up if far behind
    else if (gap > SEG * 70) target *= 0.9;        // ease off if far ahead
    if (Math.abs(c.offset) > 1) target = OFF_LIMIT;
    c.speed += (c.speed < target ? ACCEL * 0.8 : DECEL) * dt;
    c.speed = clamp(c.speed, 0, MAX_SPEED * 1.15);

    c.laneT -= dt;
    if (c.laneT <= 0) { c.laneT = rand(2, 5); c.targetX = pick(LANE_X) + rand(-0.12, 0.12); }
    // look ahead for cargo pods and swerve
    for (let n = 1; n < 10; n++) {
      const s = segments[(c.seg.index + n) % segments.length];
      for (const o of s.cars) {
        if (o.kind === 'pod' && Math.abs(o.offset - c.offset) < 0.32) {
          c.targetX = o.offset > 0 ? o.offset - 0.62 : o.offset + 0.62;
        }
      }
    }
    // drift toward the player to pick a fight
    const pgap = c.dist - pdist;
    if (state === 'race' && Math.abs(pgap) < SEG * 6 && c.aggr > 1) c.targetX = playerX + (c.offset > playerX ? 0.3 : -0.3);
    c.offset += clamp(c.targetX - c.offset, -dt * 0.9, dt * 0.9);

    // hit pods
    for (const o of c.seg.cars) {
      if (o.kind === 'pod' && overlap(c.offset, BIKE_W, o.offset, POD_W) && c.speed > o.speed) {
        c.down = 2.5; c.hp = 0;
      }
    }
    // attack the player
    if (state === 'race') {
      const side = c.offset - playerX;
      if (Math.abs(pgap) < SEG * 1.6 && Math.abs(side) < 0.5) {
        c.cd -= dt;
        if (c.cd <= 0) {
          c.cd = rand(1.0, 2.6) / c.aggr;
          c.swing = 0.25; c.swingDir = side > 0 ? -1 : 1; c.kick = Math.random() < 0.4;
          if (c.kick) hurt(Math.round(rand(5, 9)), side > 0 ? -1 : 1, 3);
          else hurt(Math.round(rand(7, 12)), side > 0 ? -1 : 1);
        }
      }
    }
  }
  c.dist += c.speed * dt;
  c.z = c.dist % trackLen;
}

function update(dt) {
  for (const p of particles) { p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 700 * dt; }
  particles = particles.filter(p => p.t > 0);
  for (const m of messages) m.t -= dt;
  messages = messages.filter(m => m.t > 0);
  shake = Math.max(0, shake - dt * 30);

  if (state === 'countdown') {
    const before = Math.ceil(countdown - 0.5);
    countdown -= dt;
    const after = Math.ceil(countdown - 0.5);
    if (after !== before && after > 0) Sound.beep(false);
    if (countdown <= 0) { state = 'race'; say('GO!', '#7f7'); Sound.beep(true); }
  }
  updateCars(dt);
  if (state === 'title' || state === 'countdown') return;

  const playerSeg = findSeg(pos + PLAYER_Z);
  const sp = speed / MAX_SPEED;
  const racing = state === 'race';
  raceTime += racing ? dt : 0;
  invul = Math.max(0, invul - dt);
  pcd = Math.max(0, pcd - dt);
  if (pswing) { pswing.t -= dt; if (pswing.t <= 0) pswing = null; }

  // --- steering with a bit of weight, so the bike feels like it leans into turns
  const steer = racing ? ((k.right() ? 1 : 0) - (k.left() ? 1 : 0)) : 0;
  const grip = 7;
  playerVX += (steer * 2.3 * Math.min(1, sp * 1.4 + 0.15) - playerVX) * Math.min(1, grip * dt);
  playerX += playerVX * dt;
  playerX -= dt * 2 * sp * sp * playerSeg.curve * CENTRIFUGAL;
  lean += ((steer * 0.28 + playerSeg.curve * sp * 0.02) - lean) * Math.min(1, 8 * dt);

  // --- throttle, brake, boost
  boosting = racing && k.boost() && charge > 0 && k.gas();
  const top = boosting ? MAX_SPEED * 1.4 : MAX_SPEED;
  if (racing && k.gas()) speed += ACCEL * dt * (boosting ? 1.8 : 1);
  else if (racing && k.brake()) speed += BRAKE * dt;
  else speed += DECEL * dt;
  if (boosting) { charge = Math.max(0, charge - 28 * dt); }
  if (speed > top) speed = Math.max(top, speed - MAX_SPEED * dt);

  // --- off-road: slows you down, and trees, posts and walls hurt
  if (Math.abs(playerX) > 1) {
    if (speed > OFF_LIMIT) speed += OFF_DECEL * dt;
    for (const s of playerSeg.sprites) {
      if (s.solid && overlap(playerX, BIKE_W, s.offset, s.cw)) {
        speed = MAX_SPEED * 0.12; playerX = Math.sign(playerX) * 0.95; playerVX = 0;
        hurt(15, -Math.sign(playerX)); say(s.msg, '#f84'); Sound.crash();
      }
    }
  }
  // --- charge cells
  for (const s of playerSeg.sprites) {
    if (s.type === 'cell' && s.gone <= 0 && overlap(playerX, BIKE_W, s.offset, s.w * 1.5)) {
      s.gone = 10; charge = Math.min(100, charge + 12); Sound.pickup();
      burst(W / 2, H - 140, '#7ff', 10);
    }
  }
  // --- traffic and rivals
  for (const c of playerSeg.cars) {
    if (c.kind === 'pod' && speed > c.speed && overlap(playerX, BIKE_W, c.offset, POD_W)) {
      speed = c.speed * 0.5;
      const dir = playerX >= c.offset ? 1 : -1;
      playerX = c.offset + dir * (POD_W / 2 + BIKE_W / 2 + 0.02);
      hurt(20, dir); say('TRAFFIC!', '#fb4'); shake = 14; Sound.crash();
    }
    if (c.kind === 'rival' && c.down <= 0 && Math.abs(c.dist - pdist) < SEG * 0.8 && overlap(playerX, BIKE_W, c.offset, BIKE_W)) {
      const dir = playerX >= c.offset ? 1 : -1;
      playerVX += dir * 0.8; c.offset -= dir * 0.05;
    }
  }

  speed = clamp(speed, 0, MAX_SPEED * 1.4);
  Sound.engine(speed / MAX_SPEED, boosting, state === 'race' || state === 'finished');
  playerX = clamp(playerX, -2.2, 2.2);
  pos = (pos + dt * speed) % trackLen;
  pdist += dt * speed;
  skyOffset = (skyOffset + 0.0018 * playerSeg.curve * sp) % 1;

  // respawn cells
  for (const seg of segments) for (const s of seg.sprites) if (s.gone > 0) s.gone -= dt;

  place = 1 + rivals.filter(c => c.dist > pdist).length;
  if (racing && pdist - PLAYER_Z >= LAPS * trackLen) {
    state = 'finished'; finishPlace = place;
    say(finishPlace === 1 ? 'YOU WIN!' : 'FINISHED P' + finishPlace, '#ff7');
  }
}

// ---------- rendering ----------
function project(p, camX, camY, camZ) {
  p.camera.x = -camX;
  p.camera.y = p.world.y - camY;
  p.camera.z = p.world.z - camZ;
  p.screen.scale = CAM_DEPTH / p.camera.z;
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}

function quad(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}

const HAZE = [200, 214, 228];

function drawLayer(pts, off, base, scaleY, color, alpha, snow) {
  if (alpha <= 0.01) return;
  const step = (W * 2) / (pts.length - 1);
  const o = ((off % (W * 2)) + W * 2) % (W * 2);
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.beginPath(); ctx.moveTo(-o, base);
  for (let rep = 0; rep < 2; rep++)
    for (let i = 0; i < pts.length; i++) ctx.lineTo(-o + rep * W * 2 + i * step, base - pts[i] * scaleY);
  ctx.lineTo(W * 4, base); ctx.closePath();
  ctx.fillStyle = color; ctx.fill();
  if (snow) { // snow caps on the high parts
    ctx.clip();
    const g = ctx.createLinearGradient(0, base - 200 * scaleY, 0, base - 120 * scaleY);
    g.addColorStop(0, 'rgba(250,252,255,0.95)'); g.addColorStop(1, 'rgba(250,252,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, base - 120 * scaleY);
  }
  ctx.restore();
}

function drawSky() {
  const horizon = H * 0.6;
  const g = ctx.createLinearGradient(0, 0, 0, horizon);
  g.addColorStop(0, '#3f7fd0'); g.addColorStop(0.6, '#8fbbe8'); g.addColorStop(1, `rgb(${HAZE})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const off = skyOffset * W;
  // sun
  const sx = ((W * 0.8 - off * 0.2) % (W * 1.4) + W * 1.4) % (W * 1.4) - W * 0.2;
  const sg = ctx.createRadialGradient(sx, 70, 5, sx, 70, 120);
  sg.addColorStop(0, 'rgba(255,255,240,1)'); sg.addColorStop(0.15, 'rgba(255,250,215,0.9)'); sg.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = sg; ctx.fillRect(sx - 120, 0, 240, 200);
  // clouds
  for (const c of stars.clouds) {
    const cx = ((c.x - off * 0.15 - performance.now() * 0.004) % (W * 2) + W * 2) % (W * 2) - W * 0.3;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.ellipse(cx, c.y, 60 * c.s, 16 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 30 * c.s, c.y - 10 * c.s, 36 * c.s, 18 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - 28 * c.s, c.y - 6 * c.s, 30 * c.s, 14 * c.s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // far mountains are visible from most places; snow peaks in the mountains
  drawLayer(stars.far, off * 0.25, horizon, 1, '#8ea3bd', 0.35 + 0.65 * bgw.mountain + 0.3 * bgw.forest, bgw.mountain > 0.2);
  drawLayer(stars.near, off * 0.45, horizon, 1, '#4f6b5a', bgw.mountain, false);
  drawLayer(stars.hills, off * 0.6, horizon, 1, '#6f9550', bgw.forest + 0.6 * bgw.coast, false);
  // the sea on the horizon
  if (bgw.coast > 0.01) {
    ctx.globalAlpha = bgw.coast;
    const sea = ctx.createLinearGradient(0, horizon - 14, 0, horizon);
    sea.addColorStop(0, '#3d7fb0'); sea.addColorStop(1, '#2a6c9c');
    ctx.fillStyle = sea; ctx.fillRect(0, horizon - 14, W, 14);
    ctx.globalAlpha = 1;
  }
  // city skyline in hazy blue-grey
  if (bgw.city > 0.01) {
    ctx.globalAlpha = bgw.city;
    for (const b of city) {
      const x = ((b.x - off * 0.7) % (W * 2) + W * 2) % (W * 2) - W * 0.5;
      if (x > W || x + b.w < 0) continue;
      ctx.fillStyle = b.c; ctx.fillRect(x, horizon - b.h, b.w, b.h);
      ctx.fillStyle = 'rgba(60,70,85,0.35)';
      for (let wy = horizon - b.h + 6; wy < horizon - 4; wy += 9) ctx.fillRect(x + 3, wy, b.w - 6, 2);
    }
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#6a8a48'; ctx.fillRect(0, horizon, W, H - horizon);
}

const GROUND = {
  city: ['#9a9a94', '#92928c'], coast: ['#8fa356', '#86994f'],
  mountain: ['#557a3c', '#4d7036'], forest: ['#4f8a34', '#478030']
};

function drawSegment(x1, y1, w1, x2, y2, w2, seg, fog) {
  const gcol = GROUND[seg.biome][seg.dark ? 1 : 0];
  ctx.fillStyle = gcol; ctx.fillRect(0, y2, W, y1 - y2 + 1);
  if (seg.biome === 'coast') { // sand, surf line and sea on the right
    const s1 = x1 + w1 * 1.12, s2 = x2 + w2 * 1.12, e1 = x1 + w1 * 2.1, e2 = x2 + w2 * 2.1;
    quad(s1, y1, W + 10, y1, W + 10, y2, s2, y2, seg.dark ? '#e2cf9c' : '#dcc893');
    quad(e1, y1, e1 + w1 * 0.12, y1, e2 + w2 * 0.12, y2, e2, y2, '#c9b783');
    quad(e1 + w1 * 0.12, y1, W + 10, y1, W + 10, y2, e2 + w2 * 0.12, y2, seg.dark ? '#2f78ad' : '#3584ba');
    if (seg.index % 7 === 0) quad(e1 + w1 * 0.12, y1, e1 + w1 * 0.3, y1, e2 + w2 * 0.3, y2, e2 + w2 * 0.12, y2, 'rgba(255,255,255,0.75)');
  }
  const r1 = w1 / 10, r2 = w2 / 10;
  const kerb = seg.dark ? '#e8e8e8' : '#c0392b';
  quad(x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, kerb);
  quad(x1 + w1 + r1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 + r2, y2, kerb);
  let road = seg.dark ? '#5a5c60' : '#616367';
  if (seg.finish) road = seg.dark ? '#f2f2f2' : '#1a1a1a';
  quad(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, road);
  const e1 = w1 / 40, e2 = w2 / 40;
  if (!seg.finish) {
    quad(x1 - w1 + e1, y1, x1 - w1 + e1 * 2, y1, x2 - w2 + e2 * 2, y2, x2 - w2 + e2, y2, '#f0f0ea');
    quad(x1 + w1 - e1 * 2, y1, x1 + w1 - e1, y1, x2 + w2 - e2, y2, x2 + w2 - e2 * 2, y2, '#f0f0ea');
  }
  if (seg.dark && !seg.finish) {
    const l1 = w1 / 40, l2 = w2 / 40;
    let lx1 = x1 - w1 + w1 * 2 / LANES, lx2 = x2 - w2 + w2 * 2 / LANES;
    for (let l = 1; l < LANES; l++) {
      quad(lx1 - l1 / 2, y1, lx1 + l1 / 2, y1, lx2 + l2 / 2, y2, lx2 - l2 / 2, y2, '#f5f1dc');
      lx1 += w1 * 2 / LANES; lx2 += w2 * 2 / LANES;
    }
  }
  if (fog > 0) { ctx.fillStyle = `rgba(${HAZE},${fog})`; ctx.fillRect(0, y2, W, y1 - y2 + 1); }
}

function glow(color, blur) { ctx.shadowColor = color; ctx.shadowBlur = blur; }
function noGlow() { ctx.shadowBlur = 0; }

function limb(x1, y1, x2, y2, width, color) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}

// A street motorcycle with a rider, seen from behind, drawn at bottom-centre (x, y); w = width in pixels.
// o: lean, hang (-1..1 body shift into the turn), tuck (0..1 crouch at speed), look (-1..1 head turn),
//    swing, swingDir, swingT (0..1), boost, flash, down, downAngle, seed, pants, helmet
function drawBike(x, y, w, color, o) {
  o = o || {};
  const u = w, t = performance.now() / 1000, seed = o.seed || 0;
  const tuck = clamp(o.tuck || 0, 0, 1), hang = clamp(o.hang || 0, -1, 1), look = clamp(o.look || 0, -1, 1);
  const jacket = o.flash ? '#ffffff' : color;
  const pants = o.flash ? '#ffffff' : (o.pants || '#1f2633');
  const helmetCol = o.flash ? '#ffffff' : (o.helmet || '#15151a');

  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(x, y, u * 0.32, u * 0.05, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(o.down ? (o.downAngle || 1.3) : (o.lean || 0));

  // ---- the bike
  ctx.fillStyle = '#0c0c0e';
  ctx.beginPath(); ctx.roundRect(-u * 0.085, -u * 0.44, u * 0.17, u * 0.44, u * 0.07); ctx.fill();
  ctx.fillStyle = '#2a2a2e'; ctx.fillRect(-u * 0.03, -u * 0.4, u * 0.06, u * 0.36);
  ctx.fillStyle = '#9aa0a8';
  ctx.beginPath(); ctx.roundRect(u * 0.09, -u * 0.38, u * 0.14, u * 0.11, u * 0.04); ctx.fill();
  ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(u * 0.17, -u * 0.325, u * 0.035, 0, Math.PI * 2); ctx.fill();
  if (o.boost) {
    ctx.fillStyle = 'rgba(255,150,40,0.85)';
    ctx.beginPath(); ctx.moveTo(u * 0.14, -u * 0.35); ctx.lineTo(u * 0.2, -u * 0.3);
    ctx.lineTo(u * (0.17 + rand(0.05, 0.12)), u * rand(-0.05, 0.05)); ctx.fill();
    ctx.fillStyle = 'rgba(120,180,255,0.9)';
    ctx.beginPath(); ctx.arc(u * 0.17, -u * 0.325, u * 0.03, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#18181c';
  ctx.beginPath(); ctx.moveTo(-u * 0.1, -u * 0.44); ctx.lineTo(u * 0.1, -u * 0.44); ctx.lineTo(u * 0.15, -u * 0.62); ctx.lineTo(-u * 0.15, -u * 0.62); ctx.fill();
  ctx.fillStyle = '#d9d6c4'; ctx.fillRect(-u * 0.065, -u * 0.53, u * 0.13, u * 0.07);
  ctx.fillStyle = '#ff2a2a'; ctx.fillRect(-u * 0.11, -u * 0.62, u * 0.22, u * 0.04);
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(-u * 0.15, -u * 0.62); ctx.lineTo(-u * 0.2, -u * 0.56); ctx.lineTo(-u * 0.12, -u * 0.47); ctx.fill();
  ctx.beginPath(); ctx.moveTo(u * 0.15, -u * 0.62); ctx.lineTo(u * 0.2, -u * 0.56); ctx.lineTo(u * 0.12, -u * 0.47); ctx.fill();
  // handlebars and mirrors
  limb(-u * 0.42, -u * 0.83, u * 0.42, -u * 0.83, u * 0.03, '#111');
  limb(-u * 0.34, -u * 0.83, -u * 0.38, -u * 0.95, u * 0.015, '#111');
  limb(u * 0.34, -u * 0.83, u * 0.38, -u * 0.95, u * 0.015, '#111');
  ctx.fillStyle = '#333'; ctx.fillRect(-u * 0.44, -u * 0.99, u * 0.09, u * 0.05); ctx.fillRect(u * 0.35, -u * 0.99, u * 0.09, u * 0.05);

  // ---- the rider: hips sit on the seat and slide toward the inside of the turn
  const bob = Math.sin(t * 15 + seed) * u * 0.005 + Math.sin(t * 1.7 + seed) * u * 0.006;
  const hx = hang * u * 0.07, hy = -u * 0.66 + bob;
  const rot = hang * 0.2;                               // upper body leans further than the bike
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const P = (px, py) => [hx + px * cr - py * sr, hy + px * sr + py * cr];
  const shH = u * (0.31 - 0.11 * tuck);                 // crouches down at speed
  const shW = u * 0.2;

  // seat
  ctx.fillStyle = '#121214';
  ctx.beginPath(); ctx.ellipse(0, -u * 0.64, u * 0.14, u * 0.035, 0, 0, Math.PI * 2); ctx.fill();

  // legs: thigh to knee, shin down to the footpeg; the inside knee opens up in a turn
  for (const side of [-1, 1]) {
    const inside = Math.sign(hang) === side ? Math.abs(hang) : 0;
    const hip = P(side * u * 0.09, 0);
    let knee = [side * u * (0.25 + 0.09 * inside) + hx * 0.5, -u * (0.56 - 0.02 * tuck)];
    let foot = [side * u * 0.18, -u * 0.33];
    if (o.kick && side === (o.swingDir || 1)) { // leg lifts off the peg and stamps out sideways
      const e = Math.sin(clamp(o.swingT || 0, 0, 1) * Math.PI);
      knee = [side * u * (0.3 + 0.12 * e), -u * (0.58 + 0.03 * e)];
      foot = [side * u * (0.22 + 0.5 * e), -u * (0.36 + 0.2 * e)];
      if (e > 0.6) { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(foot[0] + side * u * 0.05, foot[1], u * 0.09, 0, Math.PI * 2); ctx.fill(); }
    }
    limb(hip[0], hip[1], knee[0], knee[1], u * 0.115, pants);
    limb(knee[0], knee[1], foot[0], foot[1], u * 0.09, pants);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath(); ctx.arc(knee[0], knee[1], u * 0.045, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b0b0b';
    ctx.beginPath(); ctx.roundRect(foot[0] - u * 0.05, foot[1] - u * 0.02, u * 0.1, u * 0.07, u * 0.02); ctx.fill();
  }

  // torso: narrow waist, broad rounded shoulders, padded leather jacket
  const hipL = P(-u * 0.12, 0), hipR = P(u * 0.12, 0);
  const waistL = P(-u * 0.135, -shH * 0.45), waistR = P(u * 0.135, -shH * 0.45);
  const shL = P(-shW, -shH), shR = P(shW, -shH);
  const neck = P(0, -shH - u * 0.05);
  ctx.fillStyle = jacket;
  ctx.beginPath();
  ctx.moveTo(hipL[0], hipL[1]);
  ctx.quadraticCurveTo(waistL[0], waistL[1], shL[0], shL[1] + u * 0.03);
  ctx.quadraticCurveTo(shL[0], shL[1] - u * 0.04, neck[0] - u * 0.06, neck[1] + u * 0.01);
  ctx.lineTo(neck[0] + u * 0.06, neck[1] + u * 0.01);
  ctx.quadraticCurveTo(shR[0], shR[1] - u * 0.04, shR[0], shR[1] + u * 0.03);
  ctx.quadraticCurveTo(waistR[0], waistR[1], hipR[0], hipR[1]);
  ctx.closePath(); ctx.fill();
  // shading: darker at the sides, spine seam, shoulder pads, belt line
  const sg = ctx.createLinearGradient(shL[0], 0, shR[0], 0);
  sg.addColorStop(0, 'rgba(0,0,0,0.35)'); sg.addColorStop(0.35, 'rgba(0,0,0,0)');
  sg.addColorStop(0.65, 'rgba(0,0,0,0)'); sg.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = sg; ctx.fill();
  const sp1 = P(0, -u * 0.02), sp2 = P(0, -shH);
  limb(sp1[0], sp1[1], sp2[0], sp2[1], u * 0.012, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  for (const s of [shL, shR]) { ctx.beginPath(); ctx.ellipse(s[0] * 0.92, s[1] + u * 0.02, u * 0.06, u * 0.035, rot, 0, Math.PI * 2); ctx.fill(); }
  const b1 = P(-u * 0.12, -u * 0.03), b2 = P(u * 0.12, -u * 0.03);
  limb(b1[0], b1[1], b2[0], b2[1], u * 0.025, 'rgba(0,0,0,0.45)');

  // arms: shoulder -> bent elbow -> gloved hand on the grip
  const swingSide = o.swing ? (o.swingDir || 1) : 0;
  for (const side of [-1, 1]) {
    const sh = side < 0 ? shL : shR;
    if (side === swingSide) {
      const p = clamp(o.swingT || 0, 0, 1);
      const a = lerp(-2.3, 0.5, p);                          // club sweeps from raised to struck
      const elbow = [sh[0] + side * u * 0.17, sh[1] - u * 0.06];
      const hand = [elbow[0] + side * u * 0.14, elbow[1] + u * 0.02];
      limb(sh[0], sh[1], elbow[0], elbow[1], u * 0.085, jacket);
      limb(elbow[0], elbow[1], hand[0], hand[1], u * 0.07, jacket);
      const cx = hand[0] + side * Math.cos(a) * u * 0.42, cy = hand[1] + Math.sin(a) * u * 0.42;
      limb(hand[0], hand[1], cx, cy, u * 0.04, '#6b4a2b');
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.moveTo(hand[0], hand[1]);
      ctx.arc(hand[0], hand[1], u * 0.44, side > 0 ? -2.3 : Math.PI - a, side > 0 ? a : Math.PI + 2.3); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(hand[0], hand[1], u * 0.04, 0, Math.PI * 2); ctx.fill();
    } else {
      const grip = [side * u * 0.39, -u * 0.83];
      const out = 0.07 + 0.06 * tuck;
      const elbow = [(sh[0] + grip[0]) / 2 + side * u * out, (sh[1] + grip[1]) / 2 + u * 0.05];
      limb(sh[0], sh[1], elbow[0], elbow[1], u * 0.085, jacket);
      limb(elbow[0], elbow[1], grip[0], grip[1], u * 0.07, jacket);
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.arc(elbow[0], elbow[1], u * 0.04, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(grip[0], grip[1], u * 0.042, 0, Math.PI * 2); ctx.fill();
    }
  }

  // neck and helmet; the head drops when tucked and turns to check on rivals
  ctx.fillStyle = '#1a1a1a'; ctx.fillRect(neck[0] - u * 0.045, neck[1] - u * 0.02, u * 0.09, u * 0.05);
  const hcx = neck[0] + look * u * 0.03, hcy = neck[1] - u * (0.1 - 0.035 * tuck);
  ctx.fillStyle = helmetCol;
  ctx.beginPath(); ctx.ellipse(hcx, hcy, u * 0.115, u * 0.125, rot * 0.5, 0, Math.PI * 2); ctx.fill();
  if (Math.abs(look) > 0.15) { // visor shows on the side the rider is looking
    ctx.fillStyle = '#0a0f18';
    ctx.beginPath(); ctx.ellipse(hcx + Math.sign(look) * u * 0.085, hcy - u * 0.01, u * 0.035 * Math.abs(look) + u * 0.01, u * 0.045, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = o.flash ? '#fff' : color;
  ctx.fillRect(hcx - u * 0.022, hcy - u * 0.12, u * 0.044, u * 0.2);
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath(); ctx.ellipse(hcx - u * 0.045, hcy - u * 0.05, u * 0.03, u * 0.05, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(hcx, hcy + u * 0.1, u * 0.1, u * 0.025, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// Traffic: a car or van seen from behind.
function drawPod(x, y, w, hue) {
  const h = w * (hue === 160 ? 0.85 : 0.55), bodyCol = `hsl(${hue},35%,${hue === 160 ? 70 : 38}%)`;
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(x, y, w * 0.55, w * 0.06, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#0b0b0b';
  ctx.fillRect(x - w * 0.46, y - w * 0.12, w * 0.16, w * 0.12); ctx.fillRect(x + w * 0.3, y - w * 0.12, w * 0.16, w * 0.12);
  ctx.fillStyle = bodyCol;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - h - w * 0.06, w, h, w * 0.06); ctx.fill();
  if (hue !== 160) { // car: cabin and rear window
    ctx.beginPath(); ctx.roundRect(x - w * 0.38, y - h - w * 0.3, w * 0.76, w * 0.28, w * 0.08); ctx.fill();
    ctx.fillStyle = '#1b2430'; ctx.fillRect(x - w * 0.32, y - h - w * 0.25, w * 0.64, w * 0.18);
  } else { // van: rear doors
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x - w * 0.01, y - h - w * 0.04, w * 0.02, h * 0.9);
    ctx.fillStyle = '#1b2430'; ctx.fillRect(x - w * 0.4, y - h - w * 0.0, w * 0.33, w * 0.14); ctx.fillRect(x + w * 0.07, y - h, w * 0.33, w * 0.14);
  }
  ctx.fillStyle = '#ff2020'; glow('#ff2020', w * 0.12);
  ctx.fillRect(x - w * 0.47, y - h * 0.55 - w * 0.06, w * 0.14, w * 0.06); ctx.fillRect(x + w * 0.33, y - h * 0.55 - w * 0.06, w * 0.14, w * 0.06);
  noGlow();
  ctx.fillStyle = '#d9d6c4'; ctx.fillRect(x - w * 0.09, y - w * 0.2, w * 0.18, w * 0.07);
  ctx.fillStyle = '#222'; ctx.fillRect(x - w / 2, y - w * 0.1, w, w * 0.05);
}

function shadow(x, y, rx, ry) {
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
}

function drawSprite(s, x, y, w) {
  const t = s.type;
  if (t === 'lamp') {
    const h = w * 16, dir = s.offset < 0 ? 1 : -1;
    ctx.fillStyle = '#6d7178'; ctx.fillRect(x - w / 2, y - h, w, h);
    limb(x, y - h, x + dir * w * 4, y - h - w * 0.6, Math.max(1, w * 0.5), '#6d7178');
    ctx.fillStyle = '#d9dde2'; ctx.fillRect(x + dir * w * 4 - w, y - h - w * 0.6, w * 2, w * 0.6);
  } else if (t === 'building') {
    const h = w * s.h, top = y - h;
    ctx.fillStyle = s.col; ctx.fillRect(x - w / 2, top, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(x - w / 2, top, w, w * 0.05);
    ctx.fillStyle = 'rgba(40,60,80,0.55)';
    const cols = 4, rows = Math.max(2, Math.floor(s.h * 3));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++)
      ctx.fillRect(x - w / 2 + w * (0.08 + c * 0.23), top + w * 0.12 + r * (h - w * 0.3) / rows, w * 0.14, w * 0.14);
    ctx.fillStyle = '#4a3a30'; ctx.fillRect(x - w * 0.1, y - w * 0.25, w * 0.2, w * 0.25);
  } else if (t === 'palm') {
    const h = w * 2.2, lean = (s.offset < 0 ? 1 : -1) * w * 0.35;
    shadow(x, y, w * 0.5, w * 0.08);
    ctx.strokeStyle = '#8a6a43'; ctx.lineWidth = Math.max(1, w * 0.09); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + lean * 0.2, y - h * 0.6, x + lean, y - h); ctx.stroke();
    const tx = x + lean, ty = y - h;
    ctx.fillStyle = '#3f8a2f';
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + (i - 3) * 0.5;
      const ex = tx + Math.cos(a) * w * 0.75, ey = ty + Math.sin(a) * w * 0.35 + w * 0.25;
      ctx.beginPath(); ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx + Math.cos(a) * w * 0.5, ty + Math.sin(a) * w * 0.5 - w * 0.12, ex, ey);
      ctx.quadraticCurveTo(tx + Math.cos(a) * w * 0.4, ty + Math.sin(a) * w * 0.3, tx, ty); ctx.fill();
    }
    ctx.fillStyle = '#5a4026'; ctx.beginPath(); ctx.arc(tx, ty + w * 0.05, w * 0.07, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'umbrella') {
    shadow(x, y, w * 0.55, w * 0.1);
    ctx.fillStyle = '#ddd'; ctx.fillRect(x - w * 0.02, y - w * 0.9, w * 0.04, w * 0.9);
    ctx.fillStyle = s.col; ctx.beginPath(); ctx.ellipse(x, y - w * 0.9, w * 0.55, w * 0.25, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.ellipse(x, y - w * 0.9, w * 0.2, w * 0.25, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = s.col; ctx.fillRect(x + w * 0.1, y - w * 0.06, w * 0.4, w * 0.06);
  } else if (t === 'pine') {
    const h = w * 2.4;
    shadow(x, y, w * 0.45, w * 0.07);
    ctx.fillStyle = '#5b4030'; ctx.fillRect(x - w * 0.05, y - h * 0.2, w * 0.1, h * 0.2);
    for (let i = 0; i < 3; i++) {
      const by = y - h * (0.15 + i * 0.25), bw = w * (0.5 - i * 0.13);
      ctx.fillStyle = i % 2 ? '#2e5a34' : '#26502d';
      ctx.beginPath(); ctx.moveTo(x - bw, by); ctx.lineTo(x + bw, by); ctx.lineTo(x, by - h * 0.38); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath(); ctx.moveTo(x, by); ctx.lineTo(x + bw, by); ctx.lineTo(x, by - h * 0.38); ctx.fill();
    }
  } else if (t === 'tree') {
    const h = w * 1.6;
    shadow(x, y, w * 0.5, w * 0.08);
    ctx.fillStyle = '#6b4a32'; ctx.fillRect(x - w * 0.06, y - h * 0.5, w * 0.12, h * 0.5);
    const green = s.shade > 0.6 ? ['#5c8f2f', '#6fa83a'] : ['#3f7a2a', '#4f9134'];
    ctx.fillStyle = green[0];
    ctx.beginPath(); ctx.arc(x - w * 0.18, y - h * 0.6, w * 0.3, 0, Math.PI * 2); ctx.arc(x + w * 0.2, y - h * 0.62, w * 0.28, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = green[1];
    ctx.beginPath(); ctx.arc(x, y - h * 0.82, w * 0.33, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'bush') {
    ctx.fillStyle = '#3d7429';
    ctx.beginPath(); ctx.arc(x - w * 0.2, y - w * 0.15, w * 0.25, 0, Math.PI * 2); ctx.arc(x + w * 0.18, y - w * 0.18, w * 0.28, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'rock') {
    shadow(x, y, w * 0.55, w * 0.08);
    ctx.fillStyle = '#7d7a74';
    ctx.beginPath(); ctx.moveTo(x - w * 0.5, y); ctx.lineTo(x - w * 0.35, y - w * 0.4); ctx.lineTo(x, y - w * 0.55);
    ctx.lineTo(x + w * 0.4, y - w * 0.35); ctx.lineTo(x + w * 0.5, y); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.beginPath(); ctx.moveTo(x - w * 0.35, y - w * 0.4); ctx.lineTo(x, y - w * 0.55); ctx.lineTo(x - w * 0.05, y - w * 0.2); ctx.fill();
  } else if (t === 'rail') { // roadside barrier post with a steel beam
    const h = w * 3;
    ctx.fillStyle = '#8b8f94'; ctx.fillRect(x - w / 2, y - h, w, h);
    ctx.fillStyle = '#c9cdd2'; ctx.fillRect(x - w * 3, y - h * 0.85, w * 6, h * 0.3);
    ctx.fillStyle = '#e74c3c'; ctx.fillRect(x - w * 0.4, y - h * 0.8, w * 0.8, h * 0.15);
  } else if (t === 'fence') {
    const h = w * 3;
    ctx.fillStyle = '#7a5a3a'; ctx.fillRect(x - w / 2, y - h, w, h);
    ctx.fillRect(x - w * 4, y - h * 0.8, w * 8, h * 0.12); ctx.fillRect(x - w * 4, y - h * 0.45, w * 8, h * 0.12);
  } else if (t === 'cell') { // nitro canister
    if (s.gone > 0) return;
    const bob = Math.sin(performance.now() / 250) * w * 0.08;
    const top = y - w * 1.4 + bob;
    shadow(x, y, w * 0.4, w * 0.08);
    ctx.fillStyle = '#1f6fe0'; ctx.beginPath(); ctx.roundRect(x - w * 0.25, top, w * 0.5, w * 1.1, w * 0.15); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fillRect(x - w * 0.18, top + w * 0.1, w * 0.07, w * 0.9);
    ctx.fillStyle = '#bbb'; ctx.fillRect(x - w * 0.08, top - w * 0.15, w * 0.16, w * 0.16);
    ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.max(5, w * 0.4)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', x, top + w * 0.55);
  } else if (t === 'board') {
    const h = w * 0.45, top = y - w * 0.9;
    ctx.fillStyle = '#6d7178'; ctx.fillRect(x - w * 0.03, top + h, w * 0.06, y - top - h);
    ctx.fillStyle = `hsl(${s.hue},55%,40%)`; ctx.fillRect(x - w / 2, top, w, h);
    ctx.strokeStyle = '#eee'; ctx.lineWidth = Math.max(1, w * 0.012); ctx.strokeRect(x - w / 2, top, w, h);
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.max(4, w * 0.11)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s.text, x, top + h / 2);
  } else if (t === 'gate') {
    const h = w * 0.35;
    ctx.fillStyle = '#5b5f66'; ctx.fillRect(x - w / 2, y - h, w * 0.015, h); ctx.fillRect(x + w / 2 - w * 0.015, y - h, w * 0.015, h);
    ctx.fillStyle = '#1d1d1d'; ctx.fillRect(x - w / 2, y - h, w, w * 0.06);
    for (let i = 0; i < 40; i++) { ctx.fillStyle = i % 2 ? '#fff' : '#111'; ctx.fillRect(x - w / 2 + i * w / 40, y - h + w * 0.06, w / 40, w * 0.015); }
    ctx.fillStyle = '#ffd84f'; ctx.font = `bold ${Math.max(6, w * 0.035)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('VOLTLINE  ·  START / FINISH', x, y - h + w * 0.03);
  }
}

function render() {
  ctx.save();
  if (shake > 0) ctx.translate(rand(-shake, shake), rand(-shake, shake));
  drawSky();

  const base = findSeg(pos);
  const ahead = segments[(base.index + 50) % segments.length].biome;
  for (const key in bgw) bgw[key] += ((key === ahead ? 1 : 0) - bgw[key]) * 0.02;
  const basePct = (pos % SEG) / SEG;
  const playerSeg = findSeg(pos + PLAYER_Z);
  const playerPct = ((pos + PLAYER_Z) % SEG) / SEG;
  const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct);
  let maxy = H, x = 0, dx = -(base.curve * basePct);

  for (let n = 0; n < DRAW; n++) {
    const seg = segments[(base.index + n) % segments.length];
    const looped = seg.index < base.index;
    const camZ = pos - (looped ? trackLen : 0);
    seg.clip = maxy;
    project(seg.p1, playerX * ROAD_W - x, playerY + CAM_H, camZ);
    project(seg.p2, playerX * ROAD_W - x - dx, playerY + CAM_H, camZ);
    x += dx; dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxy) continue;
    const fog = Math.min(0.9, Math.pow(n / DRAW, 1.6) * 1.2);
    drawSegment(seg.p1.screen.x, seg.p1.screen.y, seg.p1.screen.w, seg.p2.screen.x, seg.p2.screen.y, seg.p2.screen.w, seg, fog);
    maxy = seg.p1.screen.y;
  }

  // sprites, far to near
  for (let n = DRAW - 1; n > 0; n--) {
    const seg = segments[(base.index + n) % segments.length];
    if (seg.p1.camera.z <= CAM_DEPTH) continue;
    const scale = seg.p1.screen.scale;
    const fade = n > DRAW * 0.7 ? 1 - (n - DRAW * 0.7) / (DRAW * 0.3) : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.beginPath(); ctx.rect(0, 0, W, seg.clip); ctx.clip();
    for (const c of seg.cars) {
      const pct = (c.z % SEG) / SEG;
      const sc = lerp(seg.p1.screen.scale, seg.p2.screen.scale, pct);
      const sx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) + sc * c.offset * ROAD_W * W / 2;
      const sy = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
      if (c.kind === 'pod') drawPod(sx, sy, POD_W * ROAD_W * sc * W / 2, c.hue);
      else {
        const bw = BIKE_W * ROAD_W * sc * W / 2;
        const drift = clamp((c.targetX - c.offset) * 2, -1, 1);
        const gapP = c.dist - pdist;
        drawBike(sx, sy, bw, c.color, {
          down: c.down > 0, downAngle: 1.3, flash: c.flash > 0, seed: c.base,
          swing: c.swing > 0 && !c.kick, kick: c.swing > 0 && c.kick, swingDir: c.swingDir, swingT: 1 - c.swing / 0.25,
          lean: drift * 0.25, hang: drift, tuck: clamp((c.speed / MAX_SPEED - 0.6) / 0.35, 0, 1),
          look: Math.abs(gapP) < SEG * 3 ? clamp((playerX - c.offset) * 3, -1, 1) : 0,
          pants: c.pants, helmet: c.helmet
        });
        if (n < 40 && c.down <= 0) {
          ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.max(9, bw * 0.13)}px monospace`; ctx.textAlign = 'center';
          ctx.fillText(c.name, sx, sy - bw * 0.95);
          ctx.fillStyle = '#300'; ctx.fillRect(sx - bw * 0.3, sy - bw * 0.9, bw * 0.6, Math.max(2, bw * 0.03));
          ctx.fillStyle = c.color; ctx.fillRect(sx - bw * 0.3, sy - bw * 0.9, bw * 0.6 * c.hp / 100, Math.max(2, bw * 0.03));
        }
      }
    }
    for (const s of seg.sprites) {
      const sx = seg.p1.screen.x + scale * s.offset * ROAD_W * W / 2;
      drawSprite(s, sx, seg.p1.screen.y, s.w * ROAD_W * scale * W / 2);
    }
    ctx.restore();
  }

  // speed lines when going fast
  const sp = speed / MAX_SPEED;
  if (sp > 0.75) {
    ctx.strokeStyle = boosting ? 'rgba(255,210,120,0.35)' : 'rgba(180,240,255,0.2)'; ctx.lineWidth = 2;
    for (let i = 0; i < (boosting ? 26 : 12); i++) {
      const a = rand(0, Math.PI * 2), r1 = rand(220, 340), r2 = r1 + rand(60, 160) * sp;
      ctx.beginPath(); ctx.moveTo(W / 2 + Math.cos(a) * r1, H / 2 + Math.sin(a) * r1 * 0.6);
      ctx.lineTo(W / 2 + Math.cos(a) * r2, H / 2 + Math.sin(a) * r2 * 0.6); ctx.stroke();
    }
  }

  // the player
  const pw = BIKE_W * ROAD_W * (CAM_DEPTH / PLAYER_Z) * W / 2;
  const bounce = (Math.abs(playerX) > 1 ? rand(-4, 4) : 0) * sp;
  if (state !== 'wrecked') {
    // look toward the closest rider alongside
    let look = 0, near = SEG * 2.5;
    for (const c of rivals) { const g = Math.abs(c.dist - pdist); if (c.down <= 0 && g < near) { near = g; look = clamp((c.offset - playerX) * 3, -1, 1); } }
    drawBike(W / 2, H - 14 + bounce, pw, '#f2c230', {
      lean: lean, hang: clamp(lean / 0.28, -1, 1), tuck: boosting ? 1 : clamp((sp - 0.55) / 0.4, 0, 1), look,
      boost: boosting, swing: !!pswing && pswing.kind === 'club', kick: !!pswing && pswing.kind === 'kick', swingDir: pswing ? pswing.dir : 1, swingT: pswing ? 1 - pswing.t / 0.22 : 0,
      flash: invul > 0 && Math.floor(invul * 20) % 2 === 0, pants: '#2b3a55', helmet: '#1b1b1f', seed: 1
    });
  } else drawBike(W / 2, H - 14, pw, '#f2c230', { down: true, downAngle: 1.5 });

  for (const p of particles) { ctx.fillStyle = p.color; ctx.globalAlpha = Math.min(1, p.t * 2); ctx.fillRect(p.x, p.y, 4, 4); }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawHud();
}

function bar(x, y, w, h, pct, color, label) {
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color; glow(color, 10); ctx.fillRect(x, y, w * pct, h); noGlow();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w, h);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
  ctx.fillText(label, x, y - 3);
}

function fmtTime(t) { const m = Math.floor(t / 60), s = (t % 60).toFixed(2); return m + ':' + (s < 10 ? '0' : '') + s; }

function centerText(text, y, size, color) {
  ctx.font = `bold ${size}px monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; glow(color, 18); ctx.fillText(text, W / 2, y); noGlow();
}

function drawHud() {
  if (state === 'title') {
    ctx.fillStyle = 'rgba(5,1,15,0.6)'; ctx.fillRect(0, 0, W, H);
    centerText('VOLTLINE', 150, 86, '#ff5a3c');
    centerText('MIDNIGHT MOTO BRAWL', 215, 22, '#ffb860');
    ctx.font = '16px monospace'; ctx.fillStyle = '#dde'; ctx.textAlign = 'center';
    const lines = ['↑ / W  throttle      ↓ / S  brake', '← → / A D  steer & lean', 'J / K  club left / right      Q / E  kick left / right',
      'SHIFT or SPACE (with throttle)  fire nitro      M  music on/off', 'Knock riders off their bikes and grab N canisters for more nitro.', `${LAPS} laps. Finish first. Don't wreck.`];
    lines.forEach((l, i) => ctx.fillText(l, W / 2, 285 + i * 28));
    if (Math.floor(performance.now() / 500) % 2) centerText('PRESS ENTER', 480, 26, '#fff');
    return;
  }
  const sp = speed / MAX_SPEED;
  ctx.fillStyle = 'rgba(10,14,22,0.45)';
  ctx.beginPath(); ctx.roundRect(10, 12, 290, 100, 10); ctx.roundRect(W - 252, 10, 240, 80, 10); ctx.roundRect(W - 140, H - 80, 130, 72, 10); ctx.fill();
  // speed
  ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 44px monospace'; ctx.fillStyle = boosting ? '#ffcc55' : '#fff'; glow(ctx.fillStyle, 12);
  ctx.fillText(Math.round(sp * 240), W - 24, H - 28); noGlow();
  ctx.font = 'bold 14px monospace'; ctx.fillStyle = '#aaf'; ctx.fillText('KM/H', W - 24, H - 10);
  // position, lap, time
  ctx.textAlign = 'left';
  ctx.font = 'bold 40px monospace'; ctx.fillStyle = '#fff'; glow('#ff2bd6', 12);
  ctx.fillText('P' + (state === 'finished' ? finishPlace : place), 20, 52); noGlow();
  ctx.font = 'bold 16px monospace'; ctx.fillStyle = '#bbe';
  ctx.fillText('/ ' + (rivals.length + 1), 92, 52);
  const lap = Math.min(LAPS, Math.floor((pdist - PLAYER_Z) / trackLen) + 1);
  ctx.fillText('LAP ' + lap + '/' + LAPS + '   ' + fmtTime(raceTime) + '   KO ' + kos, 20, 78);
  bar(W - 240, 30, 216, 12, hp / 100, hp > 35 ? '#7cff4f' : '#ff3b3b', 'HEALTH');
  bar(W - 240, 64, 216, 12, charge / 100, '#4aa8ff', 'NITRO');
  // progress strip with rivals
  const px = 20, pw = 260, py = 96;
  ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(px, py, pw, 3);
  const total = LAPS * trackLen;
  for (const c of rivals) { ctx.fillStyle = c.color; ctx.fillRect(px + pw * clamp((c.dist - PLAYER_Z) / total, 0, 1) - 2, py - 3, 4, 9); }
  ctx.fillStyle = '#28e8ff'; glow('#28e8ff', 8); ctx.fillRect(px + pw * clamp((pdist - PLAYER_Z) / total, 0, 1) - 3, py - 5, 6, 13); noGlow();

  messages.forEach((m, i) => { ctx.globalAlpha = Math.min(1, m.t * 2); centerText(m.text, 170 + i * 44, 34, m.color); });
  ctx.globalAlpha = 1;

  if (state === 'countdown') {
    const n = Math.ceil(countdown - 0.5);
    centerText(n > 0 ? String(n) : 'GO!', H / 2 - 40, 110, n > 0 ? '#ff2bd6' : '#7f7');
  }
  if (state === 'finished' || state === 'wrecked') {
    ctx.fillStyle = 'rgba(5,1,15,0.55)'; ctx.fillRect(0, 0, W, H);
    if (state === 'finished') {
      centerText(finishPlace === 1 ? 'CHAMPION OF THE LINE' : 'FINISHED  P' + finishPlace, 190, 48, finishPlace === 1 ? '#ffd84f' : '#28e8ff');
      centerText('TIME ' + fmtTime(raceTime) + '    KNOCKOUTS ' + kos, 260, 22, '#fff');
    } else {
      centerText('WRECKED', 190, 64, '#ff3b3b');
      centerText('You came off the bike. Watch the traffic.', 260, 20, '#fff');
    }
    centerText('PRESS ENTER TO RIDE AGAIN', 340, 22, '#fff');
  }
}

// ---------- main loop ----------
reset();
let last = performance.now(), acc = 0;
const STEP = 1 / 60;
function frame(now) {
  acc += Math.min(0.25, (now - last) / 1000);
  last = now;
  while (acc >= STEP) { update(STEP); acc -= STEP; }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
