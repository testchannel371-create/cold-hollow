// Rendering pipeline: physically based lighting, soft shadows, multisampled
// anti-aliasing, bloom on light sources and a cinematic colour grade. No
// film grain or static. Materials can opt into wind sway (trees, grass),
// glittering snow and soft foliage lighting. An optional "retro" mode brings
// back the low-resolution, wobbly-vertex, dithered look.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const snap = { uSnap: { value: 0 }, uSnapRes: { value: new THREE.Vector2(160, 90) } };
export const timeU = { value: 0 };

// Shared shader tweaks, switchable per material:
//   sway    - bend with the wind (higher vertices move more)
//   sparkle - snow glitter where light hits it
//   foliage - light both sides of a leaf card the same way
//   tri     - { map, scale, strength }: texture projected from three sides in
//             the model's rest pose, for sculpted meshes without UVs
// All materials also support the retro vertex wobble.
export function retro(material, { sway = 0, sparkle = false, foliage = false, tri = null } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnap = snap.uSnap;
    shader.uniforms.uSnapRes = snap.uSnapRes;
    shader.uniforms.uTime = timeU;
    if (tri) {
      shader.uniforms.uTriMap = { value: tri.map };
      shader.uniforms.uTriScale = { value: tri.scale ?? 10 };
      shader.uniforms.uTriStrength = { value: tri.strength ?? 1 };
    }
    let vs = 'uniform float uSnap;\nuniform vec2 uSnapRes;\nuniform float uTime;\n' + (sparkle ? 'varying vec3 vSparkPos;\n' : '') + shader.vertexShader;
    if (sway) {
      vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 ip = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
      #endif
        float ph = ip.x * 0.13 + ip.z * 0.17;
        float hgt = max(position.y - 0.15, 0.0);
        float gust = 0.55 + 0.45 * sin(uTime * 0.31 + ip.x * 0.021 + ip.z * 0.013);
        float k = ${sway.toFixed(3)} * gust;
        transformed.x += (sin(uTime * 1.2 + ph) * hgt * hgt * 0.006 + sin(uTime * 3.6 + ph * 3.0 + position.z * 2.0 + position.x) * hgt * 0.005) * k;
        transformed.z += (cos(uTime * 1.0 + ph) * hgt * hgt * 0.005 + cos(uTime * 3.1 + ph * 2.0 + position.x * 2.0) * hgt * 0.004) * k;
      }`);
    }
    vs = vs.replace('#include <project_vertex>', `#include <project_vertex>
      ${sparkle ? 'vSparkPos = (modelMatrix * vec4(transformed, 1.0)).xyz;' : ''}
      if (uSnap > 0.5 && gl_Position.w > 0.0) {
        vec3 ndc = gl_Position.xyz / gl_Position.w;
        ndc.xy = floor(ndc.xy * uSnapRes + 0.5) / uSnapRes;
        gl_Position.xyz = ndc * gl_Position.w;
      }`);
    if (tri) {
      vs = 'varying vec3 vTriPos;\nvarying vec3 vTriN;\n' + vs.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vTriPos = position;\n  vTriN = normal;');
    }
    shader.vertexShader = vs;
    let fs = shader.fragmentShader;
    if (sparkle) {
      fs = 'varying vec3 vSparkPos;\n' + fs.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        vec3 cell = floor(vSparkPos * 55.0);
        float rnd = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        vec3 toCam = cameraPosition - vSparkPos;
        float tw = fract(sin(dot(cell + floor(normalize(toCam) * 5.0), vec3(39.3, 11.1, 71.7))) * 24634.63);
        float dc = length(toCam);
        float fade = smoothstep(1.0, 2.5, dc) * (1.0 - smoothstep(6.0, 18.0, dc));
        float s = step(0.994, rnd) * step(0.5, tw) * fade;
        vec3 li = reflectedLight.directDiffuse;
        reflectedLight.directSpecular += s * dot(li, vec3(0.33)) * vec3(0.75, 0.88, 1.2) * 16.0;
      }`);
    }
    if (tri) {
      fs = 'uniform sampler2D uTriMap;\nuniform float uTriScale;\nuniform float uTriStrength;\nvarying vec3 vTriPos;\nvarying vec3 vTriN;\n' + fs.replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 bw = pow(abs(normalize(vTriN)), vec3(4.0));
        bw /= (bw.x + bw.y + bw.z);
        vec3 tp = vTriPos * uTriScale;
        vec3 tc = texture2D(uTriMap, tp.yz).rgb * bw.x + texture2D(uTriMap, tp.xz).rgb * bw.y + texture2D(uTriMap, tp.xy).rgb * bw.z;
        diffuseColor.rgb *= mix(vec3(1.0), tc, uTriStrength);
      }`);
    }
    if (foliage) fs = fs.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize( vNormal );');
    shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => `snap${sway}${sparkle ? 's' : ''}${foliage ? 'f' : ''}${tri ? 't' : ''}`;
  return material;
}

export function mat(color, opts = {}, patch = {}) {
  return retro(new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...opts }), patch);
}
// Physically based with extras: clearcoat (wet), sheen (cloth).
export function pmat(color, opts = {}, patch = {}) {
  return retro(new THREE.MeshPhysicalMaterial({ color, roughness: 0.8, metalness: 0, ...opts }), patch);
}
export function basic(color, opts = {}) {
  return retro(new THREE.MeshBasicMaterial({ color, ...opts }));
}
// Unlit and brighter than white, so it blooms (fire, lamps, eyes).
export function glowing(r, g, b, opts = {}) {
  const m = basic(0xffffff, opts);
  m.color.setRGB(r, g, b);
  return m;
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uFear: { value: 0 },
    uRed: { value: 0 },
    uBlack: { value: 0 },
    uFlash: { value: 0 },
    uRetro: { value: 0 },
    uPulse: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uRes;
    uniform float uFear, uRed, uBlack, uFlash, uRetro, uPulse;
    varying vec2 vUv;
    float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
    float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // cinematic split tone: cold blue shadows, warm highlights
      col *= mix(vec3(0.84, 0.95, 1.14), vec3(1.07, 1.0, 0.9), smoothstep(0.04, 0.55, lum));
      // gentle S-curve and a touch more colour
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.35);
      col = mix(vec3(lum), col, 1.1);
      // colour drains away when it is close
      col = mix(col, vec3(lum) * vec3(0.92, 0.96, 1.05), uFear * 0.55);
      vec2 d = vUv - 0.5;
      d.x *= uRes.x / uRes.y;
      float vig = smoothstep(1.05, 0.2 - uFear * 0.12 - uPulse * 0.08, length(d));
      col *= mix(0.22, 1.0, vig);
      col = mix(col, vec3(lum * 1.5 + 0.08, lum * 0.08, lum * 0.06), uRed);
      col += uFlash;
      if (uRetro > 0.5) {
        col += (bayer4(gl_FragCoord.xy) - 0.5) / 31.0;
        col = floor(clamp(col, 0.0, 1.0) * 31.0 + 0.5) / 31.0;
      }
      col *= 1.0 - uBlack;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class GameRenderer {
  constructor(canvas, scene, camera) {
    this.canvas = canvas;
    this.scene = scene;
    this.camera = camera;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.55, 0.82);
    this.output = new OutputPass();
    this.grade = new ShaderPass(GradeShader);
    this.u = this.grade.uniforms;
    this.quality = 'high';
    this.retroOn = false;
    this.samples = -1;
    this.buildComposer(4);
  }

  // The composer renders into its own targets, so anti-aliasing has to be
  // multisampled there rather than on the canvas.
  buildComposer(samples) {
    if (samples === this.samples) return;
    this.samples = samples;
    if (this.composer) { this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose(); }
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    this.composer.addPass(this.grade);
  }

  apply(quality, retroOn) {
    this.quality = quality;
    this.retroOn = retroOn;
    this.buildComposer(retroOn ? 0 : { low: 0, medium: 2, high: 4 }[quality] ?? 4);
    this.bloom.enabled = quality !== 'low' && !retroOn;
    snap.uSnap.value = retroOn ? 1 : 0;
    this.u.uRetro.value = retroOn ? 1 : 0;
    this.canvas.classList.toggle('pixelated', retroOn);
    this.resize();
  }

  pixelRatio() {
    if (this.retroOn) return 300 / innerHeight;
    const dpr = window.devicePixelRatio || 1;
    if (this.quality === 'low') return Math.min(dpr, 1) * 0.75;
    if (this.quality === 'medium') return Math.min(dpr, 1);
    return Math.min(dpr, 1.5);
  }

  resize() {
    const pr = this.pixelRatio();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(innerWidth, innerHeight);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(innerWidth, innerHeight);
    const w = innerWidth * pr, h = innerHeight * pr;
    snap.uSnapRes.value.set(w / 3, h / 3);
    this.u.uRes.value.set(w, h);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  render(dt) {
    this.composer.render(dt);
  }
}
