import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Venue } from '../game/venues';
import { HouseCurtain, Drape, velvet } from './Curtain';
import { hazeCone, aimCone, dustMotes } from './Volumetric';
import { stageBoards, radialSprite, brushedNoise } from './textures';
import { rng } from '../util';

export const TABLE_TOP = 0.96;
export const TABLE_POS = new THREE.Vector3(0, TABLE_TOP, -0.36);
export const MAGICIAN_POS = new THREE.Vector3(0, 0, 0.3);

/** Everything that isn't the magician, the props or the crowd. */
export class Theatre {
  group = new THREE.Group();
  curtain: HouseCurtain | null = null;
  followSpot: THREE.SpotLight;
  topSpot: THREE.SpotLight;
  haze: THREE.Mesh;
  topHaze: THREE.Mesh;
  dust: THREE.Points;
  footlights: THREE.InstancedMesh | null = null;
  private legs: Drape[] = [];
  private t = 0;
  spotTarget = new THREE.Object3D();
  bigScreen: THREE.Mesh | null = null;

  constructor(public venue: Venue, gold: THREE.Material) {
    const g = this.group;
    const boards = stageBoards();
    const isTheatre = venue.curtain;

    // ---------- floors ----------
    if (venue.kind === 'street') {
      const tex = boards.map.clone();
      const mat = new THREE.MeshStandardMaterial({ color: 0x3a3e44, roughness: 0.55, metalness: 0.1, roughnessMap: boards.rough });
      const f = new THREE.Mesh(new THREE.CircleGeometry(14, 64), mat);
      f.rotation.x = -Math.PI / 2;
      f.receiveShadow = true;
      g.add(f);
      tex.dispose();
    } else {
      boards.map.repeat.set(3, 2);
      boards.rough.repeat.set(3, 2);
      const stageMat = new THREE.MeshStandardMaterial({ map: boards.map, roughnessMap: boards.rough, roughness: 0.62, metalness: 0.02, color: venue.kind === 'party' ? 0xc8b8a0 : 0xffffff });
      const w = isTheatre ? 9 : 26;
      const d = isTheatre ? 5.6 : 26;
      const stage = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), stageMat);
      stage.position.set(0, -0.05, isTheatre ? 1.2 : 0);
      stage.receiveShadow = true;
      g.add(stage);
      if (isTheatre) {
        // apron lip with gold nosing
        const lip = new THREE.Mesh(new THREE.BoxGeometry(9, 1.0, 0.06), new THREE.MeshStandardMaterial({ color: 0x140a08, roughness: 0.8 }));
        lip.position.set(0, -0.5, -1.62);
        g.add(lip);
        const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 9, 12), gold);
        nose.rotation.z = Math.PI / 2;
        nose.position.set(0, -0.01, -1.63);
        g.add(nose);
        // house floor + rake
        const house = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: 0x120607, roughness: 0.95 }));
        house.rotation.x = -Math.PI / 2 + 0.2;
        house.position.set(0, -0.6, -12);
        g.add(house);
        this.addFootlights(g);
      }
    }

    // ---------- the table ----------
    g.add(this.makeTable(gold));

    // ---------- proscenium, legs, house curtain ----------
    if (isTheatre) {
      const red = velvet(venue.kind === 'cruise' ? 0x0d2a52 : 0x5e0712, venue.kind === 'cruise' ? 0x5c8cff : 0xff3344);
      // backdrop (seen in the audience replays)
      const back = new Drape(12, 7, 22, 0.08, red, 'center');
      back.mesh.position.set(0, 3.5, 3.6);
      g.add(back.mesh);
      // side legs at the proscenium
      for (const side of [-1, 1]) {
        const leg = new Drape(1.6, 6, 5, 0.09, red, side < 0 ? 'left' : 'right');
        leg.setGather(0.35, 0);
        leg.mesh.position.set(side * 4.15, 3.0, -1.55);
        this.legs.push(leg);
        g.add(leg.mesh);
      }
      // valance with fringe
      const val = new Drape(9.4, 1.1, 18, 0.07, red, 'center');
      val.mesh.position.set(0, 5.05, -1.6);
      g.add(val.mesh);
      const fringe = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 9.4, 8), gold);
      fringe.rotation.z = Math.PI / 2;
      fringe.position.set(0, 4.5, -1.66);
      g.add(fringe);
      // gilded proscenium frame
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x1a0d08, roughness: 0.7 });
      for (const side of [-1, 1]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7, 0.5), frameMat);
        col.position.set(side * 5.3, 2.5, -1.75);
        g.add(col);
        const bead = new THREE.Mesh(new THREE.BoxGeometry(0.05, 6.6, 0.05), gold);
        bead.position.set(side * 4.96, 2.5, -1.75);
        g.add(bead);
      }
      const head = new THREE.Mesh(new THREE.BoxGeometry(11.3, 0.9, 0.5), frameMat);
      head.position.set(0, 5.9, -1.75);
      g.add(head);
      // house curtain
      this.curtain = new HouseCurtain(8.4, 5.4, red);
      this.curtain.group.position.set(0, 0, -1.5);
      g.add(this.curtain.group);

      // the house: dark walls, a balcony lip, exit signs
      const wallMat = new THREE.MeshStandardMaterial({ color: 0x1b0c0c, roughness: 0.9 });
      for (const side of [-1, 1]) {
        const wall = new THREE.Mesh(new THREE.PlaneGeometry(24, 12), wallMat);
        wall.position.set(side * 7.5, 2, -13);
        wall.rotation.y = -side * Math.PI / 2;
        g.add(wall);
        const exit = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.18), new THREE.MeshBasicMaterial({ color: 0x40ff7a }));
        exit.position.set(side * 7.45, 2.6, -6);
        exit.rotation.y = -side * Math.PI / 2;
        g.add(exit);
        // sconces
        for (let k = 0; k < 3; k++) {
          const sc = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffb060 }));
          sc.position.set(side * 7.4, 3.0, -4 - k * 5);
          g.add(sc);
        }
      }
      const balc = new THREE.Mesh(new THREE.BoxGeometry(15, 0.5, 0.4), new THREE.MeshStandardMaterial({ color: 0x2a1410, roughness: 0.7 }));
      balc.position.set(0, 4.6, -15);
      g.add(balc);
      const balcGold = new THREE.Mesh(new THREE.BoxGeometry(15, 0.04, 0.42), gold);
      balcGold.position.set(0, 4.85, -15);
      g.add(balcGold);
      // the booth window where the follow spot lives
      const booth = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.6), new THREE.MeshBasicMaterial({ color: 0xffe2b8 }));
      booth.position.set(0, 6.2, -17.9);
      g.add(booth);
    } else {
      this.dressOpenVenue(g, gold);
    }

    // ---------- light ----------
    const amb = new THREE.HemisphereLight(venue.fill, 0x080404, 0.55);
    g.add(amb);
    g.add(this.spotTarget);
    this.spotTarget.position.set(0, 1.15, 0.0);

    // top spot: from upstage-high, rakes across the backs of the hands and the table
    this.topSpot = new THREE.SpotLight(venue.key, 170, 14, 0.42, 0.55, 1.6);
    this.topSpot.position.set(0.6, 6.2, 1.8);
    this.topSpot.target = this.spotTarget;
    this.topSpot.castShadow = true;
    this.topSpot.shadow.mapSize.set(2048, 2048);
    this.topSpot.shadow.bias = -0.0002;
    this.topSpot.shadow.normalBias = 0.02;
    this.topSpot.shadow.camera.near = 2;
    this.topSpot.shadow.camera.far = 12;
    g.add(this.topSpot);

    // follow spot: from the booth at the back of the house, rims the hands and lights the face
    const fsPos = venue.curtain ? new THREE.Vector3(0, 6.2, -17.5) : new THREE.Vector3(-3.5, 5.5, -6);
    this.followSpot = new THREE.SpotLight(0xfff2e0, venue.curtain ? 420 : 160, 30, 0.085, 0.6, 1.6);
    this.followSpot.position.copy(fsPos);
    this.followSpot.target = this.spotTarget;
    g.add(this.followSpot);

    this.haze = hazeCone(fsPos.distanceTo(this.spotTarget.position) + 1, 1.6, 0xffe6c4, venue.haze);
    aimCone(this.haze, fsPos, new THREE.Vector3(0, 1.0, 0.3));
    g.add(this.haze);
    this.topHaze = hazeCone(7, 1.9, venue.key, venue.haze * 0.55);
    aimCone(this.topHaze, this.topSpot.position, new THREE.Vector3(0, 0.0, -0.2));
    g.add(this.topHaze);

    // a cool rim from stage left so the gloves pop against the dark house
    const rim = new THREE.DirectionalLight(0x7aa0ff, 0.5);
    rim.position.set(-4, 3, -2);
    g.add(rim);

    const sprite = radialSprite(64);
    this.dust = dustMotes(900, new THREE.Box3(new THREE.Vector3(-2.2, -0.2, -16), new THREE.Vector3(2.2, 6.5, 0.2)), sprite);
    const dm = this.dust.material as THREE.ShaderMaterial;
    dm.uniforms.uLightPos.value.copy(fsPos);
    dm.uniforms.uLightDir.value.copy(new THREE.Vector3(0, 1.0, 0.3).sub(fsPos).normalize());
    dm.uniforms.uCos.value = Math.cos(0.11);
    g.add(this.dust);

    if (venue.kind === 'vegas') {
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.8), new THREE.MeshBasicMaterial({ color: 0x111111 }));
      scr.position.set(-5.5, 3.6, -3.2);
      scr.rotation.y = 0.5;
      this.bigScreen = scr;
      g.add(scr);
    }
  }

  private addFootlights(g: THREE.Group) {
    const n = 18;
    const bulb = new THREE.SphereGeometry(0.02, 10, 8);
    const inst = new THREE.InstancedMesh(bulb, new THREE.MeshBasicMaterial({ color: 0xc88848 }), n);
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      m.makeTranslation(-4 + (i / (n - 1)) * 8, 0.04, -1.5);
      inst.setMatrixAt(i, m);
    }
    this.footlights = inst;
    g.add(inst);
    // hoods
    const hood = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.08, 0.14), new THREE.MeshStandardMaterial({ color: 0x0c0808, roughness: 0.6 }));
    hood.position.set(0, 0.08, -1.58);
    g.add(hood);
  }

  private makeTable(gold: THREE.Material) {
    const t = new THREE.Group();
    t.position.set(TABLE_POS.x, 0, TABLE_POS.z);
    const cloth = new THREE.MeshPhysicalMaterial({ color: 0x050507, roughness: 0.9, sheen: 0.25, sheenColor: new THREE.Color(0x16162a), sheenRoughness: 0.6 });
    // top: a slab with a velvet close-up mat
    const top = new THREE.Mesh(new RoundedBoxGeometry(1.15, 0.05, 0.62, 3, 0.02), cloth);
    top.position.y = TABLE_TOP - 0.025;
    top.castShadow = true;
    top.receiveShadow = true;
    t.add(top);
    const mat = new THREE.Mesh(
      new RoundedBoxGeometry(0.86, 0.008, 0.44, 2, 0.004),
      new THREE.MeshPhysicalMaterial({ color: 0x0c2a1c, roughness: 1, sheen: 0.8, sheenColor: new THREE.Color(0x2f7a55), sheenRoughness: 0.45 }),
    );
    mat.position.y = TABLE_TOP + 0.004;
    mat.receiveShadow = true;
    t.add(mat);
    // skirt: fringed drape hiding the servante
    const skirt = new Drape(1.18, 0.9, 9, 0.012, cloth, 'center');
    skirt.mesh.position.set(0, TABLE_TOP - 0.47, -0.31);
    t.add(skirt.mesh);
    for (const side of [-1, 1]) {
      const s2 = new Drape(0.6, 0.9, 5, 0.012, cloth, 'center');
      s2.mesh.rotation.y = Math.PI / 2;
      s2.mesh.position.set(side * 0.585, TABLE_TOP - 0.47, 0);
      t.add(s2.mesh);
    }
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.17, 0.018, 0.01), gold);
    trim.position.set(0, TABLE_TOP - 0.05, -0.315);
    t.add(trim);
    // tassels: a bead, a bound neck and a skirt of fluted threads
    const tasselGeo = tassel();
    for (let i = 0; i < 9; i++) {
      const ts = new THREE.Mesh(tasselGeo, gold);
      ts.position.set(-0.56 + i * 0.14, TABLE_TOP - 0.058, -0.318);
      ts.rotation.y = i * 0.7;
      t.add(ts);
    }
    return t;
  }

  private dressOpenVenue(g: THREE.Group, gold: THREE.Material) {
    const R = rng(99);
    const v = this.venue;
    if (v.kind === 'street') {
      // brick wall behind, a lamp post, a shuttered shop
      const brick = new THREE.MeshStandardMaterial({ color: 0x4a2a22, roughness: 0.95 });
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(30, 10), brick);
      wall.position.set(0, 5, 6);
      wall.rotation.y = Math.PI;
      g.add(wall);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.6, 12), new THREE.MeshStandardMaterial({ color: 0x15191c, metalness: 0.6, roughness: 0.4 }));
      post.position.set(-3.5, 2.3, -5.6);
      g.add(post);
      const lampGlow = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffc070 }));
      lampGlow.position.set(-3.5, 4.7, -5.6);
      g.add(lampGlow);
      const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.04, 24), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.6 }));
      hat.position.set(0.9, 0.02, -0.9);
      g.add(hat);
    } else if (v.kind === 'bar') {
      const wood = new THREE.MeshStandardMaterial({ color: 0x2a160c, roughness: 0.6 });
      for (let i = 0; i < 7; i++) {
        const a = -1.2 + i * 0.4;
        const rr = 3.4 + R() * 1.2;
        const tb = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.04, 20), wood);
        tb.position.set(Math.sin(a) * rr, 0.74, 0.3 - Math.cos(a) * rr);
        g.add(tb);
        const candle = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff9a40 }));
        candle.position.copy(tb.position).add(new THREE.Vector3(0, 0.08, 0));
        g.add(candle);
      }
      const neon = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.025, 8, 48, Math.PI * 1.4), new THREE.MeshBasicMaterial({ color: 0xff3a8a }));
      neon.position.set(4.5, 3.2, -6);
      neon.rotation.y = -0.6;
      g.add(neon);
    } else if (v.kind === 'party') {
      const cols = [0xff5a6a, 0x5ab0ff, 0xffd25a, 0x7ae07a, 0xc07aff];
      for (let i = 0; i < 14; i++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 14), new THREE.MeshPhysicalMaterial({ color: cols[i % cols.length], roughness: 0.25, clearcoat: 1 }));
        b.scale.y = 1.2;
        b.position.set((R() - 0.5) * 9, 2.4 + R() * 1.2, 2 + R() * 2);
        g.add(b);
      }
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(30, 10), new THREE.MeshStandardMaterial({ color: 0xe8dcc6, roughness: 0.9 }));
      wall.position.set(0, 5, 3.6);
      wall.rotation.y = Math.PI;
      g.add(wall);
    }
  }

  update(dt: number) {
    this.t += dt;
    this.curtain?.update(dt, this.t);
    (this.haze.material as THREE.ShaderMaterial).uniforms.uTime.value = this.t;
    (this.topHaze.material as THREE.ShaderMaterial).uniforms.uTime.value = this.t;
    (this.dust.material as THREE.ShaderMaterial).uniforms.uTime.value = this.t;
  }
}

/** a hanging tassel, origin at the cord, threads fluted around the skirt */
function tassel() {
  const prof = [
    [0.0, 0.0], [0.004, -0.002], [0.009, -0.009], [0.007, -0.016], [0.004, -0.02],
    [0.0065, -0.023], [0.0065, -0.029], [0.005, -0.031], [0.009, -0.04], [0.0135, -0.065],
    [0.0155, -0.088], [0.014, -0.092], [0.0, -0.093],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(prof, 48);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > -0.034) continue;
    const x = p.getX(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const k = 1 + 0.16 * Math.abs(Math.sin(a * 12)) * Math.min(1, (-0.034 - y) / 0.02);
    p.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  return g;
}
