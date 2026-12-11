import * as THREE from 'three';

/**
 * A cheap "god ray" cone: additive, soft-edged, with drifting haze noise.
 * Origin at the tip (the lamp), extends along -Y in local space before orientation.
 */
export function hazeCone(length: number, radius: number, color: THREE.ColorRepresentation, strength = 0.22) {
  const geo = new THREE.ConeGeometry(radius, length, 48, 24, true);
  geo.translate(0, -length / 2, 0); // tip at origin
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uStrength: { value: strength },
      uTime: { value: 0 },
      uLength: { value: length },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying float vAlong; varying vec3 vW;
      uniform float uLength;
      void main(){
        vec4 w = modelMatrix * vec4(position,1.);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - w.xyz);
        vAlong = clamp(-position.y / uLength, 0., 1.);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying float vAlong; varying vec3 vW;
      uniform vec3 uColor; uniform float uStrength; uniform float uTime;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
      float n3(vec3 p){
        vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);
      }
      void main(){
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
        float haze = 0.55 + 0.45 * n3(vW * 1.3 + vec3(0., uTime*0.07, uTime*0.05));
        haze *= 0.75 + 0.25 * n3(vW * 4.1 - vec3(uTime*0.11, 0., 0.));
        float fade = smoothstep(0., 0.12, vAlong) * (1. - smoothstep(0.7, 1., vAlong));
        float a = edge * haze * fade * uStrength;
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;
  mesh.frustumCulled = false;
  return mesh;
}

/** Point the cone from `from` toward `to`. */
export function aimCone(mesh: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  mesh.position.copy(from);
  const dir = to.clone().sub(from).normalize();
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
}

/** Dust motes drifting in a beam. */
export function dustMotes(count: number, box: THREE.Box3, sprite: THREE.Texture) {
  const geo = new THREE.BufferGeometry();
  const p = new Float32Array(count * 3);
  const s = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    p[i * 3] = box.min.x + Math.random() * (box.max.x - box.min.x);
    p[i * 3 + 1] = box.min.y + Math.random() * (box.max.y - box.min.y);
    p[i * 3 + 2] = box.min.z + Math.random() * (box.max.z - box.min.z);
    s[i] = Math.random();
  }
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(s, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: sprite },
      uMin: { value: box.min.clone() },
      uSize: { value: box.getSize(new THREE.Vector3()) },
      uLightPos: { value: new THREE.Vector3() },
      uLightDir: { value: new THREE.Vector3(0, -1, 0) },
      uCos: { value: Math.cos(0.16) },
      uPx: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute float seed; uniform float uTime; uniform vec3 uMin; uniform vec3 uSize;
      uniform vec3 uLightPos; uniform vec3 uLightDir; uniform float uCos; uniform float uPx;
      varying float vA;
      void main(){
        vec3 p = position - uMin;
        p += vec3(sin(uTime*0.13+seed*40.)*0.25, uTime*(0.015+seed*0.02), cos(uTime*0.11+seed*21.)*0.2);
        p = mod(p, uSize) + uMin;
        vec3 d = normalize(p - uLightPos);
        float inBeam = smoothstep(uCos, uCos + 0.02, dot(d, uLightDir));
        vA = inBeam * (0.35 + 0.65 * fract(seed*7.3)) * (0.6+0.4*sin(uTime*1.7+seed*30.));
        vec4 mv = viewMatrix * vec4(p,1.);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(6.0, uPx * (1.5 + seed*2.0) * (4.0 / -mv.z));
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; varying float vA;
      void main(){ vec4 c = texture2D(uMap, gl_PointCoord); float a = c.a * vA * 0.5; gl_FragColor = vec4(vec3(1.,0.86,0.66)*a, a); }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  return pts;
}
