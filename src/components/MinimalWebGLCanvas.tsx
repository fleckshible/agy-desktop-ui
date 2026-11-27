import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  getActiveSession,
  useTelemetryStore,
  type AgentState,
} from '../store/useTelemetryStore';

interface StateMotion {
  wireOpacity: number;
  terrainOpacity: number;
  rotSpeed: number;
  waveSpeed: number;
  ringOpacity: number;
}

const STATE_MOTION: Record<AgentState, StateMotion> = {
  IDLE: {
    wireOpacity: 0.14,
    terrainOpacity: 0.085,
    rotSpeed: 0.12,
    waveSpeed: 0.35,
    ringOpacity: 0.12,
  },
  THINKING: {
    wireOpacity: 0.24,
    terrainOpacity: 0.13,
    rotSpeed: 0.28,
    waveSpeed: 0.72,
    ringOpacity: 0.2,
  },
  TOOL_ACTIVE: {
    wireOpacity: 0.28,
    terrainOpacity: 0.14,
    rotSpeed: 0.34,
    waveSpeed: 0.85,
    ringOpacity: 0.24,
  },
  APPROVAL_GATE: {
    wireOpacity: 0.22,
    terrainOpacity: 0.11,
    rotSpeed: 0.16,
    waveSpeed: 0.45,
    ringOpacity: 0.32,
  },
};

export function MinimalWebGLCanvas() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'low-power',
        alpha: false,
      });
    } catch {
      // Gracefully degrade to solid #0E0E0F canvas on GPU/VM failure
      return;
    }

    const width = window.innerWidth;
    const height = window.innerHeight;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0E0E0F');
    scene.fog = new THREE.FogExp2('#0E0E0F', 0.04);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 80);
    camera.position.set(0, 1.4, 11.5);

    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    renderer.setClearColor(0x0e0e0f, 1);
    container.appendChild(renderer.domElement);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xe3e3e3, 0.85);
    dirLight.position.set(6, 10, 7);
    scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight(0x9aa0a6, 0.4);
    rimLight.position.set(-8, -3, -6);
    scene.add(rimLight);

    // 1. Slow-undulating dark matte low-poly terrain plane + monochrome wireframe
    const terrainGeo = new THREE.PlaneGeometry(46, 36, 36, 28);
    terrainGeo.rotateX(-Math.PI / 2);

    const terrainPos = terrainGeo.attributes.position as THREE.BufferAttribute;
    const baseTerrainY = new Float32Array(terrainPos.count);
    for (let i = 0; i < terrainPos.count; i++) {
      const x = terrainPos.getX(i);
      const z = terrainPos.getZ(i);
      const h =
        Math.sin(x * 0.22) * Math.cos(z * 0.24) * 0.85 +
        Math.sin((x + z) * 0.14) * 0.45;
      baseTerrainY[i] = h;
      terrainPos.setY(i, h);
    }
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0x131315,
      roughness: 0.92,
      metalness: 0.08,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.position.set(0, -3.6, -4.5);
    scene.add(terrainMesh);

    const terrainWireMat = new THREE.MeshBasicMaterial({
      color: 0x9aa0a6,
      wireframe: true,
      transparent: true,
      opacity: STATE_MOTION.IDLE.terrainOpacity,
    });
    const terrainWireMesh = new THREE.Mesh(terrainGeo, terrainWireMat);
    terrainWireMesh.position.copy(terrainMesh.position);
    terrainWireMesh.position.y += 0.012;
    scene.add(terrainWireMesh);

    // 2. Minimalist floating low-poly geometric centerpiece
    const centerpieceGroup = new THREE.Group();
    centerpieceGroup.position.set(0, 0.45, -1.2);
    scene.add(centerpieceGroup);

    const coreGeo = new THREE.IcosahedronGeometry(1.75, 1);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x161618,
      roughness: 0.84,
      metalness: 0.14,
      flatShading: true,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    centerpieceGroup.add(coreMesh);

    const cageGeo = new THREE.IcosahedronGeometry(2.02, 1);
    const cageEdgesGeo = new THREE.EdgesGeometry(cageGeo);
    const cageMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: STATE_MOTION.IDLE.wireOpacity,
    });
    const cageLines = new THREE.LineSegments(cageEdgesGeo, cageMat);
    centerpieceGroup.add(cageLines);

    const ringGeo1 = new THREE.RingGeometry(2.85, 2.875, 96);
    const ringMat1 = new THREE.MeshBasicMaterial({
      color: 0xe3e3e3,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: STATE_MOTION.IDLE.ringOpacity,
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.set(Math.PI * 0.36, 0.25, 0);
    centerpieceGroup.add(ring1);

    const ringGeo2 = new THREE.RingGeometry(3.45, 3.47, 96);
    const ringMat2 = new THREE.MeshBasicMaterial({
      color: 0x9aa0a6,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: STATE_MOTION.IDLE.ringOpacity * 0.75,
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.set(-Math.PI * 0.28, -0.42, 0.3);
    centerpieceGroup.add(ring2);

    // 3. Sparse, slow-drifting fine dust motes
    const moteCount = 260;
    const motePositions = new Float32Array(moteCount * 3);
    const moteSpeeds = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      motePositions[i * 3] = (Math.random() - 0.5) * 28;
      motePositions[i * 3 + 1] = (Math.random() - 0.5) * 14;
      motePositions[i * 3 + 2] = (Math.random() - 0.5) * 20 - 2;
      moteSpeeds[i] = 0.06 + Math.random() * 0.14;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xe3e3e3,
      size: 0.045,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    let currentAgentState: AgentState = getActiveSession(
      useTelemetryStore.getState()
    ).agentState;
    let anyStreaming = useTelemetryStore
      .getState()
      .sessions.some(
        (s) => s.agentState === 'THINKING' || s.agentState === 'TOOL_ACTIVE'
      );

    const unsubscribe = useTelemetryStore.subscribe((state) => {
      currentAgentState = getActiveSession(state).agentState;
      anyStreaming = state.sessions.some(
        (s) => s.agentState === 'THINKING' || s.agentState === 'TOOL_ACTIVE'
      );
    });

    const pointerTarget = { x: 0, y: 0 };
    const pointerCurrent = { x: 0, y: 0 };

    const handleMouseMove = (e: MouseEvent) => {
      pointerTarget.x = (e.clientX / window.innerWidth - 0.5) * 2;
      pointerTarget.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('mousemove', handleMouseMove, { passive: true });

    let resizeTimer: number | null = null;
    const handleResize = () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        const w = window.innerWidth;
        const h = window.innerHeight;
        const pr = Math.min(window.devicePixelRatio || 1, 2);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(pr);
        renderer.setSize(w, h);
      }, 150);
    };
    window.addEventListener('resize', handleResize);

    let curWireOp = STATE_MOTION.IDLE.wireOpacity;
    let curTerrainOp = STATE_MOTION.IDLE.terrainOpacity;
    let curRotSpeed = STATE_MOTION.IDLE.rotSpeed;
    let curWaveSpeed = STATE_MOTION.IDLE.waveSpeed;
    let curRingOp = STATE_MOTION.IDLE.ringOpacity;

    const clock = new THREE.Clock();
    let elapsed = 0;
    let wavePhase = 0;
    let rafId = 0;
    let lastRenderTime = 0;
    let isDisposed = false;
    let isWindowBlurred = false;
    let isContextLost = false;

    const shouldPause = () =>
      isDisposed || document.hidden || isWindowBlurred || isContextLost;

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const startLoop = () => {
      if (shouldPause() || rafId) return;
      clock.getDelta();
      rafId = window.requestAnimationFrame(animate);
    };

    const animate = (now: number) => {
      if (shouldPause()) {
        rafId = 0;
        return;
      }

      rafId = window.requestAnimationFrame(animate);

      // Cap at 30 FPS while any chat is actively streaming tokens
      if (anyStreaming && now - lastRenderTime < 33) {
        return;
      }
      lastRenderTime = now;

      const dt = Math.min(clock.getDelta(), 0.05);
      elapsed += dt;

      const target = STATE_MOTION[currentAgentState];
      const lerpK = 1 - Math.exp(-dt * 2.5);

      curWireOp += (target.wireOpacity - curWireOp) * lerpK;
      curTerrainOp += (target.terrainOpacity - curTerrainOp) * lerpK;
      curRotSpeed += (target.rotSpeed - curRotSpeed) * lerpK;
      curWaveSpeed += (target.waveSpeed - curWaveSpeed) * lerpK;
      curRingOp += (target.ringOpacity - curRingOp) * lerpK;

      wavePhase += dt * curWaveSpeed;

      const gateBreath =
        currentAgentState === 'APPROVAL_GATE'
          ? Math.sin(elapsed * 3.0) * 0.08
          : 0;

      cageMat.opacity = Math.max(0.05, curWireOp + gateBreath);
      terrainWireMat.opacity = curTerrainOp;
      ringMat1.opacity = Math.max(0.04, curRingOp + gateBreath * 0.6);
      ringMat2.opacity = Math.max(0.03, curRingOp * 0.72);

      for (let i = 0; i < terrainPos.count; i++) {
        const x = terrainPos.getX(i);
        const z = terrainPos.getZ(i);
        const ripple =
          Math.sin(x * 0.28 + wavePhase) *
          Math.cos(z * 0.22 + wavePhase * 0.7) *
          0.28;
        terrainPos.setY(i, baseTerrainY[i] + ripple);
      }
      terrainPos.needsUpdate = true;

      centerpieceGroup.rotation.y += dt * curRotSpeed;
      centerpieceGroup.rotation.x = Math.sin(elapsed * 0.22) * 0.14;
      centerpieceGroup.position.y = 0.45 + Math.sin(elapsed * 0.45) * 0.16;

      ring1.rotation.z += dt * curRotSpeed * 0.55;
      ring2.rotation.z -= dt * curRotSpeed * 0.4;

      const mPos = moteGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < moteCount; i++) {
        let y = mPos.getY(i) + dt * moteSpeeds[i];
        if (y > 7) y = -7;
        mPos.setY(i, y);
      }
      mPos.needsUpdate = true;

      const camLerp = 1 - Math.exp(-dt * 3.0);
      pointerCurrent.x += (pointerTarget.x - pointerCurrent.x) * camLerp;
      pointerCurrent.y += (pointerTarget.y - pointerCurrent.y) * camLerp;

      camera.position.x = pointerCurrent.x * 1.35 + Math.sin(elapsed * 0.12) * 0.25;
      camera.position.y = 1.4 - pointerCurrent.y * 0.75 + Math.cos(elapsed * 0.1) * 0.12;
      camera.lookAt(0, 0.1, -1.5);

      renderer.render(scene, camera);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };
    const handleBlur = () => {
      isWindowBlurred = true;
      stopLoop();
    };
    const handleFocus = () => {
      isWindowBlurred = false;
      startLoop();
    };
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
      stopLoop();
    };
    const handleContextRestored = () => {
      isContextLost = false;
      startLoop();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    startLoop();

    return () => {
      isDisposed = true;
      stopLoop();
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      unsubscribe();
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('resize', handleResize);

      scene.remove(
        terrainMesh,
        terrainWireMesh,
        centerpieceGroup,
        motes,
        ambientLight,
        dirLight,
        rimLight
      );

      terrainGeo.dispose();
      terrainMat.dispose();
      terrainWireMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      cageGeo.dispose();
      cageEdgesGeo.dispose();
      cageMat.dispose();
      ringGeo1.dispose();
      ringMat1.dispose();
      ringGeo2.dispose();
      ringMat2.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      renderer.dispose();

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={containerRef} className="minimal-webgl-canvas" aria-hidden="true" />;
}
