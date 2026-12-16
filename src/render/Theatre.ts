import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Venue } from '../game/venues';
import { HouseCurtain, Drape, velvet } from './Curtain';
import { hazeCone, aimCone, dustMotes } from './Volumetric';
import { optionalArtTexture } from './art';
import { stageBoards, radialSprite, brushedNoise, damask } from './textures';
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

      this.makeHouse(g, gold, red);
    } else {
      this.dressOpenVenue(g, gold);
    }

    // ---------- light ----------
    const amb = new THREE.HemisphereLight(venue.fill, 0x080404, 0.55);
    g.add(amb);
    g.add(this.spotTarget);
    this.spotTarget.position.set(0, 1.15, 0.0);

    // top spot: from upstage-high, rakes across the backs of the hands and the table
    // a living room has kids right under the lamp: a softer key so their faces keep detail
    this.topSpot = new THREE.SpotLight(venue.key, venue.id === 'party' ? 105 : 170, 14, 0.42, 0.55, 1.6);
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

  /** the auditorium: papered walls with boxes and sconces, a balcony with lamps, and a warm wash over the seats */
  private makeHouse(g: THREE.Group, gold: THREE.Material, red: THREE.Material) {
    const vk = this.venue.kind;
    const paper = damask(vk === 'cruise' ? '#0c1c34' : '#3a0c10', vk === 'cruise' ? 'rgba(140,180,255,0.10)' : 'rgba(255,150,120,0.10)');
    paper.repeat.set(9, 3);
    const wallMat = new THREE.MeshStandardMaterial({ map: paper, roughness: 0.85, color: 0xffffff });
    // a baked wallpaper (public/art/set/wallpaper-<kind>) replaces the drawn damask when present
    optionalArtTexture(`art/set/wallpaper-${vk === 'cruise' ? 'cruise' : 'theatre'}`, [6, 2]).then((t) => {
      if (!t) return;
      wallMat.map = t;
      wallMat.needsUpdate = true;
    });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x2a140c, roughness: 0.55 });
    const glow = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
    // frosted tulip glass, lit from inside: hot at the throat, cooler at the lip
    const shade = new THREE.MeshPhysicalMaterial({ color: 0x6a3a1c, emissive: 0xffa858, emissiveIntensity: 0.9, roughness: 0.35, transmission: 0, clearcoat: 1, clearcoatRoughness: 0.2, side: THREE.DoubleSide });
    const tulip = new THREE.LatheGeometry([[0.012, 0], [0.03, 0.01], [0.05, 0.04], [0.068, 0.085], [0.078, 0.13], [0.082, 0.145], [0.078, 0.15]].map(([x, y]) => new THREE.Vector2(x, y)), 24);
    const plate = new THREE.LatheGeometry([[0, 0], [0.05, 0], [0.058, 0.01], [0.05, 0.02], [0.03, 0.028], [0, 0.03]].map(([x, y]) => new THREE.Vector2(x, y)), 20).rotateX(-Math.PI / 2);
    const curl = new THREE.TorusGeometry(0.07, 0.009, 8, 24, Math.PI * 1.1);
    const halo = radialSprite(64, 'rgba(255,190,120,0.55)', 'rgba(255,150,80,0)');
    const haloMat = new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7 });
    const X = 5.2;
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(20, 7), wallMat);
      wall.position.set(side * X, 2.6, -8);
      wall.rotation.y = -side * Math.PI / 2;
      g.add(wall);
      const dado = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 20), woodMat);
      dado.position.set(side * (X - 0.04), 0.1, -8);
      g.add(dado);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 20), gold);
      rail.position.set(side * (X - 0.06), 0.68, -8);
      g.add(rail);
      const turn = side < 0 ? -Math.PI / 2 : Math.PI / 2; // local -z points into the room
      // two opera boxes on each wall
      for (const bz of [-4.6, -7.8]) {
        const box = new THREE.Group();
        const back = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.5, 0.06), red);
        back.position.set(0, 0.55, 0.02);
        box.add(back);
        const arc = Math.PI - 0.7;
        const frontGeo = new THREE.CylinderGeometry(1.1, 1.1, 0.6, 28, 1, true, Math.PI * 0.5 + 0.35, arc);
        frontGeo.scale(1, 1, 0.55);
        frontGeo.translate(0, -0.15, 0.2);
        box.add(new THREE.Mesh(frontGeo, new THREE.MeshStandardMaterial({ color: 0x3a1a10, roughness: 0.6, side: THREE.DoubleSide })));
        for (const y of [0.15, -0.45]) {
          const lg = new THREE.TorusGeometry(1.1, 0.025, 8, 32, arc);
          lg.rotateZ(-Math.PI + 0.35);
          lg.rotateX(Math.PI / 2);
          lg.scale(1, 1, 0.55);
          lg.translate(0, y, 0.2);
          box.add(new THREE.Mesh(lg, gold));
        }
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), glow);
        lamp.position.set(0, 0.9, -0.15);
        box.add(lamp);
        const sp = new THREE.Sprite(haloMat);
        sp.scale.setScalar(0.75);
        sp.position.set(0, 0.88, -0.55);
        box.add(sp);
        box.position.set(side * (X - 0.05), 2.5, bz);
        box.rotation.y = turn;
        g.add(box);
      }
      // sconces between the boxes, with their light on the paper
      for (const sz of [-3.0, -6.2, -9.4, -12.6]) {
        const sc = new THREE.Group();
        const back = new THREE.Mesh(plate, gold);
        back.scale.set(1, 1.6, 1);
        sc.add(back);
        // a swan neck arm curling out and up from the plate
        const arm = new THREE.Mesh(curl, gold);
        arm.rotation.y = Math.PI / 2;
        arm.position.set(0, 0.0, -0.08);
        sc.add(arm);
        const cupBrass = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.014, 0.03, 12), gold);
        cupBrass.position.set(0, 0.06, -0.16);
        sc.add(cupBrass);
        const cup = new THREE.Mesh(tulip, shade);
        cup.position.set(0, 0.075, -0.16);
        sc.add(cup);
        const sp = new THREE.Sprite(haloMat);
        sp.scale.set(0.8, 0.9, 1);
        sp.position.set(0, 0.14, -0.45);
        sc.add(sp);
        sc.position.set(side * (X - 0.02), 2.0, sz);
        sc.rotation.y = turn;
        g.add(sc);
      }
    }
    // balcony: a curved gilded front with a row of lamps, and the dark under it
    const bz = -11.2;
    const balcFront = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 0.75, 64, 1, true, Math.PI - 0.38, 0.76), new THREE.MeshStandardMaterial({ color: 0x3a1a10, roughness: 0.55, side: THREE.DoubleSide }));
    balcFront.position.set(0, 3.55, bz - 14 + 0.0);
    balcFront.rotation.y = Math.PI;
    g.add(balcFront);
    for (const y of [3.18, 3.92]) {
      const lg = new THREE.TorusGeometry(14, 0.035, 8, 96, 0.76);
      lg.rotateZ(Math.PI / 2 - 0.38);
      lg.rotateX(Math.PI / 2);
      lg.translate(0, y, bz - 14);
      g.add(new THREE.Mesh(lg, gold));
    }
    for (let i = 0; i < 11; i++) {
      const a = -0.34 + (i / 10) * 0.68;
      const lp = new THREE.Vector3(Math.sin(a) * 14.05, 3.55, bz - 14 + Math.cos(a) * 14.05);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), glow);
      lamp.position.copy(lp);
      g.add(lamp);
      const sp = new THREE.Sprite(haloMat);
      sp.scale.setScalar(0.45);
      sp.position.copy(lp).add(new THREE.Vector3(Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.35));
      g.add(sp);
    }
    const under = new THREE.Mesh(new THREE.PlaneGeometry(11, 3), new THREE.MeshStandardMaterial({ color: 0x100606, roughness: 0.9 }));
    under.position.set(0, 3.15, bz - 1.4);
    under.rotation.x = Math.PI / 2;
    g.add(under);
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(11, 7), wallMat);
    backWall.position.set(0, 2.6, -15.5);
    g.add(backWall);
    // the booth window where the follow spot lives
    const booth = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.6), new THREE.MeshBasicMaterial({ color: 0xffe2b8 }));
    booth.position.set(0, 5.6, -15.45);
    g.add(booth);
    // exit signs
    for (const side of [-1, 1]) {
      const exit = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.15), new THREE.MeshBasicMaterial({ color: 0x40ff7a }));
      exit.position.set(side * 3.6, 2.9, -15.44);
      g.add(exit);
    }
    // step lights at the end of every row, down both aisles
    const rows = new Map<number, { min: number; max: number; z: number; y: number }>();
    for (const st of this.venue.seats) {
      const r = rows.get(st.row) ?? { min: 1e9, max: -1e9, z: 0, y: 0 };
      if (st.head.x < r.min) r.min = st.head.x;
      if (st.head.x > r.max) r.max = st.head.x;
      r.z = st.head.z;
      r.y = st.head.y;
      rows.set(st.row, r);
    }
    const stepGeo = new THREE.BoxGeometry(0.09, 0.025, 0.02);
    const stepMat = new THREE.MeshBasicMaterial({ color: 0xb07a40 });
    const stepHalo = new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.35 });
    for (const r of rows.values()) {
      for (const x of [r.min - 0.5, r.max + 0.5]) {
        const lamp = new THREE.Mesh(stepGeo, stepMat);
        lamp.position.set(x, r.y - 1.05, r.z + 0.05);
        g.add(lamp);
        const sp = new THREE.Sprite(stepHalo);
        sp.scale.set(0.32, 0.14, 1);
        sp.position.set(x, r.y - 1.1, r.z + 0.1);
        g.add(sp);
      }
    }
    // a warm wash from the front-of-house bar over the seats: the house lights at half
    const wash = new THREE.SpotLight(0xffc890, 60, 0, 0.62, 0.9, 1.4);
    wash.position.set(0, 5.2, -1.6);
    wash.target.position.set(0, 0.6, -7.5);
    g.add(wash, wash.target);
    const fill = new THREE.PointLight(0xff9a60, 6, 14, 1.6);
    fill.position.set(0, 3.2, -9);
    g.add(fill);
  }

  private addFootlights(g: THREE.Group) {
    // a sunken brass trough along the stage lip: each lamp a ribbed amber lens under a scalloped hood
    const n = 18;
    const lens = new THREE.SphereGeometry(0.03, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1);
    const inst = new THREE.InstancedMesh(lens, new THREE.MeshBasicMaterial({ color: 0xffb860, toneMapped: false }), n);
    const brass = new THREE.MeshStandardMaterial({ color: 0x6a4a22, metalness: 0.85, roughness: 0.35 });
    const hoodGeo = new THREE.SphereGeometry(0.06, 18, 8, Math.PI, Math.PI, 0, Math.PI / 2).scale(1, 0.8, 0.9);
    const hoods = new THREE.InstancedMesh(hoodGeo, brass, n);
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const x = -4 + (i / (n - 1)) * 8;
      m.makeTranslation(x, 0.035, -1.5);
      inst.setMatrixAt(i, m);
      m.makeTranslation(x, 0.04, -1.52);
      hoods.setMatrixAt(i, m);
    }
    this.footlights = inst;
    g.add(inst, hoods);
    const trough = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.05, 0.16), new THREE.MeshStandardMaterial({ color: 0x0c0806, roughness: 0.5 }));
    trough.position.set(0, 0.02, -1.52);
    g.add(trough);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 8.4, 8).rotateZ(Math.PI / 2), brass);
    lip.position.set(0, 0.05, -1.44);
    g.add(lip);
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
