/**
 * @file 2D fluid simulation (stable fluids) that runs in the browser and in Node.
 *
 * Implements the classic Stam stable-fluids scheme on a coarse grid:
 *  1. add forces  2. diffuse (viscosity)  3. advect (semi-Lagrangian)
 *   4. project (make velocity divergence free via Jacobi pressure)
 *   5. advect dye (density) with the projected velocity
 *
 * It is deterministic: same grid, same seed, same time => identical field. The
 * simulator is a pure module with no DOM access, so the test suite proves the
 * physics (decay, no-slip borders, divergence-free projection) in Node, and
 * the layer only has to blit the dye field into a canvas.
 *
 * @module functionforge/engine/fluid
 */

/**
 * Deterministic pseudo random generator (mulberry32).
 * @param {number} seed Seed value.
 * @returns {() => number} Generator in 0..1.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A 2D fluid field (velocity + dye).
 */
export class Fluid {
  /**
   * @param {object} p Parameters.
   * @param {number} [p.width] Grid width in cells.
   * @param {number} [p.height] Grid height in cells.
   * @param {number} [p.viscosity] Kinematic viscosity (0 = inviscid).
   * @param {number} [p.diffusion] Dye diffusion (0 = pure advection).
   * @param {number} [p.dissipation] Dye decay per second (0 = none).
   * @param {number} [p.iterations] Jacobi iterations for the pressure solve.
   * @param {number} [p.seed] Seed for the noise the layer injects.
   */
  constructor(p = {}) {
    this.w = Math.max(8, Math.round(p.width || 64));
    this.h = Math.max(8, Math.round(p.height || 64));
    this.n = this.w * this.h;
    this.viscosity = p.viscosity === undefined ? 0.00002 : p.viscosity;
    this.diffusion = p.diffusion === undefined ? 0.00002 : p.diffusion;
    this.dissipation = p.dissipation === undefined ? 0.15 : p.dissipation;
    this.iterations = p.iterations === undefined ? 14 : p.iterations;
    this.seed = p.seed === undefined ? 1 : p.seed;

    /** Velocity x. @type {Float32Array} */
    this.u = new Float32Array(this.n);
    /** Velocity y. @type {Float32Array} */
    this.v = new Float32Array(this.n);
    /** Dye / density. @type {Float32Array} */
    this.d = new Float32Array(this.n);
    this.u0 = new Float32Array(this.n);
    this.v0 = new Float32Array(this.n);
    this.d0 = new Float32Array(this.n);
    this.rand = mulberry32(this.seed);
    this.time = 0;
  }

  /**
   * Convert a grid index to a flat array offset.
   * @param {number} x Cell x.
   * @param {number} y Cell y.
   * @returns {number} Index.
   */
  ix(x, y) {
    const xx = x < 0 ? 0 : x >= this.w ? this.w - 1 : x;
    const yy = y < 0 ? 0 : y >= this.h ? this.h - 1 : y;
    return xx + yy * this.w;
  }

  /**
   * Seed a few dye blobs and velocity jets so there is something to advect.
   * @param {number} [count] How many jets.
   * @returns {void}
   */
  seedField(count = 5) {
    const r = mulberry32(this.seed);
    for (let i = 0; i < count; i += 1) {
      const cx = this.w * (0.15 + r() * 0.7);
      const cy = this.h * (0.15 + r() * 0.7);
      const rad = 2 + r() * 4;
      const power = (r() - 0.5) * 18;
      for (let y = Math.max(1, Math.round(cy - rad * 2)); y < Math.min(this.h - 1, cy + rad * 2); y += 1) {
        for (let x = Math.max(1, Math.round(cx - rad * 2)); x < Math.min(this.w - 1, cx + rad * 2); x += 1) {
          const dx = x - cx;
          const dy = y - cy;
          const fall = Math.exp(-(dx * dx + dy * dy) / (rad * rad));
          if (fall < 0.02) continue;
          const k = this.ix(x, y);
          this.d[k] = Math.min(1.5, this.d[k] + 0.9 * fall);
          this.u[k] += Math.cos(fall * 6.2 + i) * power * fall;
          this.v[k] += Math.sin(fall * 6.2 + i) * power * fall;
        }
      }
    }
  }

  /**
   * Apply a velocity impulse (a "puff") at a grid position.
   * @param {number} gx Grid x.
   * @param {number} gy Grid y.
   * @param {number} fx Force x.
   * @param {number} fy Force y.
   * @param {number} [radius] Radius in cells.
   * @returns {void}
   */
  addForce(gx, gy, fx, fy, radius = 3) {
    for (let y = Math.round(gy - radius * 2); y <= gy + radius * 2; y += 1) {
      for (let x = Math.round(gx - radius * 2); x <= gx + radius * 2; x += 1) {
        if (x < 1 || x >= this.w - 1 || y < 1 || y >= this.h - 1) continue;
        const dx = x - gx;
        const dy = y - gy;
        const fall = Math.exp(-(dx * dx + dy * dy) / (radius * radius));
        const k = this.ix(x, y);
        this.u[k] += fx * fall;
        this.v[k] += fy * fall;
      }
    }
  }

  /**
   * Add dye at a cell.
   * @param {number} gx Grid x.
   * @param {number} gy Grid y.
   * @param {number} amount Amount.
   * @param {number} [radius] Radius.
   * @returns {void}
   */
  addDye(gx, gy, amount, radius = 2.5) {
    for (let y = Math.round(gy - radius * 2); y <= gy + radius * 2; y += 1) {
      for (let x = Math.round(gx - radius * 2); x <= gx + radius * 2; x += 1) {
        if (x < 1 || x >= this.w - 1 || y < 1 || y >= this.h - 1) continue;
        const dx = x - gx;
        const dy = y - gy;
        const fall = Math.exp(-(dx * dx + dy * dy) / (radius * radius));
        this.d[this.ix(x, y)] += amount * fall;
      }
    }
  }

  /**
   * One simulation step.
   * @param {number} dt Seconds.
   * @returns {void}
   */
  step(dt) {
    const { w, h } = this;
    const n = this.n;
    // 1. velocity: diffuse (implicit, Gauss-Seidel) then advect.
    this.u0.set(this.u);
    this.v0.set(this.v);
    this.diffuse(1, this.u, this.u0, this.viscosity, dt);
    this.diffuse(2, this.v, this.v0, this.viscosity, dt);
    this.project(this.u, this.v);
    this.advect(1, this.u, this.u0, this.u0, this.v0, dt);
    this.advect(2, this.v, this.v0, this.u0, this.v0, dt);
    this.project(this.u, this.v);

    // 2. dye: diffuse then advect along the new velocity.
    this.d0.set(this.d);
    this.diffuse(0, this.d, this.d0, this.diffusion, dt);
    this.advect(0, this.d, this.d0, this.u, this.v, dt);

    // 3. dissipation.
    const decay = Math.max(0, 1 - this.dissipation * dt);
    for (let i = 0; i < n; i += 1) {
      this.d[i] *= decay;
      if (this.d[i] < 0) this.d[i] = 0;
    }
    // 4. no-slip walls.
    this.setBounds(1, this.u);
    this.setBounds(2, this.v);
    this.setBounds(0, this.d);
    this.time += dt;
  }

  /**
   * Implicit diffusion via Gauss-Seidel relaxation.
   * @param {number} b Boundary flag (0 dye, 1 u, 2 v).
   * @param {Float32Array} x Target.
   * @param {Float32Array} x0 Source.
   * @param {number} diff Diffusion coefficient.
   * @param {number} dt Time step.
   * @returns {void}
   */
  diffuse(b, x, x0, diff, dt) {
    const a = dt * diff * this.w * this.h;
    if (a <= 0) {
      x.set(x0);
      return;
    }
    const { w, h } = this;
    for (let k = 0; k < 8; k += 1) {
      for (let y = 1; y < h - 1; y += 1) {
        for (let xi = 1; xi < w - 1; xi += 1) {
          const i = xi + y * w;
          x[i] = (x0[i] + a * (x[i - 1] + x[i + 1] + x[i - w] + x[i + w])) / (1 + 4 * a);
        }
      }
      this.setBounds(b, x);
    }
  }

  /**
   * Semi-Lagrangian advection.
   * @param {number} b Boundary flag.
   * @param {Float32Array} d Target.
   * @param {Float32Array} d0 Source.
   * @param {Float32Array} u Velocity x.
   * @param {Float32Array} v Velocity y.
   * @param {number} dt Time step.
   * @returns {void}
   */
  advect(b, d, d0, u, v, dt) {
    const { w, h } = this;
    const dt0 = dt * Math.min(w, h);
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const i = x + y * w;
        let px = x - dt0 * u[i];
        let py = y - dt0 * v[i];
        if (px < 0.5) px = 0.5;
        if (px > w - 1.5) px = w - 1.5;
        if (py < 0.5) py = 0.5;
        if (py > h - 1.5) py = h - 1.5;
        const i0 = Math.floor(px);
        const j0 = Math.floor(py);
        const s1 = px - i0;
        const s0 = 1 - s1;
        const t1 = py - j0;
        const t0 = 1 - t1;
        const k = i0 + j0 * w;
        d[i] = s0 * t0 * d0[k] + s1 * t0 * d0[k + 1] + s0 * t1 * d0[k + w] + s1 * t1 * d0[k + w + 1];
      }
    }
    this.setBounds(b, d);
  }

  /**
   * Pressure projection: make the velocity field divergence free.
   * @param {Float32Array} u Velocity x.
   * @param {Float32Array} v Velocity y.
   * @returns {void}
   */
  project(u, v) {
    const { w, h, n } = this;
    const p = this._p || (this._p = new Float32Array(n));
    const div = this._div || (this._div = new Float32Array(n));
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const i = x + y * w;
        div[i] = -0.5 * (u[i + 1] - u[i - 1] + v[i + w] - v[i - w]);
        p[i] = 0;
      }
    }
    for (let k = 0; k < this.iterations; k += 1) {
      for (let y = 1; y < h - 1; y += 1) {
        for (let x = 1; x < w - 1; x += 1) {
          const i = x + y * w;
          p[i] = (div[i] + p[i - 1] + p[i + 1] + p[i - w] + p[i + w]) / 4;
        }
      }
      this.setBounds(0, p);
    }
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const i = x + y * w;
        u[i] -= 0.5 * (p[i + 1] - p[i - 1]);
        v[i] -= 0.5 * (p[i + w] - p[i - w]);
      }
    }
    this.setBounds(1, u);
    this.setBounds(2, v);
  }

  /**
   * Enforce reflective (no-slip) boundary conditions.
   * @param {number} b Boundary flag.
   * @param {Float32Array} x Field.
   * @returns {void}
   */
  setBounds(b, x) {
    const { w, h } = this;
    for (let y = 1; y < h - 1; y += 1) {
      x[y * w] = b === 2 ? -x[y * w + 1] : x[y * w + 1];
      x[y * w + w - 1] = b === 2 ? -x[y * w + w - 2] : x[y * w + w - 2];
    }
    for (let xi = 1; xi < w - 1; xi += 1) {
      x[xi] = b === 1 ? -x[xi + w] : x[xi + w];
      x[xi + (h - 1) * w] = b === 1 ? -x[xi + (h - 2) * w] : x[xi + (h - 2) * w];
    }
    // Corners: average the two edges.
    x[0] = 0.5 * (x[1] + x[w]);
    x[w - 1] = 0.5 * (x[w - 2] + x[2 * w - 1]);
    x[(h - 1) * w] = 0.5 * (x[(h - 1) * w + 1] + x[(h - 2) * w]);
    x[h * w - 1] = 0.5 * (x[h * w - 2] + x[(h - 2) * w + w - 1]);
  }

  /**
   * Total dye mass (for tests and for metrics).
   * @returns {number} Sum of the density field.
   */
  totalDye() {
    let sum = 0;
    for (let i = 0; i < this.n; i += 1) sum += this.d[i];
    return sum;
  }

  /**
   * Largest velocity magnitude in the interior (for tests).
   * @returns {number} Speed.
   */
  maxSpeed() {
    let m = 0;
    for (let y = 1; y < this.h - 1; y += 1) {
      for (let x = 1; x < this.w - 1; x += 1) {
        const i = x + y * this.w;
        const s = Math.hypot(this.u[i], this.v[i]);
        if (s > m) m = s;
      }
    }
    return m;
  }

  /**
   * Sample the dye field into 8-bit RGB bytes for a canvas blit.
   * @param {Uint8ClampedArray} out RGBA output buffer of size w*h*4.
   * @param {{r: number, g: number, b: number}} color Base colour.
   * @returns {void}
   */
  toRGBA(out, color = { r: 206, g: 220, b: 235 }) {
    for (let i = 0; i < this.n; i += 1) {
      // Tone curve: dye spreads thin as it advects, so a linear alpha renders
      // as an almost invisible smudge. A gamma lift keeps the body of the dye
      // visible while the leading edge still fades to zero.
      const v = Math.pow(Math.min(1, Math.max(0, this.d[i])), 0.55);
      const o = i * 4;
      out[o] = color.r;
      out[o + 1] = color.g;
      out[o + 2] = color.b;
      out[o + 3] = Math.round(v * 255);
    }
  }
}
