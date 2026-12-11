// Tracks pressed into the snow: boot prints behind every camper, and the long
// clawed prints of the thing, so you can see where it has been walking.
import * as THREE from 'three';
import * as TX from './textures.js';
import { mat } from './render.js';

const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qy = new THREE.Quaternion();

export class Footprints {
  constructor(scene) {
    this.sets = {
      boot: this.make(TX.bootPrint(), 900, 0.17, 0.36, 0.72, 0.11),
      claw: this.make(TX.clawPrint(), 400, 0.3, 0.6, 1.2, 0.14),
    };
    for (const s of Object.values(this.sets)) scene.add(s.mesh);
    this.trk = new Map();
    this.heightAt = () => 0;
  }

  make(tex, cap, w, l, stride, gap) {
    const g = new THREE.PlaneGeometry(w, l);
    g.rotateX(-Math.PI / 2);
    const m = mat(0xffffff, {
      map: tex, transparent: true, depthWrite: false, roughness: 1,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const mesh = new THREE.InstancedMesh(g, m, cap);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return { mesh, cap, next: 0, count: 0, stride, gap };
  }

  setGround(heightAt) { this.heightAt = heightAt; }

  clear() {
    for (const s of Object.values(this.sets)) { s.next = 0; s.count = 0; s.mesh.count = 0; }
    this.trk.clear();
  }

  // Call every frame with where something is; prints are left along its path.
  track(id, x, z, kind) {
    const S = this.sets[kind];
    const t = this.trk.get(id);
    if (!t) { this.trk.set(id, { x, z, side: 1 }); return; }
    const dx = x - t.x, dz = z - t.z, d = Math.hypot(dx, dz);
    if (d > 4) { t.x = x; t.z = z; return; } // vanished and reappeared
    if (d < S.stride) return;
    const yaw = Math.atan2(-dx, -dz);
    t.side = -t.side;
    this.add(S, x + Math.cos(yaw) * S.gap * t.side, z - Math.sin(yaw) * S.gap * t.side, yaw);
    t.x = x; t.z = z;
  }

  forget(id) { this.trk.delete(id); }

  add(S, x, z, yaw) {
    const h = this.heightAt(x, z), e = 0.25;
    _n.set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize();
    _qy.setFromAxisAngle(UP, yaw + (Math.random() - 0.5) * 0.16);
    _q.setFromUnitVectors(UP, _n).multiply(_qy);
    _p.set(x, h + 0.035, z);
    _s.setScalar(0.92 + Math.random() * 0.16);
    _m.compose(_p, _q, _s);
    S.mesh.setMatrixAt(S.next, _m);
    S.next = (S.next + 1) % S.cap;
    S.count = Math.min(S.count + 1, S.cap);
    S.mesh.count = S.count;
    S.mesh.instanceMatrix.needsUpdate = true;
  }
}
