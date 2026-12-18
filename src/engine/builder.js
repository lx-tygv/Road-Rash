// ==================== builder.js ====================
// ============================================================================
// builder.js — procedural mesh builder (pos3 normal3 color3 emis1 metal1)
// ============================================================================
function rotVec3(x, y, z, rx, ry, rz, out) {
  // Rz * Ry * Rx
  const sx = Math.sin(rx), cx = Math.cos(rx);
  const sy = Math.sin(ry), cy = Math.cos(ry);
  const sz = Math.sin(rz), cz = Math.cos(rz);
  const y1 = y * cx - z * sx, z1 = y * sx + z * cx;
  const x2 = x * cy + z1 * sy, z2 = -x * sy + z1 * cy;
  out[0] = x2 * cz - y1 * sz;
  out[1] = x2 * sz + y1 * cz;
  out[2] = z2;
  return out;
}

const _rv = [0, 0, 0];
const _bu = [0, 0, 0], _bv = [0, 0, 0];

class MeshBuilder {
  constructor() {
    this.data = [];
    this.count = 0;
    this.stride = 11;
    // Optional vertex translation (used to bake merged geometry at a fixed offset).
    this.ox = 0; this.oy = 0; this.oz = 0;
  }
  get empty() { return this.count === 0; }
  vert(px, py, pz, nx, ny, nz, c, emis = 0, metal = 0) {
    const d = this.data;
    d.push(px + this.ox, py + this.oy, pz + this.oz, nx, ny, nz, c[0], c[1], c[2], emis * 0.82, metal);
    this.count++;
  }
  // Adds triangle with computed face normal. Color per call.
  tri(p0, p1, p2, c, emis = 0, metal = 0) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.vert(p0[0], p0[1], p0[2], nx, ny, nz, c, emis, metal);
    this.vert(p1[0], p1[1], p1[2], nx, ny, nz, c, emis, metal);
    this.vert(p2[0], p2[1], p2[2], nx, ny, nz, c, emis, metal);
  }
  // Quad p0..p3 CCW from outside. Smooth normals optional.
  quad(p0, p1, p2, p3, c, emis = 0, metal = 0) {
    this.tri(p0, p1, p2, c, emis, metal);
    this.tri(p0, p2, p3, c, emis, metal);
  }
  quadN(p0, p1, p2, p3, n0, n1, n2, n3, c, emis = 0, metal = 0) {
    this.vert(p0[0], p0[1], p0[2], n0[0], n0[1], n0[2], c, emis, metal);
    this.vert(p1[0], p1[1], p1[2], n1[0], n1[1], n1[2], c, emis, metal);
    this.vert(p2[0], p2[1], p2[2], n2[0], n2[1], n2[2], c, emis, metal);
    this.vert(p0[0], p0[1], p0[2], n0[0], n0[1], n0[2], c, emis, metal);
    this.vert(p2[0], p2[1], p2[2], n2[0], n2[1], n2[2], c, emis, metal);
    this.vert(p3[0], p3[1], p3[2], n3[0], n3[1], n3[2], c, emis, metal);
  }
  cylinder(p0, p1, r0, r1, c, emis = 0, metal = 0, segs = 8, caps = true) {
    let dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
    const len = Math.hypot(dx, dy, dz) || 1e-6; dx /= len; dy /= len; dz /= len;
    // u perpendicular to d
    let rx = 0, ry = 1, rz = 0;
    if (Math.abs(dy) > 0.9) { rx = 1; ry = 0; rz = 0; }
    // u = normalize(cross(ref, d))
    let ux = ry * dz - rz * dy, uy = rz * dx - rx * dz, uz = rx * dy - ry * dx;
    let l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
    // v = cross(d, u)
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    const ring = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      const nx = ca * ux + sa * vx, ny = ca * uy + sa * vy, nz = ca * uz + sa * vz;
      ring.push({ nx, ny, nz, a: [p0[0] + nx * r0, p0[1] + ny * r0, p0[2] + nz * r0], b: [p1[0] + nx * r1, p1[1] + ny * r1, p1[2] + nz * r1] });
    }
    for (let i = 0; i < segs; i++) {
      const q = ring[i], w = ring[i + 1];
      this.quadN(q.a, w.a, w.b, q.b, [q.nx, q.ny, q.nz], [w.nx, w.ny, w.nz], [w.nx, w.ny, w.nz], [q.nx, q.ny, q.nz], c, emis, metal);
    }
    if (caps) {
      if (r0 > 1e-4) {
        for (let i = 0; i < segs; i++) {
          const q = ring[i], w = ring[i + 1];
          this.tri(p0, w.a, q.a, c, emis, metal);
        }
      }
      if (r1 > 1e-4) {
        for (let i = 0; i < segs; i++) {
          const q = ring[i], w = ring[i + 1];
          this.tri(p1, q.b, w.b, c, emis, metal);
        }
      }
    }
  }
  limb(p0, p1, r, c, emis = 0, metal = 0, segs = 6, caps = true) {
    this.cylinder(p0, p1, r, r, c, emis, metal, segs, caps);
  }
  sphere(cx, cy, cz, rx, ry, rz, c, emis = 0, metal = 0, segs = 10, rings = 6) {
    const grid = [];
    for (let j = 0; j <= rings; j++) {
      const phi = -Math.PI / 2 + (j / rings) * Math.PI;
      const cp = Math.cos(phi), sp = Math.sin(phi);
      const row = [];
      for (let i = 0; i <= segs; i++) {
        const th = (i / segs) * TAU, ct = Math.cos(th), st = Math.sin(th);
        const nx = cp * ct / rx, ny = sp / ry, nz = cp * st / rz;
        const nl = Math.hypot(nx, ny, nz) || 1;
        row.push({
          p: [cx + cp * ct * rx, cy + sp * ry, cz + cp * st * rz],
          n: [nx / nl, ny / nl, nz / nl],
        });
      }
      grid.push(row);
    }
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < segs; i++) {
        const a = grid[j][i], b = grid[j + 1][i], d = grid[j + 1][i + 1], e = grid[j][i + 1];
        if (j > 0) this.quadN(a.p, b.p, d.p, e.p, a.n, b.n, d.n, e.n, c, emis, metal);
        else { // bottom cap-ish: triangle
          this._vN(a.p, a.n, c, emis, metal); this._vN(b.p, b.n, c, emis, metal); this._vN(d.p, d.n, c, emis, metal);
        }
        if (j === rings - 1) {
          // top ring is degenerate at pole; one triangle enough (already covered partially) - add second if not pole
        }
      }
    }
  }
  _vN(p, n, c, emis, metal) { this.vert(p[0], p[1], p[2], n[0], n[1], n[2], c, emis, metal); }
  torus(cx, cy, cz, R, r, axis, c, emis = 0, metal = 0, segsR = 16, segsr = 6, arc = TAU) {
    const closed = Math.abs(arc - TAU) < 1e-4;
    const rows = [];
    const countU = segsR;
    for (let i = 0; i <= countU; i++) {
      const u = (i / segsR) * arc;
      const cu = Math.cos(u), su = Math.sin(u);
      const row = [];
      for (let j = 0; j <= segsr; j++) {
        const v = (j / segsr) * TAU, cv = Math.cos(v), sv = Math.sin(v);
        const rr = R + r * cv;
        let px, py, pz, nx, ny, nz;
        if (axis === 'x') { px = r * sv; py = rr * cu; pz = rr * su; nx = sv; ny = cv * cu; nz = cv * su; }
        else if (axis === 'y') { px = rr * cu; py = r * sv; pz = rr * su; nx = cv * cu; ny = sv; nz = cv * su; }
        else { px = rr * cu; py = rr * su; pz = r * sv; nx = cv * cu; ny = cv * su; nz = sv; }
        row.push({ p: [cx + px, cy + py, cz + pz], n: [nx, ny, nz] });
      }
      rows.push(row);
    }
    for (let i = 0; i < countU; i++) {
      for (let j = 0; j < segsr; j++) {
        const a = rows[i][j], b = rows[i + 1][j], d = rows[i + 1][j + 1], e = rows[i][j + 1];
        if (axis === 'y') this.quadN(a.p, e.p, d.p, b.p, a.n, e.n, d.n, b.n, c, emis, metal);
        else this.quadN(a.p, b.p, d.p, e.p, a.n, b.n, d.n, e.n, c, emis, metal);
      }
    }
  }
  build(gl) {
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.data), gl.STATIC_DRAW);
    const stride = 11 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 36);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 40);
    gl.bindVertexArray(null);
    return { vao, vbo, count: this.count };
  }
}

function disposeMesh(gl, mesh, seen) {
  if (!mesh || !mesh.vao) return;
  if (seen) { if (seen.has(mesh)) return; seen.add(mesh); }
  gl.deleteVertexArray(mesh.vao);
  if (mesh.vbo) gl.deleteBuffer(mesh.vbo);
}

// Clean box implementation (the fast, correct one) overriding prototype.box.
MeshBuilder.prototype.box = function (cx, cy, cz, sx, sy, sz, c, emis = 0, metal = 0, rx = 0, ry = 0, rz = 0) {
  const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
  const faces = [
    [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [1, 0, 0]],
    [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-1, 0, 0]],
    [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz], [0, 1, 0]],
    [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz], [0, -1, 0]],
    [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], [0, 0, 1]],
    [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], [0, 0, -1]],
  ];
  const rotated = !(rx === 0 && ry === 0 && rz === 0);
  for (const f of faces) {
    let nx = f[4][0], ny = f[4][1], nz = f[4][2];
    const pts = [];
    for (let i = 0; i < 4; i++) {
      let x = f[i][0], y = f[i][1], z = f[i][2];
      if (rotated) { rotVec3(x, y, z, rx, ry, rz, _rv); x = _rv[0]; y = _rv[1]; z = _rv[2]; }
      pts.push([cx + x, cy + y, cz + z]);
    }
    if (rotated) { rotVec3(nx, ny, nz, rx, ry, rz, _rv); nx = _rv[0]; ny = _rv[1]; nz = _rv[2]; }
    const order = [0, 1, 2, 0, 2, 3];
    for (let k = 0; k < 6; k++) {
      const p = pts[order[k]];
      this.vert(p[0], p[1], p[2], nx, ny, nz, c, emis, metal);
    }
  }
};

