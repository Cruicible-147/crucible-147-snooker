import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  BALL_HEX,
  BALL_RADIUS,
  BAULK_X,
  CORNER_POCKET_RADIUS,
  CUSHION_HEIGHT,
  CUSHION_WIDTH,
  D_RADIUS,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  MIDDLE_POCKET_RADIUS,
  POCKETS,
  SPOTS,
  TABLE_HALF_LEN,
  TABLE_HALF_WID,
  TABLE_LENGTH,
  TABLE_WIDTH,
} from './constants';
import type { BallState, CameraMode, ShotInput, ShotPrediction } from './types';

interface SnookerSceneProps {
  ballsRef: React.MutableRefObject<BallState[]>;
  shotInput: ShotInput;
  prediction: ShotPrediction;
  cameraMode: CameraMode;
  showCueAndGuides: boolean;
  cueStrikeAnimRef: React.MutableRefObject<{ active: boolean; startTime: number; power: number }>;
  ballInHand: boolean;
  freePlacement: boolean;
  onAimDrag: (deltaRad: number) => void;
  onPlaceCueBall: (x: number, z: number) => void;
  onCueDragPower?: (power: number) => void;
}

function createBaizeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Rich tournament British green gradient
  const grad = ctx.createRadialGradient(512, 256, 40, 512, 256, 620);
  grad.addColorStop(0, '#167d46');
  grad.addColorStop(0.65, '#0f6537');
  grad.addColorStop(1, '#094524');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle woven nap grain
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * canvas.width;
    const y = Math.random() * canvas.height;
    const alpha = Math.random() * 0.045;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(x, y, 2, 1);
  }

  // Helper to convert table world (x, z) -> canvas px
  const toU = (x: number) => ((x + TABLE_HALF_LEN) / TABLE_LENGTH) * canvas.width;
  const toV = (z: number) => ((z + TABLE_HALF_WID) / TABLE_WIDTH) * canvas.height;

  // Baulk line
  ctx.strokeStyle = 'rgba(244, 240, 230, 0.75)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(toU(BAULK_X), 0);
  ctx.lineTo(toU(BAULK_X), canvas.height);
  ctx.stroke();

  // D-zone arc (extending toward baulk end, i.e., left side / -X)
  const rPx = (D_RADIUS / TABLE_LENGTH) * canvas.width;
  const rPz = (D_RADIUS / TABLE_WIDTH) * canvas.height;
  ctx.beginPath();
  ctx.ellipse(toU(BAULK_X), toV(0), rPx, rPz, 0, Math.PI * 0.5, Math.PI * 1.5);
  ctx.stroke();

  // Official spot marks
  ctx.fillStyle = 'rgba(244, 240, 230, 0.85)';
  Object.values(SPOTS).forEach((s) => {
    ctx.beginPath();
    ctx.arc(toU(s.x), toV(s.z), 3.6, 0, Math.PI * 2);
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#3f2113';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 2) {
    const wave = Math.sin(y * 0.08) * 14 + Math.sin(y * 0.021) * 20;
    const tone = Math.max(20, Math.min(95, 52 + wave));
    ctx.fillStyle = `rgb(${tone + 18}, ${Math.floor(tone * 0.6)}, ${Math.floor(tone * 0.34)})`;
    ctx.fillRect(0, y, 512, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const SnookerScene: React.FC<SnookerSceneProps> = ({
  ballsRef,
  shotInput,
  prediction,
  cameraMode,
  showCueAndGuides,
  cueStrikeAnimRef,
  ballInHand,
  freePlacement,
  onAimDrag,
  onPlaceCueBall,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  // Store latest props in refs for the 60fps Three.js loop
  const propsRef = useRef({
    shotInput,
    prediction,
    cameraMode,
    showCueAndGuides,
    ballInHand,
    freePlacement,
    onAimDrag,
    onPlaceCueBall,
  });
  propsRef.current = {
    shotInput,
    prediction,
    cameraMode,
    showCueAndGuides,
    ballInHand,
    freePlacement,
    onAimDrag,
    onPlaceCueBall,
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Scene & Renderer
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090d0b');
    scene.fog = new THREE.FogExp2('#090d0b', 0.075);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    const camera = new THREE.PerspectiveCamera(
      44,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.05,
      40
    );

    // Arena Lighting (Crucible overhead canopy glow)
    const ambient = new THREE.AmbientLight('#f4efe6', 0.42);
    scene.add(ambient);

    const hemi = new THREE.HemisphereLight('#e9f5ed', '#1b211d', 0.55);
    scene.add(hemi);

    const lampPositions = [-1.05, 0, 1.05];
    lampPositions.forEach((lx) => {
      const spot = new THREE.SpotLight('#fff8ea', 12, 12, Math.PI * 0.42, 0.55, 1.2);
      spot.position.set(lx, 2.55, 0);
      spot.target.position.set(lx, 0, 0);
      spot.castShadow = lx === 0;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.bias = -0.0005;
      scene.add(spot);
      scene.add(spot.target);
    });

    const rimLight = new THREE.DirectionalLight('#cbd5e1', 0.35);
    rimLight.position.set(0, 3, -3);
    scene.add(rimLight);

    // Overhead light fixture bar (subtle visual anchor)
    const canopyMat = new THREE.MeshStandardMaterial({
      color: '#1b1d1b',
      metalness: 0.7,
      roughness: 0.35,
    });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.55), canopyMat);
    canopy.position.set(0, 2.65, 0);
    scene.add(canopy);
    const diffuser = new THREE.Mesh(
      new THREE.PlaneGeometry(2.45, 0.42),
      new THREE.MeshBasicMaterial({ color: '#fff8e7' })
    );
    diffuser.rotation.x = Math.PI / 2;
    diffuser.position.set(0, 2.605, 0);
    scene.add(diffuser);

    // Table Playing Surface (Baize)
    const baizeTex = createBaizeTexture();
    const tablePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(TABLE_LENGTH + 0.02, TABLE_WIDTH + 0.02),
      new THREE.MeshStandardMaterial({
        map: baizeTex,
        roughness: 0.88,
        metalness: 0.02,
      })
    );
    tablePlane.rotation.x = -Math.PI / 2;
    tablePlane.receiveShadow = true;
    scene.add(tablePlane);

    // Subtle D-zone highlight ring when placing cue ball
    const dHighlightGeo = new THREE.RingGeometry(D_RADIUS - 0.012, D_RADIUS + 0.006, 48, 1, Math.PI * 0.5, Math.PI);
    const dHighlightMat = new THREE.MeshBasicMaterial({
      color: '#facc15',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
    });
    const dHighlight = new THREE.Mesh(dHighlightGeo, dHighlightMat);
    dHighlight.rotation.x = -Math.PI / 2;
    dHighlight.position.set(BAULK_X, 0.003, 0);
    scene.add(dHighlight);

    // Wood rails & cushions
    const woodTex = createWoodTexture();
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.28,
      metalness: 0.08,
    });
    const cushionMat = new THREE.MeshStandardMaterial({
      color: '#0e5b31',
      roughness: 0.82,
      metalness: 0.02,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#d4af37',
      metalness: 0.88,
      roughness: 0.26,
    });

    // Outer mahogany frame bars
    const longFrameLen = TABLE_LENGTH + FRAME_WIDTH * 2 + 0.04;
    const shortFrameLen = TABLE_WIDTH + CUSHION_WIDTH * 2 + 0.04;
    const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
      return m;
    };

    // North & South wooden frames (along X)
    addBox(longFrameLen, FRAME_HEIGHT, FRAME_WIDTH, 0, FRAME_HEIGHT * 0.5 - 0.01, -TABLE_HALF_WID - CUSHION_WIDTH - FRAME_WIDTH * 0.5, woodMat);
    addBox(longFrameLen, FRAME_HEIGHT, FRAME_WIDTH, 0, FRAME_HEIGHT * 0.5 - 0.01, TABLE_HALF_WID + CUSHION_WIDTH + FRAME_WIDTH * 0.5, woodMat);
    // West (baulk) & East (black) wooden frames
    addBox(FRAME_WIDTH, FRAME_HEIGHT, shortFrameLen, -TABLE_HALF_LEN - CUSHION_WIDTH - FRAME_WIDTH * 0.5, FRAME_HEIGHT * 0.5 - 0.01, 0, woodMat);
    addBox(FRAME_WIDTH, FRAME_HEIGHT, shortFrameLen, TABLE_HALF_LEN + CUSHION_WIDTH + FRAME_WIDTH * 0.5, FRAME_HEIGHT * 0.5 - 0.01, 0, woodMat);

    // Table under-skirt & slate base
    addBox(TABLE_LENGTH + FRAME_WIDTH * 2, 0.26, TABLE_WIDTH + FRAME_WIDTH * 2, 0, -0.14, 0, woodMat);

    // Green rubber cushion rails (split around pockets)
    const halfSpan = TABLE_HALF_LEN - 0.08 - 0.065;
    const segLen = halfSpan - 0.055;
    [-1, 1].forEach((side) => {
      const z = side * (TABLE_HALF_WID + CUSHION_WIDTH * 0.5);
      addBox(segLen, CUSHION_HEIGHT, CUSHION_WIDTH, -segLen * 0.5 - 0.072, CUSHION_HEIGHT * 0.5, z, cushionMat);
      addBox(segLen, CUSHION_HEIGHT, CUSHION_WIDTH, segLen * 0.5 + 0.072, CUSHION_HEIGHT * 0.5, z, cushionMat);
    });
    const endCushionLen = TABLE_WIDTH - 0.17;
    addBox(CUSHION_WIDTH, CUSHION_HEIGHT, endCushionLen, -TABLE_HALF_LEN - CUSHION_WIDTH * 0.5, CUSHION_HEIGHT * 0.5, 0, cushionMat);
    addBox(CUSHION_WIDTH, CUSHION_HEIGHT, endCushionLen, TABLE_HALF_LEN + CUSHION_WIDTH * 0.5, CUSHION_HEIGHT * 0.5, 0, cushionMat);

    // Brass pocket plates & dark pocket wells
    const wellMat = new THREE.MeshBasicMaterial({ color: '#050505' });
    POCKETS.forEach((p) => {
      const r = p.isMiddle ? MIDDLE_POCKET_RADIUS : CORNER_POCKET_RADIUS;
      const well = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.96, r * 0.8, 0.08, 24), wellMat);
      well.position.set(p.x, -0.032, p.z);
      scene.add(well);

      const collar = new THREE.Mesh(
        new THREE.TorusGeometry(r * 1.12, 0.012, 10, 28),
        brassMat
      );
      collar.rotation.x = Math.PI / 2;
      collar.position.set(p.x, FRAME_HEIGHT - 0.01, p.z);
      scene.add(collar);
    });

    // Subtle inlaid sight dots along wooden frame rails
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const sx = i * (TABLE_LENGTH / 8);
      [-1, 1].forEach((side) => {
        const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.004, 12), brassMat);
        dot.position.set(sx, FRAME_HEIGHT - 0.008, side * (TABLE_HALF_WID + CUSHION_WIDTH + FRAME_WIDTH * 0.5));
        scene.add(dot);
      });
    }

    // Balls + contact shadows
    const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 28, 20);
    const shadowGeo = new THREE.CircleGeometry(BALL_RADIUS * 1.05, 18);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: '#000000',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });

    const ballMeshes = new Map<string, THREE.Mesh>();
    const shadowMeshes = new Map<string, THREE.Mesh>();

    const syncBallMeshes = (balls: BallState[]) => {
      balls.forEach((b) => {
        let mesh = ballMeshes.get(b.id);
        let shadow = shadowMeshes.get(b.id);
        if (!mesh) {
          const mat = new THREE.MeshPhysicalMaterial({
            color: BALL_HEX[b.color],
            roughness: b.color === 'black' ? 0.14 : 0.09,
            metalness: 0.04,
            clearcoat: 1.0,
            clearcoatRoughness: 0.06,
          });
          mesh = new THREE.Mesh(ballGeo, mat);
          mesh.castShadow = true;
          scene.add(mesh);
          ballMeshes.set(b.id, mesh);
        }
        if (!shadow) {
          shadow = new THREE.Mesh(shadowGeo, shadowMat);
          shadow.rotation.x = -Math.PI / 2;
          shadow.position.y = 0.0012;
          scene.add(shadow);
          shadowMeshes.set(b.id, shadow);
        }

        mesh.visible = !b.potted;
        shadow.visible = !b.potted;
        if (!b.potted) {
          mesh.position.set(b.x, b.y + BALL_RADIUS, b.z);
          shadow.position.set(b.x, 0.0015, b.z);
          const scale = Math.max(0.55, 1 - b.y * 1.8);
          shadow.scale.setScalar(scale);
        }
      });
    };

    // 3D Cue Stick (ash shaft, dark spliced butt, brass ferrule, chalked tip)
    const cueGroup = new THREE.Group();
    const cueLen = 1.46;
    const shaftGeo = new THREE.CylinderGeometry(0.0046, 0.0085, cueLen * 0.62, 16);
    const shaftMat = new THREE.MeshStandardMaterial({ color: '#e8cfa0', roughness: 0.35, metalness: 0.05 });
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.rotation.z = Math.PI / 2;
    shaft.position.x = -cueLen * 0.31;
    cueGroup.add(shaft);

    const buttGeo = new THREE.CylinderGeometry(0.0085, 0.0145, cueLen * 0.38, 16);
    const buttMat = new THREE.MeshStandardMaterial({ color: '#2e150c', roughness: 0.25, metalness: 0.1 });
    const butt = new THREE.Mesh(buttGeo, buttMat);
    butt.rotation.z = Math.PI / 2;
    butt.position.x = -cueLen * 0.62 - cueLen * 0.19;
    cueGroup.add(butt);

    const ferrule = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0046, 0.0048, 0.012, 14),
      brassMat
    );
    ferrule.rotation.z = Math.PI / 2;
    ferrule.position.x = -0.006;
    cueGroup.add(ferrule);

    const tip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0042, 0.0046, 0.006, 12),
      new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.9 })
    );
    tip.rotation.z = Math.PI / 2;
    tip.position.x = 0.001;
    cueGroup.add(tip);

    // Pivot wrapper for aimAngle (Y rotation) and cue elevation (Z rotation)
    const cuePivot = new THREE.Group();
    const cueElevPivot = new THREE.Group();
    cueElevPivot.add(cueGroup);
    cuePivot.add(cueElevPivot);
    scene.add(cuePivot);

    // Aiming Guidelines (curved cue path, ghost ball ring, object path, post-impact cue deflection)
    const makeLine = (color: string, opacity = 0.92) => {
      const geo = new THREE.BufferGeometry();
      const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
      return new THREE.Line(geo, mat);
    };
    const cueLine = makeLine('#fef9c3', 0.95);
    const objectLine = makeLine('#f8fafc', 0.9);
    const postCueLine = makeLine('#38bdf8', 0.72);
    scene.add(cueLine, objectLine, postCueLine);

    const ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(BALL_RADIUS * 0.88, BALL_RADIUS * 1.12, 28),
      new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ghostRing.rotation.x = -Math.PI / 2;
    ghostRing.visible = false;
    scene.add(ghostRing);

    const ghostSphere = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS * 0.98, 20, 14),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.16, wireframe: true })
    );
    ghostSphere.visible = false;
    scene.add(ghostSphere);

    // Camera smoothing state
    const camPos = new THREE.Vector3(-2.85, 1.35, 0);
    const camLook = new THREE.Vector3(0, 0.02, 0);
    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    // Pointer interaction (aim dragging + ball-in-hand raycast placement)
    const raycaster = new THREE.Raycaster();
    const tablePlaneMath = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    let draggingAim = false;
    let lastPointerX = 0;

    const getTablePoint = (clientX: number, clientY: number): THREE.Vector3 | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      const hit = new THREE.Vector3();
      return raycaster.ray.intersectPlane(tablePlaneMath, hit);
    };

    const onPointerDown = (e: PointerEvent) => {
      const { ballInHand: bih, freePlacement: fp, onPlaceCueBall: placeCb } = propsRef.current;
      if (bih || fp) {
        const pt = getTablePoint(e.clientX, e.clientY);
        if (pt && Math.abs(pt.x) < TABLE_HALF_LEN - 0.03 && Math.abs(pt.z) < TABLE_HALF_WID - 0.03) {
          placeCb(pt.x, pt.z);
          if (bih) return;
        }
      }
      draggingAim = true;
      lastPointerX = e.clientX;
      renderer.domElement.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!draggingAim) return;
      const dx = e.clientX - lastPointerX;
      lastPointerX = e.clientX;
      // Smooth, natural sensitivity (smaller on Player view for precision)
      const sens = propsRef.current.cameraMode === 'OVERHEAD' ? 0.0055 : 0.0042;
      propsRef.current.onAimDrag(dx * sens);
    };

    const onPointerUp = () => {
      draggingAim = false;
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerUp);

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    // Render loop
    let rafId = 0;
    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const balls = ballsRef.current;
      syncBallMeshes(balls);

      const { shotInput: sIn, prediction: pred, cameraMode: cMode, showCueAndGuides: showG, ballInHand: bih } =
        propsRef.current;
      const cue = balls.find((b) => b.color === 'cue');

      // Pulse D-zone highlight during ball-in-hand
      dHighlightMat.opacity = bih ? 0.42 + Math.sin(now * 0.006) * 0.2 : 0;

      // Update Cue Stick & Guidelines
      const strikeAnim = cueStrikeAnimRef.current;
      const cueVisible = Boolean(cue && !cue.potted && (showG || strikeAnim.active));
      cuePivot.visible = cueVisible;

      if (cue && cueVisible) {
        const dirX = Math.cos(sIn.aimAngle);
        const dirZ = Math.sin(sIn.aimAngle);
        const rightX = -dirZ;
        const rightZ = dirX;

        // Offset tip visually on cue ball face to match spinX/spinY!
        const tipOffRight = sIn.spinX * BALL_RADIUS * 0.55;
        const tipOffUp = sIn.spinY * BALL_RADIUS * 0.55;
        cuePivot.position.set(
          cue.x + rightX * tipOffRight,
          cue.y + BALL_RADIUS + tipOffUp,
          cue.z + rightZ * tipOffRight
        );
        cuePivot.rotation.y = -sIn.aimAngle;

        // Vertical elevation angle (tilts butt UP around tip)
        const elevRad = (sIn.elevationDeg * Math.PI) / 180;
        cueElevPivot.rotation.z = elevRad;

        // Pullback distance based on power or strike animation
        let pullback = BALL_RADIUS + 0.025 + sIn.power * 0.28;
        if (strikeAnim.active) {
          const t = (now - strikeAnim.startTime) / 160;
          if (t < 1) {
            pullback = BALL_RADIUS + 0.025 + (1 - t) * (0.08 + strikeAnim.power * 0.24) - t * 0.05;
          } else {
            strikeAnim.active = false;
          }
        }
        cueGroup.position.x = -pullback;
      }

      // Update Guidelines
      const showGuidesNow = showG && !strikeAnim.active && pred.cuePath.length > 1;
      cueLine.visible = showGuidesNow;
      objectLine.visible = showGuidesNow && pred.objectPath.length > 1;
      postCueLine.visible = showGuidesNow && pred.postCuePath.length > 1;
      ghostRing.visible = showGuidesNow && pred.impactPoint !== null;
      ghostSphere.visible = showGuidesNow && pred.impactPoint !== null;

      if (showGuidesNow) {
        const toVecs = (pts: { x: number; y: number; z: number }[]) =>
          pts.map((p) => new THREE.Vector3(p.x, p.y, p.z));
        cueLine.geometry.setFromPoints(toVecs(pred.cuePath));
        (cueLine.material as THREE.LineBasicMaterial).color.set(
          pred.isLegalFirstHit ? (sIn.elevationDeg > 5 ? '#38bdf8' : '#fef9c3') : '#ef4444'
        );

        if (pred.impactPoint) {
          ghostRing.position.set(pred.impactPoint.x, 0.004, pred.impactPoint.z);
          ghostSphere.position.set(pred.impactPoint.x, BALL_RADIUS, pred.impactPoint.z);
          (ghostRing.material as THREE.MeshBasicMaterial).color.set(
            pred.isLegalFirstHit ? '#f8fafc' : '#ef4444'
          );
        }
        if (pred.objectPath.length > 1) {
          objectLine.geometry.setFromPoints(toVecs(pred.objectPath));
        }
        if (pred.postCuePath.length > 1) {
          postCueLine.geometry.setFromPoints(toVecs(pred.postCuePath));
        }
      }

      // Smooth Camera Control
      if (cMode === 'OVERHEAD') {
        desiredPos.set(0, 4.15, 0.01);
        desiredLook.set(0, 0, 0);
      } else if (cMode === 'MASSE' && cue && !cue.potted) {
        const dirX = Math.cos(sIn.aimAngle);
        const dirZ = Math.sin(sIn.aimAngle);
        const sideX = -dirZ;
        const sideZ = dirX;
        desiredPos.set(cue.x - dirX * 0.62 + sideX * 0.58, 0.58 + (sIn.elevationDeg / 85) * 0.45, cue.z - dirZ * 0.62 + sideZ * 0.58);
        desiredLook.set(cue.x + dirX * 0.25, 0.06, cue.z + dirZ * 0.25);
      } else if (cue && !cue.potted) {
        // Player 3D view behind the cue ball (Snooker Stars live TV feel!)
        const dirX = Math.cos(sIn.aimAngle);
        const dirZ = Math.sin(sIn.aimAngle);
        const distBack = 1.18 + (sIn.elevationDeg > 30 ? 0.25 : 0);
        const height = 0.56 + (sIn.elevationDeg / 85) * 0.68;
        desiredPos.set(cue.x - dirX * distBack, height, cue.z - dirZ * distBack);
        desiredLook.set(cue.x + dirX * 1.1, 0.02, cue.z + dirZ * 1.1);
      } else {
        desiredPos.set(-2.9, 1.5, 0);
        desiredLook.set(0.3, 0, 0);
      }

      camPos.lerp(desiredPos, 0.085);
      camLook.lerp(desiredLook, 0.11);
      camera.position.copy(camPos);
      camera.lookAt(camLook);

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerUp);
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [ballsRef, cueStrikeAnimRef]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full touch-none"
      style={{ cursor: ballInHand || freePlacement ? 'crosshair' : 'grab' }}
    />
  );
};
