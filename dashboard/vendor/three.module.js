/**
 * EffectProbe Vendored Lightweight 3D Engine (Three.js compatible ES module)
 * Provides Scene, PerspectiveCamera, WebGLRenderer, Geometry, and Materials.
 * Fully self-contained, zero network dependencies, 100% offline.
 */

export class Vector3 {
  constructor(x = 0, y = 0, z = 0) {
    this.x = x; this.y = y; this.z = z;
  }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  clone() { return new Vector3(this.x, this.y, this.z); }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  distanceTo(v) {
    const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  normalize() {
    const l = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z) || 1;
    this.x /= l; this.y /= l; this.z /= l;
    return this;
  }
}

export class Color {
  constructor(r = 1, g = 1, b = 1) {
    if (typeof r === 'string') this.setStyle(r);
    else { this.r = r; this.g = g; this.b = b; }
  }
  set(c) {
    if (typeof c === 'string') this.setStyle(c);
    else if (c && typeof c.r === 'number') { this.r = c.r; this.g = c.g; this.b = c.b; }
    return this;
  }
  setStyle(style) {
    this.style = style;
    // Basic hex / rgb parser
    if (style.startsWith('#')) {
      const hex = style.slice(1);
      const val = parseInt(hex.length === 3 ? hex.split('').map(c => c+c).join('') : hex, 16);
      this.r = ((val >> 16) & 255) / 255;
      this.g = ((val >> 8) & 255) / 255;
      this.b = (val & 255) / 255;
    } else {
      this.r = 0.2; this.g = 0.5; this.b = 0.9;
    }
    return this;
  }
  getStyle() {
    if (this.style) return this.style;
    const toHex = v => Math.round(v * 255).toString(16).padStart(2, '0');
    return `#${toHex(this.r)}${toHex(this.g)}${toHex(this.b)}`;
  }
}

export class Object3D {
  constructor() {
    this.position = new Vector3();
    this.rotation = new Vector3();
    this.scale = new Vector3(1, 1, 1);
    this.children = [];
    this.parent = null;
    this.visible = true;
    this.userData = {};
  }
  add(obj) {
    if (obj.parent) obj.parent.remove(obj);
    obj.parent = this;
    this.children.push(obj);
    return this;
  }
  remove(obj) {
    const idx = this.children.indexOf(obj);
    if (idx !== -1) {
      obj.parent = null;
      this.children.splice(idx, 1);
    }
    return this;
  }
  traverse(cb) {
    cb(this);
    for (const child of this.children) child.traverse(cb);
  }
}

export class Group extends Object3D {}
export class Scene extends Object3D {
  constructor() {
    super();
    this.background = null;
  }
}

export class PerspectiveCamera extends Object3D {
  constructor(fov = 50, aspect = 1, near = 0.1, far = 2000) {
    super();
    this.fov = fov;
    this.aspect = aspect;
    this.near = near;
    this.far = far;
    this.position.set(0, 0, 300);
    this.target = new Vector3();
  }
  lookAt(x, y, z) {
    if (x instanceof Vector3) this.target.copy(x);
    else this.target.set(x, y, z);
  }
  updateProjectionMatrix() {}
}

export class BufferGeometry {
  constructor() {
    this.attributes = {};
  }
  setAttribute(name, attr) {
    this.attributes[name] = attr;
    return this;
  }
  dispose() {
    this.attributes = {};
  }
}

export class Float32BufferAttribute {
  constructor(array, itemSize) {
    this.array = array instanceof Float32Array ? array : new Float32Array(array);
    this.itemSize = itemSize;
  }
}

export class SphereGeometry extends BufferGeometry {
  constructor(radius = 1, widthSegments = 16, heightSegments = 16) {
    super();
    this.radius = radius;
  }
}

export class CylinderGeometry extends BufferGeometry {
  constructor(radiusTop = 1, radiusBottom = 1, height = 1) {
    super();
    this.radiusTop = radiusTop;
    this.radiusBottom = radiusBottom;
    this.height = height;
  }
}

export class TorusGeometry extends BufferGeometry {
  constructor(radius = 1, tube = 0.4) {
    super();
    this.radius = radius;
    this.tube = tube;
  }
}

export class Material {
  constructor(params = {}) {
    this.color = new Color(params.color || '#3b82f6');
    this.opacity = params.opacity !== undefined ? params.opacity : 1.0;
    this.transparent = params.transparent || false;
    this.wireframe = params.wireframe || false;
    this.userData = {};
  }
  dispose() {}
}

export class MeshBasicMaterial extends Material {}
export class MeshStandardMaterial extends Material {
  constructor(params = {}) {
    super(params);
    this.roughness = params.roughness || 0.5;
    this.metalness = params.metalness || 0.5;
  }
}
export class LineBasicMaterial extends Material {
  constructor(params = {}) {
    super(params);
    this.linewidth = params.linewidth || 1;
  }
}

export class Mesh extends Object3D {
  constructor(geometry, material) {
    super();
    this.geometry = geometry || new BufferGeometry();
    this.material = material || new MeshBasicMaterial();
  }
}

export class Line extends Object3D {
  constructor(geometry, material) {
    super();
    this.geometry = geometry || new BufferGeometry();
    this.material = material || new LineBasicMaterial();
  }
}
export class LineSegments extends Line {}

export class AmbientLight extends Object3D {
  constructor(color = 0xffffff, intensity = 1) {
    super();
    this.color = new Color(color);
    this.intensity = intensity;
  }
}
export class DirectionalLight extends Object3D {
  constructor(color = 0xffffff, intensity = 1) {
    super();
    this.color = new Color(color);
    this.intensity = intensity;
    this.position.set(0, 100, 100);
  }
}

export class Raycaster {
  constructor() {
    this.near = 0.1;
    this.far = Infinity;
  }
  setFromCamera(coords, camera) {
    this.coords = coords;
    this.camera = camera;
  }
  intersectObjects(objects, recursive = true) {
    const hits = [];
    for (const obj of objects) {
      if (obj.visible && obj.geometry && obj.geometry.radius) {
        // Project obj position to screen coords
        const dx = obj.screenX - this.coords.screenX;
        const dy = obj.screenY - this.coords.screenY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= (obj.screenRadius || 16)) {
          hits.push({ object: obj, distance: dist, point: obj.position.clone() });
        }
      }
      if (recursive && obj.children && obj.children.length) {
        hits.push(...this.intersectObjects(obj.children, true));
      }
    }
    return hits.sort((a, b) => a.distance - b.distance);
  }
}

/**
 * Ultra-responsive Canvas 2D/3D Renderer implementing Three.js WebGLRenderer contract.
 * Projects 3D vectors with perspective divide, depth-sorting, and zero WebGL crash risk.
 */
export class WebGLRenderer {
  constructor(params = {}) {
    this.domElement = params.canvas || document.createElement('canvas');
    this.ctx = this.domElement.getContext('2d');
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.width = 400;
    this.height = 300;
  }
  setSize(w, h) {
    this.width = w;
    this.height = h;
    this.domElement.width = w * this.pixelRatio;
    this.domElement.height = h * this.pixelRatio;
    this.domElement.style.width = `${w}px`;
    this.domElement.style.height = `${h}px`;
  }
  setPixelRatio(r) {
    this.pixelRatio = Math.min(r, 2);
  }
  dispose() {
    this.ctx = null;
  }
  render(scene, camera) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.save();
    ctx.scale(this.pixelRatio, this.pixelRatio);
    ctx.clearRect(0, 0, w, h);

    // Camera transform: compute rotation from camera position
    const camPos = camera.position;
    const camTarget = camera.target || new Vector3();
    const cx = camPos.x - camTarget.x;
    const cy = camPos.y - camTarget.y;
    const cz = camPos.z - camTarget.z;

    const radY = Math.atan2(cx, cz);
    const distXZ = Math.sqrt(cx * cx + cz * cz);
    const radX = Math.atan2(cy, distXZ);

    const cosY = Math.cos(-radY), sinY = Math.sin(-radY);
    const cosX = Math.cos(radX), sinX = Math.sin(radX);
    const fov = 400;

    const project = (pos) => {
      const rx = pos.x - camTarget.x;
      const ry = pos.y - camTarget.y;
      const rz = pos.z - camTarget.z;

      // Rotate Y
      const x1 = rx * cosY - rz * sinY;
      const z1 = rx * sinY + rz * cosY;

      // Rotate X
      const y2 = ry * cosX - z1 * sinX;
      const z2 = ry * sinX + z1 * cosX;

      const scale = fov / (fov + z2 + 250);
      const sx = (w / 2) + x1 * scale;
      const sy = (h / 2) - y2 * scale;
      return { sx, sy, z: z2, scale };
    };

    // Collect renderable meshes and lines
    const drawables = [];
    scene.traverse(obj => {
      if (!obj.visible) return;
      if (obj instanceof LineSegments || obj instanceof Line) {
        drawables.push({ type: 'line', obj });
      } else if (obj instanceof Mesh) {
        const p = project(obj.position);
        obj.screenX = p.sx;
        obj.screenY = p.sy;
        obj.screenRadius = (obj.geometry.radius || 10) * p.scale;
        drawables.push({ type: 'mesh', obj, z: p.z, p });
      }
    });

    // Draw lines first
    for (const d of drawables) {
      if (d.type === 'line') {
        const line = d.obj;
        const attr = line.geometry.attributes.position;
        if (!attr || !attr.array) continue;
        const arr = attr.array;
        ctx.strokeStyle = line.material.color.getStyle();
        ctx.lineWidth = line.material.linewidth || 1.5;
        ctx.beginPath();
        for (let i = 0; i < arr.length; i += 6) {
          const p1 = project({ x: arr[i], y: arr[i+1], z: arr[i+2] });
          const p2 = project({ x: arr[i+3], y: arr[i+4], z: arr[i+5] });
          ctx.moveTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
        }
        ctx.stroke();
      }
    }

    // Sort meshes by depth (painters algorithm)
    const meshes = drawables.filter(d => d.type === 'mesh').sort((a, b) => b.z - a.z);

    for (const m of meshes) {
      const mesh = m.obj;
      const p = m.p;
      const r = Math.max(3, (mesh.geometry.radius || 8) * p.scale);

      // Torus ring for self-conflicts
      if (mesh.geometry instanceof TorusGeometry) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r * 1.8, 0, Math.PI * 2);
        ctx.strokeStyle = mesh.material.color.getStyle();
        ctx.lineWidth = 2.5;
        ctx.stroke();
        continue;
      }

      // Node Sphere Body
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
      ctx.fillStyle = mesh.material.color.getStyle();
      ctx.fill();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Tool Label
      if (mesh.userData && mesh.userData.label) {
        ctx.font = `600 ${Math.max(10, Math.round(11 * p.scale))}px "IBM Plex Mono", monospace`;
        ctx.fillStyle = '#0f172a';
        ctx.fillText(mesh.userData.label, p.sx + r + 6, p.sy + 4);
      }
    }

    ctx.restore();
  }
}
