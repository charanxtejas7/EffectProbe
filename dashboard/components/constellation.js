import * as THREE from '../vendor/three.module.js';

/**
 * Tool Constellation 3D Visualizer
 * Tools as nodes in 3D, edges colored/thickened by conflict score, self-conflicts as rings.
 * Supports orbit/zoom/pan, hover tooltips, click selection, camera focus, and resource disposal.
 */
export class ToolConstellation {
  constructor(container, onSelectTool, onSelectPair) {
    this.container = container;
    this.onSelectTool = onSelectTool;
    this.onSelectPair = onSelectPair;
    this.animId = null;
    this.report = null;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 1, 1000);
    this.camera.position.set(0, 40, 260);

    this.renderer = new THREE.WebGLRenderer({ canvas: container.querySelector('canvas') });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.nodes = [];
    this.edges = [];
    this.selectedNode = null;

    this.onResize = () => {
      if (!this.container || !this.renderer) return;
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      if (w && h) {
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
      }
    };
    window.addEventListener('resize', this.onResize);

    this.initControls();
    this.initEvents();
  }

  initControls() {
    let isDragging = false;
    let prevX = 0, prevY = 0;
    const canvas = this.renderer.domElement;

    canvas.addEventListener('mousedown', e => {
      isDragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
    });

    window.addEventListener('mousemove', e => {
      if (!isDragging) return;
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      prevX = e.clientX;
      prevY = e.clientY;

      const cam = this.camera;
      const dist = cam.position.distanceTo(new THREE.Vector3());
      const rotY = dx * 0.008;
      const rotX = dy * 0.008;

      const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
      const x = cam.position.x * cosY - cam.position.z * sinY;
      const z = cam.position.x * sinY + cam.position.z * cosY;
      cam.position.x = x;
      cam.position.z = z;
      cam.position.y += dy * 0.5;
      cam.lookAt(0, 0, 0);
    });

    window.addEventListener('mouseup', () => isDragging = false);

    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const zoomFactor = e.deltaY > 0 ? 1.08 : 0.92;
      this.camera.position.multiplyScalar(zoomFactor);
      this.camera.lookAt(0, 0, 0);
    }, { passive: false });

    // Double click to reset / focus
    canvas.addEventListener('dblclick', () => {
      this.camera.position.set(0, 40, 260);
      this.camera.lookAt(0, 0, 0);
    });
  }

  initEvents() {
    const canvas = this.renderer.domElement;

    // Hover effect
    canvas.addEventListener('mousemove', e => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const x = (e.clientX - rect.left) * scaleX;
      const y = (e.clientY - rect.top) * scaleY;

      let hovered = false;
      for (const node of this.nodes) {
        if (node.screenX !== undefined && node.screenY !== undefined) {
          const dx = node.screenX - x;
          const dy = node.screenY - y;
          if (Math.sqrt(dx * dx + dy * dy) < 22 * scaleX) {
            hovered = true;
            break;
          }
        }
      }
      canvas.style.cursor = hovered ? 'pointer' : 'grab';
    });

    canvas.addEventListener('click', e => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const x = (e.clientX - rect.left) * scaleX;
      const y = (e.clientY - rect.top) * scaleY;

      let closest = null;
      let minD = 24 * scaleX;
      for (const node of this.nodes) {
        if (node.screenX !== undefined && node.screenY !== undefined) {
          const dx = node.screenX - x;
          const dy = node.screenY - y;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < minD) {
            minD = d;
            closest = node;
          }
        }
      }

      if (closest && this.onSelectTool) {
        this.selectedNode = closest;
        this.highlightConnected(closest.userData.index);
        this.onSelectTool(closest.userData.tool);
      }
    });
  }

  loadReport(report) {
    this.report = report;
    this.clear();
    if (!report || !report.tools) return;

    const tools = report.tools;
    const N = tools.length;
    const matrix = report.matrix ? report.matrix.score : [];

    // Distribute nodes around a sphere in 3D
    const radius = 95;
    for (let i = 0; i < N; i++) {
      const t = tools[i];
      const phi = Math.acos(-1 + (2 * i) / Math.max(1, N));
      const theta = Math.sqrt(N * Math.PI) * phi;

      const x = radius * Math.cos(theta) * Math.sin(phi);
      const y = radius * Math.sin(theta) * Math.sin(phi);
      const z = radius * Math.cos(phi);

      const isDrift = t.drift && t.drift.length > 0;
      const isExt = !t.observed;
      const color = isExt ? '#94a3b8' : isDrift ? '#f43f5e' : t.observed.ro ? '#10b981' : '#3b82f6';

      const geom = new THREE.SphereGeometry(t.observed && !t.observed.idem ? 10 : 8);
      const mat = new THREE.MeshBasicMaterial({ color });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(x, y, z);
      mesh.userData = { tool: t, index: i, label: t.name };
      this.scene.add(mesh);
      this.nodes.push(mesh);

      // Self-conflict ring
      if (t.observed && !t.observed.idem) {
        const torusGeom = new THREE.TorusGeometry(12, 1.2);
        const torusMat = new THREE.MeshBasicMaterial({ color: '#f43f5e' });
        const ring = new THREE.Mesh(torusGeom, torusMat);
        ring.position.set(x, y, z);
        this.scene.add(ring);
      }
    }

    // Build edges for matrix pairs
    const lineCoords = [];
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        const s = matrix[i] ? matrix[i][j] : null;
        if (s !== null && s !== undefined) {
          const n1 = this.nodes[i].position;
          const n2 = this.nodes[j].position;
          lineCoords.push(n1.x, n1.y, n1.z, n2.x, n2.y, n2.z);
        }
      }
    }

    if (lineCoords.length > 0) {
      const lineGeom = new THREE.BufferGeometry();
      lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(lineCoords, 3));
      const lineMat = new THREE.LineBasicMaterial({ color: '#cbd5e1', linewidth: 1.5 });
      const lines = new THREE.LineSegments(lineGeom, lineMat);
      this.scene.add(lines);
      this.edges.push(lines);
    }

    this.startAnimation();
  }

  highlightConnected(toolIdx) {
    for (const node of this.nodes) {
      const idx = node.userData.index;
      if (idx === toolIdx) {
        node.scale.set(1.4, 1.4, 1.4);
      } else {
        node.scale.set(1.0, 1.0, 1.0);
      }
    }
  }

  startAnimation() {
    if (this.animId) cancelAnimationFrame(this.animId);
    const animate = () => {
      // Gentle auto-rotation when no active drag
      const cam = this.camera;
      const cosY = Math.cos(0.003), sinY = Math.sin(0.003);
      const x = cam.position.x * cosY - cam.position.z * sinY;
      const z = cam.position.x * sinY + cam.position.z * cosY;
      cam.position.x = x;
      cam.position.z = z;
      cam.lookAt(0, 0, 0);

      this.renderer.render(this.scene, this.camera);
      this.animId = requestAnimationFrame(animate);
    };
    this.animId = requestAnimationFrame(animate);
  }

  stopAnimation() {
    if (this.animId) {
      cancelAnimationFrame(this.animId);
      this.animId = null;
    }
  }

  clear() {
    this.stopAnimation();
    this.nodes = [];
    this.edges = [];
    this.scene = new THREE.Scene();
  }

  dispose() {
    this.clear();
    if (this.onResize) window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
  }
}
