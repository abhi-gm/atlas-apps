// Where every spark of the core sits. Plain numbers, made once.
// Each spark has two places: `position` for JARVIS (a woven golden ball) and `shard` for Ultron
// (the same sparks thrown onto broken, flat facets). The shader slides between them.
import { BufferAttribute, BufferGeometry, Vector3 } from "three";

/** The same "random" numbers every time, so the core always looks like itself. */
export function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const onBall = (lat: number, lon: number, r: number) =>
  new Vector3(Math.cos(lat) * Math.cos(lon) * r, Math.sin(lat) * r, Math.cos(lat) * Math.sin(lon) * r);

const facets = (() => {
  const roll = dice(7);
  return Array.from({ length: 34 }, () => ({
    normal: onBall(Math.asin(roll() * 2 - 1), roll() * Math.PI * 2, 1),
    reach: 0.55 + roll() * 0.75,
  }));
})();

/** Flattens a spark onto the nearest facet, and pushes the facet outwards. */
function shatter(p: Vector3): Vector3 {
  let best = facets[0]!;
  let most = -9;
  for (const facet of facets) {
    const near = p.dot(facet.normal);
    if (near > most) {
      most = near;
      best = facet;
    }
  }
  const flat = p.clone().addScaledVector(best.normal, p.length() * 0.62 - most);
  return flat.multiplyScalar(0.92 * best.reach + 0.25).addScaledVector(best.normal, 0.1);
}

class Builder {
  positions: number[] = [];
  shards: number[] = [];
  /** x: 0 to 1 along its own line, y: its own random number, z: brightness, w: size. */
  traits: number[] = [];

  add(p: Vector3, along: number, own: number, light: number, size = 1) {
    const s = shatter(p);
    this.positions.push(p.x, p.y, p.z);
    this.shards.push(s.x, s.y, s.z);
    this.traits.push(along, own, light, size);
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute("shard", new BufferAttribute(new Float32Array(this.shards), 3));
    geometry.setAttribute("traits", new BufferAttribute(new Float32Array(this.traits), 4));
    return geometry;
  }
}

/** Fine code-like traces that run along the surface in right angles, on three nested shells. */
export function traces(count: number): BufferGeometry {
  const roll = dice(1);
  const out = new Builder();
  for (let i = 0; i < count; i++) {
    const shell = roll();
    const r = shell < 0.5 ? 0.97 + roll() * 0.05 : shell < 0.8 ? 0.72 + roll() * 0.04 : 0.46;
    // Denser in bands: that's what makes it read as woven rings and not as noise.
    const band = Math.round((roll() * 2 - 1) * 4) / 4;
    let lat = band * 1.15 + (roll() - 0.5) * 0.24;
    let lon = roll() * Math.PI * 2;
    const own = roll();
    const light = 0.18 + roll() ** 3 * 0.95;
    const steps = 3 + Math.floor(roll() * 9);
    for (let n = 0; n < steps; n++) {
      const from = onBall(lat, lon, r);
      if (roll() < 0.72) lon += (0.02 + roll() * 0.1) / Math.max(0.35, Math.cos(lat));
      else lat += (roll() - 0.5) * 0.1;
      out.add(from, n / steps, own, light);
      out.add(onBall(lat, lon, r), (n + 1) / steps, own, light);
    }
  }
  return out.build();
}

/** Bundles of threads from the heart to the shell, with a little crackle in them. */
export function threads(bundles: number, strands: number): BufferGeometry {
  const roll = dice(2);
  const out = new Builder();
  for (let b = 0; b < bundles; b++) {
    const lat = Math.asin(roll() * 1.8 - 0.9);
    const lon = roll() * Math.PI * 2;
    const spread = 0.05 + roll() * 0.2;
    for (let s = 0; s < strands; s++) {
      const end = onBall(lat + (roll() - 0.5) * spread, lon + (roll() - 0.5) * spread, 0.95 + roll() * 0.1);
      const start = end.clone().multiplyScalar(0.17);
      const own = roll();
      const light = 0.15 + roll() * 0.5;
      let from = start;
      const steps = 14;
      for (let n = 1; n <= steps; n++) {
        const crackle = 0.018 * Math.sin((n / steps) * Math.PI);
        const to = start.clone().lerp(end, n / steps);
        to.x += (roll() - 0.5) * crackle;
        to.y += (roll() - 0.5) * crackle;
        to.z += (roll() - 0.5) * crackle;
        out.add(from, (n - 1) / steps, own, light);
        out.add(to, n / steps, own, light);
        from = to;
      }
    }
  }
  return out.build();
}

/** Sparks: most are dust on the shells, a few are large and out of focus. */
export function sparks(count: number): BufferGeometry {
  const roll = dice(3);
  const out = new Builder();
  for (let i = 0; i < count; i++) {
    const clump = Math.floor(roll() * 26);
    const own = dice(clump + 50);
    const loose = roll() < 0.45;
    const lat = loose ? Math.asin(roll() * 2 - 1) : (own() * 2 - 1) * 1.1 + (roll() - 0.5) * 0.3;
    const lon = loose ? roll() * 7 : own() * 7 + (roll() + roll() - 1) * 0.9;
    const r = [0.46, 0.73, 0.98, 1.02][Math.floor(roll() * 4)]! + (roll() - 0.5) * 0.07;
    const big = roll() < 0.035;
    out.add(onBall(lat, lon, r), 0, roll(), big ? 0.35 : 0.25 + roll() ** 4, big ? 5 + roll() * 6 : 1 + roll() * 1.6);
  }
  return out.build();
}
