(() => {
// The village street: a small voxel world built in the browser from the app's own sprites.
// No libraries, no network requests. Everything here is also written as plain text on the page.

const G0 = 10;                       // height of the ground
const X = 452, Y = 196, Z = 156;     // size of the world, in voxels

// ---------- palette: [day, night]; letters come from the app, digits are the street's own ----------
const EXTRA = {
  '1': ['#FACC61', '#5C4529'], '2': ['#F59E80', '#6B3349'], '3': ['#F2E3BF', '#4F4058'],
  '4': ['#EAD6AC', '#3A304F'], '5': ['#DDC393', '#332A47'], '6': ['#3E9FDB', '#1A3872'],
  '7': ['#A5DDF5', '#3F68B8'], '8': ['#F4E2AE', '#453A58'], '9': ['#B98555', '#2C2239'],
  '0': ['#94653D', '#221A2E'], 'q': ['#D9674A', '#6E2E3E'], 'Q': ['#B64A36', '#54202F'],
  'v': ['#7FBD6C', '#1F4B3D'], 'z': ['#E9EEF3', '#5B5F86'], 'Z': ['#CBD6E2', '#484C72'],
  'y': ['#FFE08F', '#FFD35A'], 'h': ['#E7B64D', '#4C3823'], 'j': ['#3F4F86', '#46548F'], 'J': ['#28335C', '#2B3566'],
};
const EMISSIVE = new Set(['N', 'n', 'C', 'Y', 'y']);

// Letters for the shop signs, 5 x 7.
const GLYPH = {
  'Κ': '10001 10010 10100 11000 10100 10010 10001', 'Α': '01110 10001 10001 11111 10001 10001 10001',
  'Φ': '00100 01110 10101 10101 10101 01110 00100', 'Ε': '11111 10000 10000 11110 10000 10000 11111',
  'Ν': '10001 11001 10101 10101 10011 10001 10001', 'Ι': '111 010 010 010 010 010 111',
  'Ο': '01110 10001 10001 10001 10001 10001 01110', 'Υ': '10001 10001 01010 00100 00100 00100 00100',
  'Ρ': '11110 10001 10001 11110 10000 10000 10000', 'Σ': '11111 01000 00100 00010 00100 01000 11111',
};

const VERT = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in uvec4 a;          // x, y, z, run
layout(location=1) in uvec4 b;          // direction, colour, light, flags
uniform vec3 uT, uO, uR, uU, uF; uniform vec4 uV;   // uV: half width, half height, shift x, shift y
uniform vec3 uPal[64]; uniform vec3 uPalN[64]; uniform float uNight;
out vec3 vC; out vec3 vL; out vec3 vW; flat out uint vFlag; out float vLocalY;
void main(){
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec3 p = vec3(a.xyz); float n = float(a.w); vec3 v;
  if (b.x == 0u) v = vec3(p.x + 1., p.y + q.y, p.z + q.x * n);       // +x, runs along z
  else if (b.x == 1u) v = vec3(p.x, p.y + q.y, p.z + q.x * n);       // -x, runs along z
  else if (b.x == 2u) v = vec3(p.x + q.x * n, p.y + 1., p.z + q.y);  // +y, runs along x
  else v = vec3(p.x + q.x * n, p.y + q.y, p.z + 1.);                 // +z, runs along x
  vLocalY = v.y; v += uO; vW = v;
  float side = b.x == 2u ? 1. : b.x == 3u ? .93 : b.x == 1u ? .80 : .72;
  float lit = float(b.z & 1u); float ao = float(b.z >> 1u) / 4.;
  vec3 day = mix(vec3(.60,.64,.84), vec3(1.), lit) * side * mix(.80, 1., ao);
  vec3 dark = vec3(mix(.80, 1., lit) * mix(.72, 1., side) * mix(.72, 1., ao));
  bool glow = (b.w & 1u) == 1u;
  vL = mix(day, glow ? vec3(1.) : dark, uNight);
  vC = mix(uPal[b.y], uPalN[b.y], uNight);
  vFlag = b.w;
  vec3 d = v - uT;
  gl_Position = vec4(dot(d, uR) / uV.x + uV.z, dot(d, uU) / uV.y + uV.w, dot(d, uF) / 1200., 1.);
}`;

const FRAG = `#version 300 es
precision highp float; precision highp int;
in vec3 vC; in vec3 vL; in vec3 vW; flat in uint vFlag; in float vLocalY;
uniform float uTime, uClip, uHover; uniform vec3 uSeaHi;
out vec4 o;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main(){
  if (vLocalY < uClip) discard;
  vec3 c = vC;
  if ((vFlag & 2u) == 2u) {                       // the sea: rows of glints that hop along
    vec2 cell = vec2(floor((vW.x + floor(uTime * 2.) * (mod(floor(vW.z), 2.) * 2. - 1.)) / 5.), floor(vW.z));
    if (hash(cell) > .90) c = uSeaHi;
  }
  c = mix(c, vec3(1., .96, .72), uHover * .28);
  o = vec4(c * vL, 1.);
}`;

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = t => t * t * (3 - 2 * t);

function createStreet(canvas, art, opts) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) return null;

  // ---- colours ----
  const pal = { ...art.palette, ...EXTRA }, names = Object.keys(pal), id = {};
  names.forEach((n, i) => { id[n] = i + 1; });
  const day = new Float32Array(64 * 3), night = new Float32Array(64 * 3);
  names.forEach((n, i) => { day.set(hex(pal[n][0]), (i + 1) * 3); night.set(hex(pal[n][1]), (i + 1) * 3); });
  const glows = new Uint8Array(64); EMISSIVE.forEach(n => { glows[id[n]] = 1; });
  const SEA = id['6'];

  // ---- a grid of voxels ----
  class Grid {
    constructor(x, y, z) { this.x = x; this.y = y; this.z = z; this.d = new Uint8Array(x * y * z); }
    set(x, y, z, c) { if (x >= 0 && y >= 0 && z >= 0 && x < this.x && y < this.y && z < this.z) this.d[(y * this.z + z) * this.x + x] = c ? id[c] : 0; }
    get(x, y, z) { return x >= 0 && y >= 0 && z >= 0 && x < this.x && y < this.y && z < this.z ? this.d[(y * this.z + z) * this.x + x] : 0; }
    box(x, y, z, w, h, d, c) { for (let j = 0; j < h; j++) for (let k = 0; k < d; k++) for (let i = 0; i < w; i++) this.set(x + i, y + j, z + k, typeof c === 'function' ? c(i, j, k) : c); }
    // A sprite standing at (x, y), `t` voxels thick, its face at z.
    sprite(name, x, y, z, t = 1, o = {}) {
      const s = art.sprites[name], h = s.length;
      const from = o.from || 0, to = o.to || h, l = o.left || 0, r = o.right || s[0].length;
      for (let j = from; j < to; j++) for (let i = l; i < r; i++) {
        let c = s[j][i]; if (c === '.') continue;
        const near = () => { for (const [a, b] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) { const n = (s[j + b] || '')[i + a]; if (n && n !== '.' && n !== 'K') return n; } return c; };
        const sw = v => (o.swap && o.swap[v]) || v, deep = sw(c === 'K' && t > 1 ? near() : c); c = sw(c);
        const px = o.flip ? x + (r - 1 - i) : x + i - l;
        for (let k = 0; k < t; k++) this.set(px, y + (to - 1 - j), z - k, k ? deep : c);
      }
    }
    text(str, x, y, z, c) {
      for (const ch of str) {
        const rows = (GLYPH[ch] || '000').split(' ');
        rows.forEach((r, j) => [...r].forEach((b, i) => { if (b === '1') this.set(x + i, y + 6 - j, z, c); }));
        x += rows[0].length + 1;
      }
    }
  }

  // ---- faces: neighbours decide the soft corners, a ray to the sun decides the shadow ----
  function mesh(g, shadows) {
    const { x: W, y: H, z: D, d } = g, out = [], sx = W, sy = W * D;
    const solid = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < D && d[(y * D + z) * W + x] !== 0;
    const lit = (x, y, z) => {
      if (!shadows) return 1;
      let px = x + .5, py = y + .5, pz = z + .5;
      for (let i = 0; i < 150; i++) {
        px -= .62; py += .92; pz += .50;
        if (py >= H || px < 0 || pz >= D) return 1;
        if (d[((py | 0) * D + (pz | 0)) * W + (px | 0)]) return 0;
      }
      return 1;
    };
    const light = (x, y, z, dir) => {           // (x,y,z) is the empty cell in front of the face
      let n = 0;
      if (dir === 2) n = solid(x - 1, y, z) + solid(x + 1, y, z) + solid(x, y, z - 1) + solid(x, y, z + 1);
      else if (dir === 3) n = solid(x - 1, y, z) + solid(x + 1, y, z) + solid(x, y - 1, z) + solid(x, y + 1, z);
      else n = solid(x, y, z - 1) + solid(x, y, z + 1) + solid(x, y - 1, z) + solid(x, y + 1, z);
      return (dir === 0 ? 0 : lit(x, y, z)) | (Math.max(0, 4 - n) << 1);
    };
    const put = (x, y, z, n, dir, c, l) => out.push(x, y, z, n, dir, c, l, glows[c] | (dir === 2 && c === SEA && shadows ? 2 : 0));
    const N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let y = 0; y < H; y++) {
      for (const dir of [2, 3]) for (let z = 0; z < D; z++) {
        let run = 0, rc = 0, rl = 0, start = 0;
        for (let x = 0; x <= W; x++) {
          let c = 0, l = 0;
          if (x < W && (c = d[y * sy + z * sx + x])) {
            if (solid(x + N[dir][0], y + N[dir][1], z + N[dir][2])) c = 0; else l = light(x, y + N[dir][1], z + N[dir][2], dir);
          }
          if (run && (c !== rc || l !== rl)) { put(start, y, z, run, dir, rc, rl); run = 0; }
          if (c) { if (!run) { start = x; rc = c; rl = l; } run++; }
        }
      }
      for (const dir of [0, 1]) for (let x = 0; x < W; x++) {
        let run = 0, rc = 0, rl = 0, start = 0;
        for (let z = 0; z <= D; z++) {
          let c = 0, l = 0;
          if (z < D && (c = d[y * sy + z * sx + x])) { if (solid(x + N[dir][0], y, z)) c = 0; else l = light(x + N[dir][0], y, z, dir); }
          if (run && (c !== rc || l !== rl)) { put(x, y, start, run, dir, rc, rl); run = 0; }
          if (c) { if (!run) { start = z; rc = c; rl = l; } run++; }
        }
      }
    }
    return out;
  }

  // ---- WebGL ----
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const U = {}; for (const n of ['uT', 'uO', 'uR', 'uU', 'uF', 'uV', 'uPal', 'uPalN', 'uNight', 'uTime', 'uClip', 'uHover', 'uSeaHi']) U[n] = gl.getUniformLocation(prog, n);
  gl.uniform3fv(U.uPal, day); gl.uniform3fv(U.uPalN, night);
  gl.enable(gl.DEPTH_TEST);

  function upload(list) {
    const n = list.length / 8, buf = new ArrayBuffer(n * 12), u16 = new Uint16Array(buf), u8 = new Uint8Array(buf);
    for (let i = 0; i < n; i++) { for (let k = 0; k < 4; k++) { u16[i * 6 + k] = list[i * 8 + k]; u8[i * 12 + 8 + k] = list[i * 8 + 4 + k]; } }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_SHORT, 12, 0); gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 4, gl.UNSIGNED_BYTE, 12, 8); gl.vertexAttribDivisor(1, 1);
    return { vao, n };
  }

  // =====================================================================================
  // The street
  // =====================================================================================
  const w = new Grid(X, Y, Z);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // Ground: plaza stones, a low sea wall, sand, sea. The corners are bitten off in steps.
  const SHORE = 116, WATER = 126;
  for (let z = 0; z < Z; z++) for (let x = 0; x < X; x++) {
    const ex = Math.min(x, X - 1 - x), ez = Math.min(z, Z - 1 - z);
    if (ex + ez < 14 && (ex >> 1) + (ez >> 1) < 6) continue;
    const edge = WATER + ((Math.sin(x / 19) * 2.4 + Math.sin(x / 7.3) * 1.2) | 0);
    let top;
    if (z >= edge) top = '6';
    else if (z >= SHORE) top = z >= edge - 2 ? '7' : '8';
    else { const row = z >> 3, off = (row & 1) * 6; top = (z & 7) === 7 || ((x + off) % 13) === 12 ? '5' : '4'; }
    const low = z >= SHORE ? 2 : 0;
    for (let y = 0; y < G0 - low; y++) w.set(x, y, z, y === G0 - low - 1 ? top : z >= edge ? '6' : y > 5 ? '9' : (y === 3 && ((x + z) % 17) < 4) ? '9' : '0');
  }
  for (let x = 10; x < X - 10; x++) if (x % 46 > 7) w.box(x, G0, SHORE - 4, 1, 5, 3, (i, j) => j === 4 ? 'W' : 'z');

  const wallWindow = (x, z, y, face) => {        // a shuttered window on a side wall
    for (let j = 0; j < 14; j++) for (let k = 0; k < 16; k++) {
      const edge = j === 0 || j === 13 || k === 0 || k === 15, leaf = k < 5 || k > 10;
      w.set(face, y + j, z + k, edge ? 'K' : leaf ? (j % 2 ? 'B' : 'D') : k === 7 || k === 8 ? 'W' : 'N');
    }
    w.box(face === x ? face - 1 : face + 1, y - 1, z, 1, 1, 16, 'W');
  };

  // --- 1. The apartment block. Each balcony holds the object its word is about. ---
  const B = { x: 16, z: 20, w: 126, d: 44, base: 48, floor: 35 }, BF = B.z + B.d - 1;
  const top = G0 + B.base + B.floor * 3 + 4;
  w.box(B.x, G0, B.z, B.w, top - G0, B.d, (i, j) => j < 3 ? 'h' : '1');
  for (let f = 0; f <= 3; f++) w.box(B.x - 1, G0 + B.base + f * B.floor - 1, B.z - 1, B.w + 2, 1, B.d + 2, 'h');
  w.box(B.x - 1, top, B.z - 1, B.w + 2, 5, B.d + 2, (i, j) => j === 4 ? 'W' : '1');
  w.box(B.x + 2, top, B.z + 2, B.w - 4, 5, B.d - 4, '');
  for (let f = 0; f < 3; f++) for (const wz of [B.z + 5, B.z + 24]) { wallWindow(B.x, wz, G0 + B.base + f * B.floor + 11, B.x); wallWindow(-1, wz, G0 + B.base + f * B.floor + 11, B.x + B.w - 1); }

  const balconies = [];
  opts.balconies.forEach((o, i) => {
    const col = i % 3, f = 2 - ((i / 3) | 0), x = B.x + 6 + col * 41, y = G0 + B.base + f * B.floor;
    w.sprite('door.open', x + 5, y + 3, BF, 1);
    const bars = 'WKB'[o.rail];
    for (let a = 0; a < 33; a++) { w.set(x + a, y + 9, BF + 11, 'K'); if (a % 4 === 0) w.box(x + a, y + 3, BF + 11, 1, 6, 1, a % 32 ? bars : 'K'); }
    w.box(x, y, BF + 1, 33, 3, 11, (a, j) => j === 1 ? 'g' : j === 2 ? 'W' : 'K');
    for (const sx of [x, x + 32]) for (let k = 1; k < 11; k++) { w.set(sx, y + 9, BF + k, 'K'); if (k % 4 === 0) w.box(sx, y + 3, BF + k, 1, 6, 1, bars); }
    // the awning: its rows step outwards
    art.sprites['awning.' + o.awning].forEach((r, j) => [...r].forEach((c, a) => { if (c !== '.') for (let k = 0; k < 2; k++) w.set(x + 2 + a, y + 30 - j, BF + 1 + j - k + (j > 6 ? 6 - j : 0), c); }));
    for (const [p, cx] of o.props) { const s = art.sprites[p]; w.sprite(p, x + cx - (s[0].length >> 1), y + 3, BF + 9, 4); }
    balconies.push({ i, x, y, box: [x, y, BF - 1, x + 33, y + 32, BF + 13] });
  });

  // ground floor: a bakery and the house door
  w.sprite('bigdoor.open', B.x + 14, G0, BF, 1);
  art.sprites['bigawning.O'].forEach((r, j) => [...r].forEach((c, a) => { if (c !== '.') { w.set(B.x + 8 + a, G0 + 33 - j, BF + 1 + j, c); w.set(B.x + 8 + a, G0 + 33 - j, BF + j, c); } }));
  w.box(B.x + 78, G0, BF, 24, 27, 1, (i, j) => i === 0 || i === 23 || j === 26 ? 'K' : i < 2 || i > 21 || j > 23 ? 'W' : i === 12 ? 'D' : (j % 9 === 4 ? 'b' : 'B'));
  w.box(B.x + 74, G0, BF + 1, 32, 2, 5, 'g');
  w.box(B.x + 9, G0 + 34, BF + 1, 55, 9, 3, (i, j) => i === 0 || i === 54 || j === 0 || j === 8 ? 'K' : 'D'); w.text('ΦΟΥΡΝΟΣ', B.x + 16, G0 + 35, BF + 4, 'W');
  w.sprite('crate', B.x + 60, G0, BF + 8, 6); w.sprite('olive', B.x + 110, G0, BF + 9, 6); w.sprite('bike', B.x - 0, G0, BF + 12, 2);

  // the roof: a water tank with its solar panel, as on every house in Cyprus, washing and a dish
  w.box(B.x + 12, top, B.z + 8, 2, 12, 2, 'G'); w.box(B.x + 32, top, B.z + 8, 2, 12, 2, 'G'); w.box(B.x + 12, top, B.z + 16, 2, 12, 2, 'G'); w.box(B.x + 32, top, B.z + 16, 2, 12, 2, 'G');
  for (let x = 0; x < 26; x++) for (let a = -7; a <= 7; a++) for (let b = -7; b <= 7; b++) if (a * a + b * b <= 50) w.set(B.x + 10 + x, top + 19 + a, B.z + 13 + b, x % 25 === 0 ? 'g' : x === 6 || x === 19 ? 'g' : 'W');
  for (let j = 0; j < 14; j++) w.box(B.x + 11, top + 2 + j, B.z + 36 - j, 24, 1, 2, i => i % 6 === 5 || j % 7 === 6 ? 'g' : (i + j) % 5 ? 'D' : 'B');
  w.sprite('dish', B.x + 52, top, B.z + 26, 2); w.box(B.x + 70, top, B.z + 22, 1, 20, 1, 'K'); w.box(B.x + 117, top, B.z + 22, 1, 20, 1, 'K'); w.box(B.x + 70, top + 19, B.z + 22, 48, 1, 1, 'G');
  w.sprite('laundry', B.x + 74, top + 12, B.z + 22, 1);
  w.box(B.x + 92, top, B.z + 4, 26, 18, 14, (i, j, k) => j === 17 ? 'W' : k === 13 && i > 8 && i < 17 && j < 13 ? 'B' : '1');

  // --- trees ---
  const tree = (x, z, h, r, fruit) => {
    w.box(x - 1, G0, z - 1, 3, h, 3, 'o');
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
      const q = a * a + b * b * 1.5 + c * c; if (q > r * r) continue;
      w.set(x + a, G0 + h + b + r - 3, z + c, fruit && q > r * r * .72 && rnd() < .035 ? fruit : ((a >> 1) + (b >> 1) * 3 + (c >> 1) * 5) % 7 < 2 ? 'e' : 'E');
    }
  };
  const cypress = (x, z, h) => { w.box(x - 1, G0, z - 1, 2, 5, 2, 'o'); for (let j = 0; j < h; j++) { const r = Math.max(.6, 5.4 * Math.sin(Math.PI * Math.pow((j + 3) / (h + 4), .62))); for (let a = -6; a <= 6; a++) for (let c = -6; c <= 6; c++) if (a * a + c * c <= r * r) w.set(x + a, G0 + 4 + j, z + c, (a + j * 2 + c) % 5 === 0 ? 'E' : 'e'); } };

  // --- 2. The kafeneio ---
  const K = { x: 170, z: 24, w: 100, d: 40, h: 40 }, KF = K.z + K.d - 1;
  w.box(K.x, G0, K.z, K.w, K.h, K.d, (i, j) => j < 4 ? 'b' : 'z');
  for (let j = 0; j < 20; j++) w.box(K.x - 3 + 0, G0 + K.h + j, K.z - 3 + j, K.w + 6, 1, K.d + 6 - j * 2, i => (i % 5 === 4 ? 'Q' : 'q'));
  w.sprite('bigdoor.open', K.x + 28, G0, KF, 1);
  for (const wx of [K.x + 4, K.x + 74]) w.box(wx, G0 + 8, KF, 22, 20, 1, (i, j) => i === 0 || j === 0 || i === 21 || j === 19 ? 'K' : i === 10 || i === 11 || j === 10 ? 'b' : j > 15 ? 'C' : 'N');
  for (let j = 0; j < 13; j++) for (let i = 0; i < 96; i++) { if (j === 12 && i % 6 > 3) continue; const c = ((i / 6) | 0) % 2 ? 'W' : 'B', cc = j > 9 ? (c === 'W' ? 'g' : 'D') : c; w.set(K.x + 2 + i, G0 + 38 - (j > 9 ? 9 + (j - 9) : j), KF + 1 + Math.min(j, 9) + (j > 9 ? 0 : 0), cc); if (j < 9) w.set(K.x + 2 + i, G0 + 37 - j, KF + 1 + j, cc); }
  w.box(K.x + 22, G0 + 41, KF + 3, 56, 11, 2, (i, j) => i === 0 || i === 55 || j === 0 || j === 10 ? 'K' : 'D'); w.text('ΚΑΦΕΝΕΙΟ', K.x + 27, G0 + 43, KF + 5, 'W');
  // bougainvillea on the corner
  for (let j = 0; j < 46; j++) for (let k = 0; k < 9; k++) { const a = Math.round(Math.sin(j / 6) * 3 + (rnd() - .5) * 9); w.set(K.x + 1 + Math.abs(a), G0 + j, KF + 1 + (k % 2), rnd() < .55 ? 'P' : 'E'); w.set(K.x - 1, G0 + j, KF - Math.abs(a) - 1, rnd() < .5 ? 'P' : 'E'); }
  tree(156, 46, 24, 14, null);

  const table = (x, z, cloth) => { w.box(x + 8, G0, z + 5, 2, 12, 2, 'K'); w.box(x + 5, G0, z + 3, 8, 1, 6, 'K'); w.box(x, G0 + 12, z, 18, 2, 12, (i, j) => j ? cloth : 'K'); };
  const chair = (x, z, back) => { w.box(x, G0 + 7, z, 9, 1, 8, 'T'); for (const [a, b] of [[0, 0], [8, 0], [0, 7], [8, 7]]) w.box(x + a, G0, z + b, 1, 7, 1, 'o'); w.box(x + (back ? 8 : 0), G0 + 8, z, 1, 9, 8, (i, j) => j % 3 === 2 ? 'o' : 'T'); };
  const T1 = { x: 211, z: 84 };
  table(T1.x, T1.z, 'W'); chair(T1.x - 18, T1.z + 1, false); chair(T1.x + 27, T1.z + 1, true);
  w.box(T1.x + 1, G0 + 14, T1.z + 1, 16, 1, 10, (i, j, k) => i === 7 || i === 8 || k === 0 || k === 9 || i === 0 || i === 15 ? 'o' : (i % 2 ? (k < 5 ? 'C' : 'r') : 'T'));
  for (const [a, b, c] of [[2, 2, 'W'], [2, 3, 'W'], [4, 7, 'K'], [10, 2, 'K'], [12, 7, 'W'], [13, 7, 'W'], [10, 3, 'K']]) w.set(T1.x + a, G0 + 15, T1.z + b, c);
  table(178, 76, 'W'); for (const [cx, cz] of [[182, 79], [190, 83]]) { w.box(cx, G0 + 14, cz, 4, 1, 4, 'g'); w.box(cx + 1, G0 + 15, cz + 1, 2, 2, 2, (i, j) => j ? 'o' : 'W'); } chair(166, 78, false);
  table(247, 78, 'W'); chair(268, 79, true); w.sprite('geranium', 250, G0 + 14, 85, 4);
  w.sprite('lemontree', 268, G0, 62, 9); w.sprite('basil', 196, G0, 68, 5); w.sprite('basil', 242, G0, 68, 5);

  // --- 3. The market and the souvla ---
  const stall = (x, z, c, goods) => {
    for (const [a, b] of [[0, 0], [37, 0], [0, 22], [37, 22]]) w.box(x + a, G0, z + b, 1, b ? 34 : 38, 1, 'K');
    for (let k = 0; k < 28; k++) for (let i = -2; i < 40; i++) { const s = (((i + 2) / 6) | 0) % 2 ? 'W' : c; w.set(x + i, G0 + 39 - ((k / 5) | 0), z - 2 + k, s); if (k === 27 && (i + 2) % 6 < 4) { w.set(x + i, G0 + 33, z - 2 + k, s); w.set(x + i, G0 + 32, z - 2 + k, s === 'W' ? 'g' : s); } }
    w.box(x + 1, G0, z + 10, 36, 10, 12, (i, j) => j === 9 ? 'T' : ((i / 4) | 0) % 2 ? 'g' : 'W');
    goods.forEach((f, n) => { w.box(x + 2 + n * 12, G0 + 10, z + 11, 11, 4, 10, (i, j, k) => i === 0 || i === 10 || k === 0 || k === 9 ? (j === 2 ? 'o' : 'T') : j < 3 ? f : (i + k * 2) % 3 ? f : ''); });
  };
  stall(290, 34, 'E', ['Y', 'E', 'R']); stall(336, 34, 'R', ['O', 'r', 'Y']);
  // watermelons on the ground
  for (const [mx, mz, r] of [[292, 66, 5], [303, 69, 4], [298, 75, 4]]) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) if (a * a + b * b + c * c <= r * r + 1) w.set(mx + a, G0 + r + b, mz + c, (((Math.atan2(b, c) + 4) * 2.6) | 0) % 2 ? 'e' : 'E');
  // the grill
  const S = { x: 306, z: 92 };
  for (const [a, b] of [[2, 1], [55, 1], [2, 11], [55, 11]]) w.box(S.x + a, G0, S.z + b, 2, 11, 2, 'K');
  w.box(S.x, G0 + 11, S.z, 59, 7, 15, (i, j, k) => j === 6 && i > 0 && i < 58 && k > 0 && k < 14 ? (rnd() < .3 ? 'Y' : rnd() < .5 ? 'O' : 'R') : 'G');
  for (const sz of [S.z + 4, S.z + 10]) { w.box(S.x - 5, G0 + 23, sz, 69, 1, 1, 'K'); for (let n = 0; n < 6; n++) w.box(S.x + 5 + n * 9, G0 + 20, sz - 2, 7, 7, 5, (i, j, k) => (i + j + k + n) % 6 === 0 ? 'O' : n % 2 ? 'T' : 'o'); }
  tree(282, 28, 26, 15, 'O');

  // --- 4. The church ---
  const C = { x: 386, z: 20, w: 50, d: 46, h: 44 }, CF = C.z + C.d - 1;
  w.box(C.x, G0, C.z, C.w, C.h, C.d, 'W'); w.box(C.x - 1, G0 + C.h, C.z - 1, C.w + 2, 2, C.d + 2, 'Z');
  w.box(C.x + 9, G0 + C.h + 2, C.z + 7, 32, 8, 32, (i, j, k) => j > 1 && j < 7 && (i % 8 === 4 || k % 8 === 4) ? 'N' : 'W');
  for (let j = 0; j < 17; j++) { const r = Math.sqrt(17 * 17 - j * j); for (let a = -17; a <= 17; a++) for (let c = -17; c <= 17; c++) if (a * a + c * c <= r * r) w.set(C.x + 25 + a, G0 + C.h + 10 + j, C.z + 23 + c, ((a + 40) % 8 === 0) ? 'B' : 'b'); }
  w.box(C.x + 24, G0 + C.h + 27, C.z + 22, 2, 11, 2, 'Y'); w.box(C.x + 21, G0 + C.h + 33, C.z + 22, 8, 2, 2, 'Y');
  w.box(C.x + 16, G0, CF, 18, 26, 1, (i, j) => { const a = i - 8.5, arch = j > 17 && a * a + (j - 17) * (j - 17) > 72; return arch ? 'W' : i === 0 || i === 17 ? 'K' : i === 8 || i === 9 ? 'K' : j % 8 === 7 ? 'o' : 'T'; });
  for (const wx of [C.x + 5, C.x + 38]) w.box(wx, G0 + 16, CF, 7, 12, 1, (i, j) => i === 0 || i === 6 || j === 0 || j === 11 ? 'b' : 'N');
  for (const wz of [C.z + 8, C.z + 28]) for (const fx of [C.x, C.x + C.w - 1]) w.box(fx, G0 + 16, wz, 1, 12, 7, (i, j, k) => k === 0 || k === 6 || j === 0 || j === 11 ? 'b' : 'N');
  w.box(C.x + 13, G0, CF + 1, 24, 2, 6, 'Z');
  cypress(378, 40, 50); cypress(444, 44, 42);
  for (let i = 0; i < 26; i++) w.sprite('geranium', 376 + (i % 2) * 60, G0, 70 + ((i / 2) | 0) * 0, 5);

  const staticMesh = upload(mesh(w, true));

  // ---- things that move ----
  const model = (names, thick, o = {}) => names.map(n => {
    const s = art.sprites[n], g = new Grid(s[0].length, s.length, thick); g.sprite(n, 0, 0, thick - 1, thick, o); return upload(mesh(g, false));
  });
  const actors = [], hits = [];
  const act = (names, x, z, o = {}) => {
    const s = art.sprites[names[0]], a = { frames: model(names, o.t || 5, { ...o, swap: { n: 'j', N: 'J', ...o.swap } }), x: x, y: o.y || G0, z, hop: 0, clip: -1, rate: o.rate || 0, phase: rnd() * 9, move: o.move, key: o.key, hover: 0 };
    a.box = [x, a.y, z, x + s[0].length, a.y + s.length, z + (o.t || 5)];
    actors.push(a); if (o.key) hits.push(a); return a;
  };
  const shutters = balconies.map(b => { const a = act(['door.shut'], b.x + 5, BF + 1, { t: 1, y: b.y + 3 }); a.lift = 0; a.want = 0; b.key = 'balcony:' + b.i; b.hover = 0; b.shutter = a; hits.push(b); return a; });
  const g1 = act(['grandpa'], T1.x - 18, T1.z + 2, { t: 7, y: G0, key: 'grandpa:0' });
  const g2 = act(['grandpa'], T1.x + 18, T1.z + 2, { t: 7, y: G0, key: 'grandpa:1', flip: true, swap: { B: 'r', G: 'o' } });
  act(['cat', 'cat2'], T1.x - 34, 98, { t: 4, rate: 1.1, key: 'cat' });
  act(['man'], 256, 92, { t: 5, flip: true, swap: { B: 'E' }, key: 'say:0' });
  act(['seller'], 302, 38, { t: 5, key: 'say:1' }); act(['granny'], 349, 38, { t: 5, key: 'say:2' });
  act(['man2'], 372, 94, { t: 5, key: 'say:3' }); act(['kid'], 288, 96, { t: 4, key: 'say:4' });
  act(['bride'], 395, 82, { t: 5, key: 'say:5' }); act(['groom'], 414, 82, { t: 5, key: 'say:5' });
  act(['up'], 432, 90, { t: 5, rate: 2, key: 'say:6' }); act(['granny'], 150, 78, { t: 5, key: 'say:7', swap: { R: 'B', W: 'Y' } });

  // the boat
  { const g = new Grid(46, 34, 16);
    for (let j = 0; j < 8; j++) for (let k = 0; k < 16; k++) for (let i = 0; i < 46; i++) { const t = Math.abs(k - 7.5) / 8, l = 3 + (7 - j) * .8 + t * t * 14; if (i >= l && i <= 45 - l && (j < 2 || t > .62 || i < l + 2 || i > 43 - l || j === 3)) g.set(i, j, k, j === 7 ? 'W' : j === 6 ? 'R' : j < 2 ? 'D' : j === 3 && t <= .62 ? 'T' : 'B'); }
    g.box(24, 4, 5, 9, 10, 6, (i, j) => j === 9 ? 'R' : j > 4 && j < 8 && i % 4 ? 'N' : 'W'); g.box(16, 4, 7, 1, 26, 1, 'o'); for (let j = 0; j < 18; j++) for (let i = 0; i < 12 - j * .62; i++) g.set(17 + i, 11 + j, 7, 'W');
    actors.push({ frames: [upload(mesh(g, false))], x: 118, y: G0 - 5, z: 134, hop: 0, clip: -1, rate: 0, phase: 0, move: 'boat', hover: 0 }); }
  // smoke over the coals
  { const g = new Grid(8, 5, 5); g.box(1, 0, 1, 6, 5, 3, 'g'); g.box(0, 1, 0, 8, 3, 5, 'g'); const m = upload(mesh(g, false));
    for (let i = 0; i < 6; i++) actors.push({ frames: [m], x: S.x + 6 + i * 8, y: G0 + 28, z: S.z + 5, hop: 0, clip: -1, rate: 0, phase: i / 6 + rnd() * .1, move: 'smoke', hover: 0 }); }
  // garland and lamps between the trees and the church
  { const g = new Grid(60, 14, 1), cs = 'YRBEO'; for (let i = 0; i < 60; i++) { const y = 3 + Math.round(9 * Math.pow((i - 30) / 30, 2)); g.set(i, y, 0, 'K'); if (i % 6 === 3) { g.set(i, y - 1, 0, cs[(i / 6 | 0) % 5]); g.set(i, y - 2, 0, cs[(i / 6 | 0) % 5]); } }
    const m = upload(mesh(g, false)); for (const [x, z] of [[380, 92]]) { actors.push({ frames: [m], x, y: G0 + 40, z, hop: 0, clip: -1, rate: 0, phase: 0, hover: 0 }); } }
  // the yellow marker over the thing worth pressing
  const mark = (() => { const g = new Grid(9, 8, 3); for (let j = 0; j < 8; j++) for (let i = 0; i < 9; i++) { const half = j < 5 ? j : 2; if (Math.abs(i - 4) <= half && !(j >= 5 && Math.abs(i - 4) > 1)) g.box(i, j, 0, 1, 1, 3, 'Y'); } return { frames: [upload(mesh(g, false))], hop: 0, clip: -1, rate: 0, phase: 0, move: 'mark', hover: 0, x: 0, y: -99, z: 0 }; })();
  actors.push(mark);
  // confetti
  const bits = ['Y', 'R', 'B', 'E', 'P'].map(c => { const g = new Grid(2, 2, 2); g.box(0, 0, 0, 2, 2, 2, c); return upload(mesh(g, false)); }), confetti = [];

  // =====================================================================================
  // Camera and frame
  // =====================================================================================
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const st = { night: opts.night ? 1 : 0, wantNight: opts.night ? 1 : 0, turn: 0, wantTurn: 0, progress: 0, time: 0 };
  let cam = null, vw = 1, vh = 1, dpr = 1, running = false, last = 0, seen = true;
  const basis = (yaw, pitch) => { const s = Math.sin(yaw), c = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch); return { r: [c, 0, -s], u: [-s * sp, cp, -c * sp], f: [-s * cp, -sp, -c * cp] }; };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  function resize() {
    const r = canvas.getBoundingClientRect(); vw = Math.max(1, r.width); vh = Math.max(1, r.height); dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.round(vw * dpr), H = Math.round(vh * dpr); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    gl.viewport(0, 0, W, H); wake();
  }
  // Each stop: the point looked at, turn, tilt, and how many voxels must fit (across, down) in the free part of the screen.
  function shot(i) {
    const s = opts.stops[i], a = opts.area(i, vw, vh);            // a: free rectangle in px: x, y, w, h
    const scale = Math.min(a.w / s.fit[0], a.h / s.fit[1]);       // px per voxel
    return { t: s.at, yaw: s.yaw, pitch: s.pitch, scale, ox: ((a.x + a.w / 2) / vw) * 2 - 1, oy: 1 - ((a.y + a.h / 2) / vh) * 2 };
  }
  function camera() {
    const p = clamp(st.progress, 0, opts.stops.length - 1), i = Math.min(opts.stops.length - 2, Math.floor(p)), k = still.matches ? Math.round(p - i) : smooth(p - i);
    const a = shot(i), b = shot(i + 1), m = (x, y) => x + (y - x) * k;
    const c = { t: a.t.map((v, n) => m(v, b.t[n])), yaw: m(a.yaw, b.yaw) + st.turn, pitch: m(a.pitch, b.pitch), scale: Math.exp(m(Math.log(a.scale), Math.log(b.scale))), ox: m(a.ox, b.ox), oy: m(a.oy, b.oy) };
    Object.assign(c, basis(c.yaw, c.pitch)); return c;
  }
  const project = q => { const d = [q[0] - cam.t[0], q[1] - cam.t[1], q[2] - cam.t[2]]; return [(cam.ox + 1) / 2 * vw + dot(d, cam.r) * cam.scale, (1 - cam.oy) / 2 * vh - dot(d, cam.u) * cam.scale]; };

  function pick(px, py) {
    if (!cam) return null;
    const a = (px - (cam.ox + 1) / 2 * vw) / cam.scale, b = -(py - (1 - cam.oy) / 2 * vh) / cam.scale;
    const o = [0, 1, 2].map(n => cam.t[n] + cam.r[n] * a + cam.u[n] * b - cam.f[n] * 600), dir = cam.f; let best = null, bt = 1e9;
    for (const h of hits) {
      let t0 = -1e9, t1 = 1e9; for (let n = 0; n < 3; n++) { const lo = (h.box[n] - 1 - o[n]) / dir[n], hi = (h.box[n + 3] + 1 - o[n]) / dir[n]; t0 = Math.max(t0, Math.min(lo, hi)); t1 = Math.min(t1, Math.max(lo, hi)); }
      if (t0 < t1 && t0 < bt) { bt = t0; best = h; }
    }
    return best;
  }

  function frame(now) {
    if (!running) return;
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; st.time += dt;
    const ease = (v, to, sp) => still.matches ? to : Math.abs(to - v) < .002 ? to : v + (to - v) * (1 - Math.exp(-dt * sp));
    st.night = ease(st.night, st.wantNight, 5); st.turn = ease(st.turn, st.wantTurn, 9);
    cam = camera();
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform3fv(U.uT, cam.t); gl.uniform3fv(U.uR, cam.r); gl.uniform3fv(U.uU, cam.u); gl.uniform3fv(U.uF, cam.f);
    gl.uniform4f(U.uV, vw / 2 / cam.scale, vh / 2 / cam.scale, cam.ox, cam.oy);
    gl.uniform1f(U.uNight, st.night); gl.uniform1f(U.uTime, still.matches ? 0 : st.time);
    const c7 = id['7'] * 3; gl.uniform3f(U.uSeaHi, ...[0, 1, 2].map(n => day[c7 + n] + (night[c7 + n] - day[c7 + n]) * st.night));
    const draw = (m, x, y, z, clip, hov) => { gl.uniform3f(U.uO, x, y, z); gl.uniform1f(U.uClip, clip); gl.uniform1f(U.uHover, hov); gl.bindVertexArray(m.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m.n); };
    draw(staticMesh, 0, 0, 0, -1, 0);
    const T = still.matches ? 0 : st.time;
    for (const s of shutters) { if (s.lift !== s.want) { s.lift = still.matches ? s.want : s.lift + Math.sign(s.want - s.lift) * Math.min(Math.abs(s.want - s.lift), dt * 34); } s.clip = Math.round(s.lift); }
    for (const a of actors) {
      let { x, y, z } = a; const n = a.rate ? Math.floor(T * a.rate + a.phase) % a.frames.length : 0;
      if (a.hop > 0) { a.hop = Math.max(0, a.hop - dt * 2.4); y += Math.round(Math.abs(Math.sin(a.hop * Math.PI * 2)) * 6); }
      if (a.move === 'boat') { x += Math.round(Math.sin(T / 9) * 40); y += Math.round(Math.sin(T * 1.3)); }
      if (a.move === 'smoke') { const k = (T * .16 + a.phase) % 1; if (still.matches && a.phase > .5) continue; y += Math.round(k * 62); x += Math.round(Math.sin(k * 7 + a.phase * 9) * 4 + k * 12); if (k > .92) continue; }
      if (a.move === 'mark') { if (a.y < 0) continue; y += Math.round(Math.abs(Math.sin(T * 3)) * 3); }
      if (a.lift >= 20) continue;
      draw(a.frames[n], x, y, z, a.lift ? a.clip : -1, a.hover ? 1 : 0);
    }
    for (let i = confetti.length - 1; i >= 0; i--) { const c = confetti[i]; c.v[1] -= dt * 90; for (let n = 0; n < 3; n++) c.p[n] += c.v[n] * dt; if (c.p[1] < G0) { confetti.splice(i, 1); continue; } draw(bits[c.c], Math.round(c.p[0]), Math.round(c.p[1]), Math.round(c.p[2]), -1, 0); }
    opts.onframe && opts.onframe(api);
    if (still.matches && !dirty) { running = false; return; }
    dirty = false; requestAnimationFrame(frame);
  }
  let dirty = true;
  function wake() { dirty = true; if (!running && seen && !document.hidden) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  document.addEventListener('visibilitychange', () => { if (document.hidden) running = false; else wake(); });
  new ResizeObserver(resize).observe(canvas);

  // ---- pointer: drag sideways to look round, press to talk ----
  let down = null, over = null;
  const at = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, turn: st.wantTurn, moved: false }; });
  addEventListener('pointermove', e => {
    if (down) { const dx = e.clientX - down.x; if (Math.abs(dx) > 6) { down.moved = true; st.wantTurn = clamp(down.turn - dx / 320, -.75, .95); wake(); } return; }
    if (e.pointerType !== 'mouse' || e.target !== canvas) { if (over) { over.hover = 0; if (over.shutter) over.shutter.hover = 0; over = null; } return; }
    const h = pick(...at(e)); if (h !== over) { for (const o of [over, h]) if (o) { o.hover = o === h ? 1 : 0; if (o.shutter) o.shutter.hover = o.hover; } over = h; canvas.style.cursor = h ? 'pointer' : 'grab'; wake(); }
  });
  addEventListener('pointerup', e => { if (down && !down.moved && e.target === canvas) { const h = pick(...at(e)); if (h) opts.onpress(h.key, h); } down = null; });
  addEventListener('pointercancel', () => { down = null; });

  const api = {
    project, wake, balconies, show(v) { if (v !== seen) { seen = v; if (v) wake(); else running = false; } }, actors: { g1, g2 },
    find: key => hits.find(h => h.key === key),
    open(i, v = true) { shutters[i].want = v ? 20 : 0; wake(); },
    isOpen: i => shutters[i].want > 0,
    hop(a) { if (!still.matches) a.hop = 1; wake(); },
    point(h) { if (!h) mark.y = -99; else { mark.x = Math.round((h.box[0] + h.box[3]) / 2) - 4; mark.y = h.box[4] + (h.shutter ? -13 : 5); mark.z = h.box[5] + (h.shutter ? 1 : -3); } wake(); },
    progress(p) { if (p !== st.progress) { st.progress = p; st.wantTurn *= .9; wake(); } },
    night(v) { st.wantNight = v ? 1 : 0; wake(); },
    party(box) { if (still.matches) return; for (let i = 0; i < 90; i++) confetti.push({ c: i % 5, p: [box[0] + Math.random() * (box[3] - box[0]), box[4], box[5] + Math.random() * 14], v: [(Math.random() - .5) * 70, 20 + Math.random() * 70, Math.random() * 30] }); wake(); },
  };
  resize();
  return api;
}

window.createStreet = createStreet;
})();
(() => {
// Ties the 3D street to the text of the page. Without WebGL or JavaScript the page still reads in full.

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const T = JSON.parse($('#data').textContent), root = document.documentElement;
let street = null;

// ---------- day and night ----------
const nightBtn = $('.sky-switch'), isNight = () => root.dataset.sky === 'night';
const label = () => { const t = isNight() ? T.ui.day : T.ui.night; nightBtn.setAttribute('aria-label', t); nightBtn.title = t; };
nightBtn.hidden = false; label();
nightBtn.addEventListener('click', () => { root.dataset.sky = isNight() ? 'day' : 'night'; label(); if (street) street.night(isNight()); });

// ---------- a Greek voice, only one that lives on the visitor's own device ----------
let voice = null;
const synth = window.speechSynthesis;
function findVoice() {
  voice = synth.getVoices().find(v => /^el/i.test(v.lang) && v.localService) || null;
  $$('.listen').forEach(b => { b.hidden = !voice; });
}
if (synth) { findVoice(); if (synth.addEventListener) synth.addEventListener('voiceschanged', findVoice); }
function say(text) {
  if (!voice) return;
  synth.cancel(); const u = new SpeechSynthesisUtterance(text); u.voice = voice; u.lang = voice.lang; u.rate = .85; synth.speak(u);
}

// ---------- balconies ----------
const card = $('#word'), bar = $('#bar'), opened = new Set([4, 8]);
let current = -1, party = false;
function nextShut() {
  for (let k = 1; k <= T.words.length; k++) { const i = (current + k) % T.words.length; if (!opened.has(i)) return i; }
  return (current + 1) % T.words.length;
}
function showWord(i, byHand) {
  const w = T.words[i]; current = i; opened.add(i);
  $('.gr', card).textContent = w.gr; $('.say', card).textContent = w.say;
  $('.mean', card).textContent = w.mean; $('.story', card).textContent = w.story;
  const cy = $('.cy', card); cy.hidden = !w.cy;
  if (w.cy) { $('b', cy).textContent = w.cy; $('span', cy).textContent = w.cyNote ? '(' + w.cyNote + ')' : ''; }
  [...bar.children].forEach((b, n) => b.classList.toggle('on', n < opened.size));
  const all = opened.size === T.words.length;
  $('#count').textContent = all ? T.ui.all : T.ui.opened.replace('{n}', opened.size).replace('{m}', T.words.length);
  if (!street) return;
  street.open(i);
  if (byHand && all && !party) { party = true; const b = street.balconies[1].box; street.party([b[0] - 40, b[1], b[2], b[3] + 40, b[4], b[5]]); }
  aim();
}
$('#next').addEventListener('click', () => showWord(nextShut(), true));
$('.listen', card).addEventListener('click', () => say(T.words[current].gr));

// ---------- the grandpas ----------
const talk = $('#talk'), bubble = $('#bubble');
let line = 0, speaker = null, bubbleOff = 0;
function speak(a, [greek, meaning]) {
  speaker = a; bubble.textContent = ''; const g = document.createElement('span'), m = document.createElement('small');
  g.lang = 'el'; g.textContent = greek; m.textContent = meaning || ''; bubble.append(g, m);  bubble.hidden = false; bubbleOff = performance.now() + 5200; street.wake(); }
function showLine(i) {
  line = i % T.lines.length; const l = T.lines[line];
  $('.gr', talk).textContent = l.gr; $('.say', talk).textContent = l.say; $('.mean', talk).textContent = l.mean;
  const n = $('.notes', talk); n.textContent = ''; n.hidden = !l.notes.length;
  for (const [cypriot, standard] of l.notes) {
    const li = document.createElement('li'), a = document.createElement('b'), b = document.createElement('b');
    a.lang = b.lang = 'el'; a.textContent = cypriot; b.textContent = standard;
    li.append(a, document.createTextNode(T.ui.std), b); n.append(li);
  }
  if (street && stopNow === 2) { const who = street.actors[line % 2 ? 'g2' : 'g1']; street.hop(who); speak(who, [l.short]); aim(); }
}
$('#more').addEventListener('click', () => showLine(line + 1));
$('.listen', talk).addEventListener('click', () => say(T.lines[line].gr));

// ---------- the street ----------
const canvas = $('#street'), stops = $$('.stop'), wide = matchMedia('(min-width: 900px)'), head = $('.top');
let stopNow = 0;
function aim() {
  if (!street) return;
  if (stopNow === 1) street.point(opened.size === T.words.length ? null : street.find('balcony:' + nextShut()));
  else if (stopNow === 2) street.point(street.find('grandpa:' + ((line + 1) % 2)));
  else if (stopNow === 3) street.point(street.find('say:3'));
  else street.point(null);
}
function where() {               // the scroll position as a number of stops: 0 to 3
  const vh = stops[0].offsetHeight || innerHeight; let p = 0;
  stops.forEach((s, i) => { if (i) p += Math.min(1, Math.max(0, (vh - s.getBoundingClientRect().top) / s.offsetHeight)); });
  street.show(stops[0].getBoundingClientRect().bottom > 0 || (stops[1].getBoundingClientRect().top < innerHeight && stops.at(-1).getBoundingClientRect().bottom > 0));
  street.progress(p);
  const now = Math.round(p);
  if (now !== stopNow) { stopNow = now; bubble.hidden = true; aim(); if (now === 2) showLine(line); }
}
// The free part of the screen for each stop: beside the text on a wide screen, above it on a phone.
function area(i, vw, vh) {
  vh = Math.min(vh, stops[i].offsetHeight);
  const p = $('.panel', stops[i]), top = head.offsetHeight;
  if (wide.matches) {
    if (i === 0) return { x: vw * .42, y: top + 20, w: vw * .37, h: vh - top - 40 };
    const left = p.offsetLeft + p.offsetWidth + 24;
    return { x: left, y: top + 20, w: vw - left - 24, h: vh - top - 50 };
  }
  if (i === 0) { const y = Math.min(p.offsetTop + p.offsetHeight, vh * .62); return { x: -vw * .04, y, w: vw * .72, h: Math.max(160, vh - y - 6) }; }
  return { x: 10, y: top + 6, w: vw - 20, h: Math.max(150, vh - p.offsetHeight - top - 26) };
}
const phone = !wide.matches;
const STOPS = [
  phone ? { at: [84, 84, 74], yaw: -.42, pitch: .38, fit: [150, 262] } : { at: [104, 84, 74], yaw: -.44, pitch: .38, fit: [214, 250] },
  { at: [79, 110, 66], yaw: -.30, pitch: .24, fit: [146, 138] },
  { at: [220, 34, 78], yaw: -.22, pitch: .34, fit: phone ? [112, 84] : [128, 92] },
  phone ? { at: [372, 44, 74], yaw: .30, pitch: .40, fit: [176, 120] } : { at: [366, 44, 74], yaw: .34, pitch: .40, fit: [190, 128] },
];
function onpress(key, h) {
  const [k, n] = key.split(':');
  if (k === 'balcony') showWord(Number(n), true);
  else if (k === 'grandpa') { if (stopNow === 2) showLine(line + 1); else { street.hop(h); speak(h, [T.lines[0].short]); } }
  else { street.hop(h); speak(h, k === 'cat' ? T.ui.cat : T.says[Number(n)]); }
}
function onframe(s) {
  if (bubble.hidden) return;
  if (performance.now() > bubbleOff) { bubble.hidden = true; return; }
  const b = speaker.box, q = s.project([(b[0] + b[3]) / 2, b[4] + 3, (b[2] + b[5]) / 2]), w = canvas.clientWidth;
  const half = bubble.offsetWidth / 2, x = Math.min(w - half - 10, Math.max(half + 10, q[0]));
  const y = Math.max(head.offsetHeight + 4, q[1] - bubble.offsetHeight - 12);
  bubble.style.transform = `translate(${Math.round(x - half)}px, ${Math.round(y)}px)`;
  bubble.style.setProperty('--tip', Math.round(q[0] - x + half) + 'px');
  bubble.style.visibility = q[0] < -20 || q[0] > w + 20 ? 'hidden' : 'visible';
}
try {
  street = createStreet(canvas, T.art, { night: isNight(), stops: STOPS, area, balconies: T.words.map(w => w.balcony), onpress, onframe });
} catch (e) { console.error(e); street = null; }

if (!street) root.classList.remove('live');
if (street) {
  root.classList.add('live'); canvas.classList.add('ready');
  addEventListener('scroll', where, { passive: true }); addEventListener('resize', where);
  setTimeout(() => street.open(4), 600); setTimeout(() => street.open(8), 1050);
  if (/^(127|localhost)/.test(location.hostname)) window.__street = street;   // for local checks
}
showWord(0); showLine(0); if (street) where();

// ---------- one scroll, one screen ----------
// A finger is handled by scroll snapping in the stylesheet. Here: wheel, trackpad, keys and the scroll bar.
const fingers = matchMedia('(hover: none) and (pointer: coarse)'), tallEnough = matchMedia('(min-height: 560px)'), calm = matchMedia('(prefers-reduced-motion: reduce)');
const screens = $$('.stop, .sect'), paging = () => street && tallEnough.matches && !fingers.matches;
let moving = 0, wentAt = 0, lastWheel = 0, usual = 0, settleTimer = 0, held = false;
const limit = () => root.scrollHeight - innerHeight;
function span(i) {               // where screen i starts and, if it is taller than the window, how far it scrolls
  const r = screens[i].getBoundingClientRect(), a = Math.min(limit(), Math.round(r.top + scrollY));
  const more = Math.round(r.height - innerHeight);   // up to 60 px is mostly the empty edge of the section
  return i === screens.length - 1 ? [limit(), limit()] : [a, more > 60 ? Math.min(limit(), a + more) : a];
}
function here() {                // the nearest screen and how far the page is from it
  let best = 0, gap = Infinity;
  screens.forEach((_, i) => { const [a, b] = span(i), d = Math.max(a - scrollY, scrollY - b, 0); if (d < gap) { gap = d; best = i; } });
  return [best, gap];
}
function glide(y) {
  cancelAnimationFrame(moving); root.style.scrollBehavior = 'auto'; wentAt = performance.now();
  const from = scrollY, way = y - from, t0 = performance.now(), time = calm.matches ? 0 : 760;
  if (!time || Math.abs(way) < 2) { scrollTo(0, y); moving = 0; return; }
  const step = now => {
    const t = Math.min(1, Math.max(0, (now - t0) / time)), e = t < .5 ? 4 * t * t * t : 1 - Math.pow(2 - 2 * t, 3) / 2;
    scrollTo(0, from + way * e); moving = t < 1 ? requestAnimationFrame(step) : 0;
  };
  moving = requestAnimationFrame(step);
}
function turn(dir) {
  const [i, gap] = here(), [a, b] = span(i);
  if (gap > 2 && (dir > 0 ? scrollY < a : scrollY > b)) return glide(dir > 0 ? a : b);
  const n = i + dir; if (n >= 0 && n < screens.length) glide(span(n)[dir > 0 ? 0 : 1]);
}
function inside(delta) {         // a screen taller than the window scrolls to its edge first
  const [i, gap] = here(), [a, b] = span(i); if (gap > 2 || b - a < 6) return false;
  const y = Math.min(b, Math.max(a, scrollY + delta)); if (Math.abs(y - scrollY) < 1) return false;
  root.style.scrollBehavior = 'auto'; scrollTo(0, y); return true;
}
addEventListener('wheel', e => {
  if (!paging() || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !e.deltaY) return;
  e.preventDefault();
  const now = performance.now(), px = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? innerHeight : 1), size = Math.abs(px);
  // a trackpad keeps sending ever smaller steps after the fingers are gone: that tail must not turn a second page
  const fresh = now - lastWheel > 160 || size > usual * 1.6 + 6, steady = now - wentAt > 1300 && size >= usual * .97;
  usual = now - lastWheel > 160 ? size : usual * .8 + size * .2; lastWheel = now;
  if (moving || now - wentAt < 420) return;
  if (inside(px)) { if (!fresh) wentAt = now - 420; return; }
  if (fresh || steady) turn(Math.sign(px));
}, { passive: false });
addEventListener('keydown', e => {
  if (!paging() || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  const onControl = e.target.closest && e.target.closest('a, button, input, select, textarea');
  const dir = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1, ' ': onControl ? 0 : e.shiftKey ? -1 : 1 }[e.key];
  if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); glide(e.key === 'Home' ? 0 : limit()); return; }
  if (!dir) return;
  e.preventDefault(); if (!moving && !inside(dir * innerHeight * .7)) turn(dir);
});
// the scroll bar, the Tab key or a resized window can leave the page between two screens: finish the move
function settle() {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => { if (!paging() || moving) return; if (held) return settle(); const [i, gap] = here(), [a, b] = span(i); if (gap > 2) glide(scrollY < a ? a : b); }, 260);
}
addEventListener('scroll', settle, { passive: true }); addEventListener('resize', settle);
addEventListener('pointerdown', () => { held = true; }, true); for (const n of ['pointerup', 'pointercancel', 'blur']) addEventListener(n, () => { held = false; settle(); }, true);
$('a[href="#inside"]').addEventListener('click', e => { if (paging()) { e.preventDefault(); glide(span(1)[0]); } });

})();
