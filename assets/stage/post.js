// ============================================================================
// assets/stage/post.js — HDR 后处理链（不依赖 three 的 examples，全部手写）
// 流程：场景 → HalfFloat RT（带深度）
//       1) 亮部提取（1/2 分辨率）
//       2) 两级高斯模糊（1/4 分辨率，9 tap 可分离）
//       3) 体积光：朝树顶星位置做 20 步径向模糊
//       4) 合成：场景 + bloom + 体积光 + 景深（深度驱动 CoC）+ ACES + 冷/暖调色 + 暗角 + 颗粒
// 说明：加法混合的粒子会远超 1.0，必须走 HDR 再 tonemap，否则叠加处死白。
// ============================================================================

import { THREE } from "../vendor/three-stage.r171.min.js";

const QUAD_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// 共用：全屏三角形
function makeQuad() {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  return g;
}

const BRIGHT_FRAG = `
  uniform sampler2D tSrc;
  uniform float uThreshold;
  uniform float uKnee;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tSrc, vUv).rgb;
    float l = max(c.r, max(c.g, c.b));
    float soft = clamp((l - uThreshold + uKnee) / (2.0 * uKnee), 0.0, 1.0);
    soft = soft * soft * uKnee;
    float w = max(l - uThreshold, soft) / max(l, 1e-4);
    gl_FragColor = vec4(c * w, 1.0);
  }
`;

const BLUR_FRAG = `
  uniform sampler2D tSrc;
  uniform vec2 uDir;
  varying vec2 vUv;
  void main() {
    // 9 tap 高斯（权重和 = 1）
    float w[5];
    w[0] = 0.2270270270; w[1] = 0.1945945946; w[2] = 0.1216216216;
    w[3] = 0.0540540541; w[4] = 0.0162162162;
    vec3 sum = texture2D(tSrc, vUv).rgb * w[0];
    for (int i = 1; i < 5; i++) {
      vec2 o = uDir * float(i);
      sum += texture2D(tSrc, vUv + o).rgb * w[i];
      sum += texture2D(tSrc, vUv - o).rgb * w[i];
    }
    gl_FragColor = vec4(sum, 1.0);
  }
`;

const VOL_FRAG = `
  uniform sampler2D tSrc;
  uniform vec2 uCenter;
  uniform float uDecay;
  varying vec2 vUv;
  void main() {
    const int STEPS = 20;
    vec2 delta = (vUv - uCenter) * (1.0 / float(STEPS));
    vec2 uv = vUv;
    vec3 sum = vec3(0.0);
    float w = 1.0;
    float total = 0.0;
    for (int i = 0; i < STEPS; i++) {
      sum += texture2D(tSrc, uv).rgb * w;
      total += w;
      w *= uDecay;
      uv -= delta;
    }
    gl_FragColor = vec4(sum / max(total, 1e-4), 1.0);
  }
`;

const FINAL_FRAG = `
  uniform sampler2D tScene;
  uniform sampler2D tBloomA;
  uniform sampler2D tBloomB;
  uniform sampler2D tVol;
  uniform sampler2D tDepth;
  uniform vec2 uTexel;
  uniform float uBloom;
  uniform float uVolAmt;
  uniform float uDof;
  uniform float uExposure;
  uniform float uGrade;
  uniform float uVignette;
  uniform float uGrain;
  uniform float uTime;
  uniform float uNear;
  uniform float uFar;
  varying vec2 vUv;

  vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  float linearDepth(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    float z = d * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
  }

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  void main() {
    vec3 base = texture2D(tScene, vUv).rgb;

    // 景深：按 CoC 半径做 8 抽样的圆盘模糊
    float dist = linearDepth(vUv);
    float focus = 14.2;
    float coc = clamp((abs(dist - focus) / focus) * uDof, 0.0, 1.0);
    if (coc > 0.012) {
      vec2 r = uTexel * (1.0 + coc * 7.0);
      vec3 acc = base;
      acc += texture2D(tScene, vUv + vec2( 1.0,  0.0) * r).rgb;
      acc += texture2D(tScene, vUv + vec2(-1.0,  0.0) * r).rgb;
      acc += texture2D(tScene, vUv + vec2( 0.0,  1.0) * r).rgb;
      acc += texture2D(tScene, vUv + vec2( 0.0, -1.0) * r).rgb;
      acc += texture2D(tScene, vUv + vec2( 0.7,  0.7) * r).rgb;
      acc += texture2D(tScene, vUv + vec2(-0.7,  0.7) * r).rgb;
      acc += texture2D(tScene, vUv + vec2( 0.7, -0.7) * r).rgb;
      acc += texture2D(tScene, vUv + vec2(-0.7, -0.7) * r).rgb;
      base = acc / 9.0;
    }

    vec3 bloom = texture2D(tBloomA, vUv).rgb * 0.55 + texture2D(tBloomB, vUv).rgb * 0.45;
    vec3 vol = texture2D(tVol, vUv).rgb;

    vec3 c = base + bloom * uBloom + vol * uVolAmt;
    c *= uExposure;
    c = aces(c);

    // 冷（雪夜）/ 暖（香槟）双调
    vec3 cold = vec3(0.86, 0.95, 0.93);
    vec3 warm = vec3(1.05, 0.93, 0.76);
    c *= mix(cold, warm, uGrade);

    // 暗角
    vec2 q = vUv - 0.5;
    c *= 1.0 - uVignette * smoothstep(0.35, 0.95, dot(q, q) * 1.6);

    // 胶片颗粒（时间量化，避免逐帧闪烁开销）
    float g = hash(vUv * vec2(1920.0, 1080.0) + floor(uTime * 24.0)) - 0.5;
    c += g * uGrain;

    // 线性 → sRGB
    c = pow(max(c, 0.0), vec3(1.0 / 2.2));
    gl_FragColor = vec4(c, 1.0);
  }
`;

export function createPost(renderer, scene, camera, profile) {
  const quad = makeQuad();
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mesh = new THREE.Mesh(quad, null);
  mesh.frustumCulled = false;
  const fsScene = new THREE.Scene();
  fsScene.add(mesh);

  const opts = { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false };
  const sceneRT = new THREE.WebGLRenderTarget(1, 1, opts);
  sceneRT.depthTexture = new THREE.DepthTexture(1, 1);
  sceneRT.depthTexture.type = THREE.UnsignedIntType;
  sceneRT.depthTexture.format = THREE.DepthFormat;

  const half = { type: THREE.HalfFloatType, depthBuffer: false };
  const brightRT = new THREE.WebGLRenderTarget(1, 1, half);
  const blurA = new THREE.WebGLRenderTarget(1, 1, half);
  const blurB = new THREE.WebGLRenderTarget(1, 1, half);
  const blurC = new THREE.WebGLRenderTarget(1, 1, half);
  const blurD = new THREE.WebGLRenderTarget(1, 1, half);
  const volRT = new THREE.WebGLRenderTarget(1, 1, half);

  const brightMat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT,
    fragmentShader: BRIGHT_FRAG,
    uniforms: { tSrc: { value: sceneRT.texture }, uThreshold: { value: 1.25 }, uKnee: { value: 0.35 } },
    depthTest: false,
    depthWrite: false
  });

  function blurMat(src, dx, dy) {
    return new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: { tSrc: { value: src.texture }, uDir: { value: new THREE.Vector2(dx, dy) } },
      depthTest: false,
      depthWrite: false
    });
  }

  // 四次模糊共用固定材质，避免逐帧新建
  const matH1 = blurMat(brightRT, 0, 0);
  const matV1 = blurMat(blurA, 0, 0);
  const matH2 = blurMat(blurB, 0, 0);
  const matV2 = blurMat(blurC, 0, 0);

  const volMat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT,
    fragmentShader: VOL_FRAG,
    uniforms: {
      tSrc: { value: brightRT.texture },
      uCenter: { value: new THREE.Vector2(0.72, 0.12) },
      uDecay: { value: 0.90 }
    },
    depthTest: false,
    depthWrite: false
  });

  const finalMat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT,
    fragmentShader: FINAL_FRAG,
    uniforms: {
      tScene: { value: sceneRT.texture },
      tBloomA: { value: blurB.texture },
      tBloomB: { value: blurD.texture },
      tVol: { value: volRT.texture },
      tDepth: { value: sceneRT.depthTexture },
      uTexel: { value: new THREE.Vector2(1 / 1440, 1 / 900) },
      uBloom: { value: 0.40 },
      uVolAmt: { value: 0.09 },
      uDof: { value: 0.16 },
      uExposure: { value: 0.92 },
      uGrade: { value: 0 },
      uVignette: { value: 0.18 },
      uGrain: { value: 0.006 },
      uTime: { value: 0 },
      uNear: { value: camera.near },
      uFar: { value: camera.far }
    },
    depthTest: false,
    depthWrite: false
  });

  function pass(material, target) {
    mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(fsScene, ortho);
  }

  let W = 1;
  let H = 1;

  function setSize(w, h) {
    W = Math.max(1, Math.floor(w));
    H = Math.max(1, Math.floor(h));
    sceneRT.setSize(W, H);
    brightRT.setSize(W >> 1, H >> 1);
    blurA.setSize(W >> 2, H >> 2);
    blurB.setSize(W >> 2, H >> 2);
    blurC.setSize(W >> 2, H >> 2);
    blurD.setSize(W >> 2, H >> 2);
    volRT.setSize(W >> 3, H >> 3);
    finalMat.uniforms.uTexel.value.set(1 / W, 1 / H);
    finalMat.uniforms.uNear.value = camera.near;
    finalMat.uniforms.uFar.value = camera.far;
    const q = Math.max(1, W >> 2);
    const qy = Math.max(1, H >> 2);
    matH1.uniforms.uDir.value.set(1.2 / q, 0);
    matV1.uniforms.uDir.value.set(0, 1.2 / qy);
    matH2.uniforms.uDir.value.set(2.6 / q, 0);
    matV2.uniforms.uDir.value.set(0, 2.6 / qy);
  }

  function render(starUv, grade) {
    renderer.setRenderTarget(sceneRT);
    renderer.clear();
    renderer.render(scene, camera);

    pass(brightMat, brightRT);
    pass(matH1, blurA);
    pass(matV1, blurB);
    pass(matH2, blurC);
    pass(matV2, blurD);

    volMat.uniforms.uCenter.value.copy(starUv);
    pass(volMat, volRT);

    finalMat.uniforms.uTime.value = performance.now() * 0.001;
    finalMat.uniforms.uGrade.value = grade;
    mesh.material = finalMat;
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(fsScene, ortho);
  }

  function dispose() {
    [sceneRT, brightRT, blurA, blurB, blurC, blurD, volRT].forEach(t => t.dispose());
    quad.dispose();
    brightMat.dispose();
    matH1.dispose();
    matV1.dispose();
    matH2.dispose();
    matV2.dispose();
    volMat.dispose();
    finalMat.dispose();
  }

  return { setSize, render, dispose };
}
