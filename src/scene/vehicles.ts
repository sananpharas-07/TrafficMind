import * as THREE from 'three';
import type { VehicleType } from '../types/traffic';

export interface VehicleRig {
  group: THREE.Group;
  type: VehicleType;
  wheels: THREE.Object3D[];
  brakeLights: THREE.MeshStandardMaterial;
  length: number;
}

const SHARED_GLASS_MAT = new THREE.MeshPhysicalMaterial({
  color: 0x0f1f3a,
  metalness: 0.15,
  roughness: 0.08,
  clearcoat: 1.0,
  clearcoatRoughness: 0.05,
});

const SHARED_TIRE_MAT = new THREE.MeshStandardMaterial({
  color: 0x0f141e,
  roughness: 0.88,
  metalness: 0.05,
});

const SHARED_RIM_MAT = new THREE.MeshStandardMaterial({
  color: 0x94a3b8,
  roughness: 0.25,
  metalness: 0.9,
});

const SHARED_HEADLIGHT_MAT = new THREE.MeshStandardMaterial({
  color: 0xe0f2fe,
  emissive: 0x7dd3fc,
  emissiveIntensity: 2.0,
  roughness: 0.15,
});

const CAR_COLORS = [0x2563eb, 0x38bdf8, 0xcbd5e1, 0x1e293b, 0x0ea5e9, 0x64748b, 0x3b82f6];
const TRUCK_COLORS = [0xdbeafe, 0x94a3b8, 0x475569];
const BIKE_COLORS = [0x06b6d4, 0xf59e0b, 0x38bdf8];

function makeWheel(radius: number, width: number): THREE.Group {
  const w = new THREE.Group();
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 14);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, SHARED_TIRE_MAT);
  tire.castShadow = true;
  w.add(tire);

  const rimGeo = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width + 0.02, 10);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, SHARED_RIM_MAT);
  w.add(rim);
  return w;
}

export function buildVehicle(
  type: VehicleType,
  variantIndex: number,
  shadowTex: THREE.CanvasTexture
): VehicleRig {
  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const brakeLights = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.7,
    roughness: 0.2,
  });

  const addShadow = (w: number, l: number) => {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(w, l),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      })
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = 0.03;
    group.add(plane);
  };

  if (type === 'car') {
    const paint = new THREE.MeshPhysicalMaterial({
      color: CAR_COLORS[variantIndex % CAR_COLORS.length],
      metalness: 0.65,
      roughness: 0.28,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });

    addShadow(2.2, 4.4);

    // Lower chassis
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.58, 3.85), paint);
    body.position.y = 0.56;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Sculpted upper cabin
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.52, 1.95), paint);
    cabin.position.set(0, 1.06, -0.18);
    cabin.castShadow = true;
    group.add(cabin);

    // Windshield + rear glass
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.36, 1.72), SHARED_GLASS_MAT);
    glass.position.set(0, 1.05, -0.18);
    group.add(glass);

    // Side mirrors
    const mirrorGeo = new THREE.BoxGeometry(0.18, 0.1, 0.14);
    const leftMirror = new THREE.Mesh(mirrorGeo, paint);
    leftMirror.position.set(-0.92, 0.9, 0.45);
    const rightMirror = new THREE.Mesh(mirrorGeo, paint);
    rightMirror.position.set(0.92, 0.9, 0.45);
    group.add(leftMirror, rightMirror);

    // 4 wheels seated at ground y=0
    const positions = [
      [-0.86, 0.32, 1.2],
      [0.86, 0.32, 1.2],
      [-0.86, 0.32, -1.2],
      [0.86, 0.32, -1.2],
    ];
    for (const [x, y, z] of positions) {
      const wheel = makeWheel(0.32, 0.22);
      wheel.position.set(x, y, z);
      group.add(wheel);
      wheels.push(wheel);
    }

    // Headlights & taillights (+Z forward)
    const lightGeo = new THREE.BoxGeometry(0.36, 0.14, 0.08);
    const hlL = new THREE.Mesh(lightGeo, SHARED_HEADLIGHT_MAT);
    hlL.position.set(-0.56, 0.6, 1.93);
    const hlR = new THREE.Mesh(lightGeo, SHARED_HEADLIGHT_MAT);
    hlR.position.set(0.56, 0.6, 1.93);
    const tlL = new THREE.Mesh(lightGeo, brakeLights);
    tlL.position.set(-0.56, 0.62, -1.93);
    const tlR = new THREE.Mesh(lightGeo, brakeLights);
    tlR.position.set(0.56, 0.62, -1.93);
    group.add(hlL, hlR, tlL, tlR);

    return { group, type, wheels, brakeLights, length: 4.1 };
  }

  if (type === 'bus') {
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      metalness: 0.4,
      roughness: 0.36,
      clearcoat: 0.65,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.45,
      metalness: 0.2,
    });

    addShadow(2.9, 8.8);

    const lower = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.25, 8.2), bodyMat);
    lower.position.y = 1.05;
    lower.castShadow = true;
    lower.receiveShadow = true;
    group.add(lower);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(2.36, 1.15, 8.1), trimMat);
    upper.position.y = 2.22;
    upper.castShadow = true;
    group.add(upper);

    // Tinted window band
    const winBand = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.85, 7.6), SHARED_GLASS_MAT);
    winBand.position.set(0, 2.2, 0.08);
    group.add(winBand);

    // Roof AC pods
    const acMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.55 });
    const ac1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.24, 1.6), acMat);
    ac1.position.set(0, 2.92, -1.6);
    const ac2 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.24, 1.6), acMat);
    ac2.position.set(0, 2.92, 1.8);
    group.add(ac1, ac2);

    const positions = [
      [-1.18, 0.46, 2.6],
      [1.18, 0.46, 2.6],
      [-1.18, 0.46, -2.5],
      [1.18, 0.46, -2.5],
    ];
    for (const [x, y, z] of positions) {
      const w = makeWheel(0.46, 0.28);
      w.position.set(x, y, z);
      group.add(w);
      wheels.push(w);
    }

    const hlGeo = new THREE.BoxGeometry(0.48, 0.18, 0.08);
    const hlL = new THREE.Mesh(hlGeo, SHARED_HEADLIGHT_MAT);
    hlL.position.set(-0.78, 0.88, 4.11);
    const hlR = new THREE.Mesh(hlGeo, SHARED_HEADLIGHT_MAT);
    hlR.position.set(0.78, 0.88, 4.11);
    const tlL = new THREE.Mesh(hlGeo, brakeLights);
    tlL.position.set(-0.78, 0.96, -4.11);
    const tlR = new THREE.Mesh(hlGeo, brakeLights);
    tlR.position.set(0.78, 0.96, -4.11);
    group.add(hlL, hlR, tlL, tlR);

    return { group, type, wheels, brakeLights, length: 8.6 };
  }

  if (type === 'truck') {
    const cabMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b82f6,
      metalness: 0.55,
      roughness: 0.32,
      clearcoat: 0.7,
    });
    const cargoMat = new THREE.MeshStandardMaterial({
      color: TRUCK_COLORS[variantIndex % TRUCK_COLORS.length],
      roughness: 0.58,
      metalness: 0.18,
    });

    addShadow(2.7, 7.6);

    // Frame rail
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.32, 6.9),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7, metalness: 0.6 })
    );
    frame.position.y = 0.55;
    group.add(frame);

    // Box cargo trailer
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.35, 4.85), cargoMat);
    box.position.set(0, 1.88, -1.1);
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);

    // Cab
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.78, 1.85), cabMat);
    cab.position.set(0, 1.54, 2.45);
    cab.castShadow = true;
    group.add(cab);

    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(1.92, 0.62, 0.14),
      SHARED_GLASS_MAT
    );
    windshield.position.set(0, 1.88, 3.34);
    group.add(windshield);

    const grille = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.55, 0.1),
      SHARED_RIM_MAT
    );
    grille.position.set(0, 1.02, 3.38);
    group.add(grille);

    const positions = [
      [-1.08, 0.44, 2.55],
      [1.08, 0.44, 2.55],
      [-1.08, 0.44, -1.1],
      [1.08, 0.44, -1.1],
      [-1.08, 0.44, -2.5],
      [1.08, 0.44, -2.5],
    ];
    for (const [x, y, z] of positions) {
      const w = makeWheel(0.44, 0.26);
      w.position.set(x, y, z);
      group.add(w);
      wheels.push(w);
    }

    const lGeo = new THREE.BoxGeometry(0.36, 0.16, 0.08);
    const hlL = new THREE.Mesh(lGeo, SHARED_HEADLIGHT_MAT);
    hlL.position.set(-0.76, 0.85, 3.39);
    const hlR = new THREE.Mesh(lGeo, SHARED_HEADLIGHT_MAT);
    hlR.position.set(0.76, 0.85, 3.39);
    const tlL = new THREE.Mesh(lGeo, brakeLights);
    tlL.position.set(-0.82, 0.82, -3.55);
    const tlR = new THREE.Mesh(lGeo, brakeLights);
    tlR.position.set(0.82, 0.82, -3.55);
    group.add(hlL, hlR, tlL, tlR);

    return { group, type, wheels, brakeLights, length: 7.4 };
  }

  if (type === 'motorcycle') {
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: BIKE_COLORS[variantIndex % BIKE_COLORS.length],
      metalness: 0.72,
      roughness: 0.25,
      clearcoat: 0.9,
    });
    const riderMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
    const helmetMat = new THREE.MeshPhysicalMaterial({
      color: 0xe2e8f0,
      roughness: 0.18,
      metalness: 0.25,
      clearcoat: 0.8,
    });

    addShadow(0.95, 2.3);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 1.48), bodyMat);
    chassis.position.set(0, 0.62, 0);
    chassis.castShadow = true;
    group.add(chassis);

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.08, 0.1), SHARED_RIM_MAT);
    handle.position.set(0, 0.98, 0.56);
    group.add(handle);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.62, 0.36), riderMat);
    torso.position.set(0, 1.15, -0.1);
    torso.rotation.x = 0.25;
    torso.castShadow = true;
    group.add(torso);

    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), helmetMat);
    helmet.position.set(0, 1.62, 0.02);
    group.add(helmet);

    const frontW = makeWheel(0.3, 0.14);
    frontW.position.set(0, 0.3, 0.76);
    const rearW = makeWheel(0.3, 0.16);
    rearW.position.set(0, 0.3, -0.76);
    group.add(frontW, rearW);
    wheels.push(frontW, rearW);

    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.08), SHARED_HEADLIGHT_MAT);
    hl.position.set(0, 0.82, 0.78);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.08), brakeLights);
    tl.position.set(0, 0.74, -0.8);
    group.add(hl, tl);

    return { group, type, wheels, brakeLights, length: 2.2 };
  }

  // Bicycle
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    metalness: 0.65,
    roughness: 0.32,
  });
  const riderMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 });
  addShadow(0.75, 1.9);

  const frameBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 1.15), frameMat);
  frameBar.position.set(0, 0.6, 0);
  group.add(frameBar);

  const bars = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.06, 0.08), SHARED_RIM_MAT);
  bars.position.set(0, 0.96, 0.46);
  group.add(bars);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.56, 0.28), riderMat);
  torso.position.set(0, 1.16, -0.05);
  torso.rotation.x = 0.22;
  torso.castShadow = true;
  group.add(torso);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35 })
  );
  head.position.set(0, 1.56, 0.05);
  group.add(head);

  const fw = makeWheel(0.33, 0.07);
  fw.position.set(0, 0.33, 0.62);
  const rw = makeWheel(0.33, 0.07);
  rw.position.set(0, 0.33, -0.62);
  group.add(fw, rw);
  wheels.push(fw, rw);

  return { group, type, wheels, brakeLights, length: 1.9 };
}
