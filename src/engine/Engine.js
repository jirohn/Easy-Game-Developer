// Renderizador compartido por los editores (una vista activa a la vez)
import * as THREE from 'three';
import { getGraphics, onGraphicsChange, applyRenderer, applyScene, PostFX, FpsMeter, AutoQuality } from './Graphics.js';
import { cullScene } from './Culling.js';
import { getEditorRender, setEditorRender, applyRenderMode, renderModeBar } from './EditorRender.js';
import { GRASS_UNIFORMS } from './GrassSystem.js';

export class Engine {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    applyRenderer(this.renderer);
    this.post = new PostFX(this.renderer);
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this._ctxLost = true; });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => { this._ctxLost = false; this.resize(); });
    container.appendChild(this.renderer.domElement);
    this.fps = new FpsMeter(container);
    // si el editor va lento, baja la calidad solo
    this.autoQ = new AutoQuality((q) => this.onAutoQuality?.(q));
    onGraphicsChange((g) => {
      applyRenderer(this.renderer, g);
      if (this.renderer.userData?.tmChanged && this.view?.scene) { this.view.scene.userData.tmChanged = true; this.renderer.userData.tmChanged = false; }
      this.resize();
      if (this.view?.scene) applyScene(this.view.scene, this.view.camera, g);
    });
    // modo de vista del editor de mapas / escena (final, texturas, plano, alambre)
    this.renderMode = getEditorRender();
    this.modeBar = renderModeBar(container, (m) => this.setRenderMode(m));
    this.modeBar.style.display = 'none';
    this.view = null;
    this.paused = false;
    this.clock = new THREE.Clock();
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  get canvas() { return this.renderer.domElement; }

  setRenderMode(m) {
    const prev = this.renderMode;
    this.renderMode = m;
    setEditorRender(m); this.modeBar?.redraw?.();
    if (this.view?.scene) this._applyMode(true);
    if ((prev === 'final') !== (m === 'final')) this._shadows();
  }

  // sombras solo en «Final»
  _shadows() {
    const on = !this.view?.renderModes || this.renderMode === 'final';
    this.view?.scene?.traverse((o) => { if (o.isDirectionalLight && o.userData.egdShadow === undefined) o.userData.egdShadow = o.castShadow; if (o.isDirectionalLight) o.castShadow = on && o.userData.egdShadow; });
  }

  _applyMode(force = false) {
    const now = performance.now();
    if (!force && now - (this._modeT || 0) < 400) return;
    this._modeT = now;
    applyRenderMode(this.view.scene, this.view.renderModes ? this.renderMode : 'final');
  }

  setView(view) {
    if (this.view?.scene && this.view !== view) applyRenderMode(this.view.scene, 'final');
    this.view = view;
    this.modeBar.style.display = view?.renderModes ? '' : 'none';
    if (view?.scene) { this._applyMode(true); this._shadows(); }
    this.resize();
    if (view?.scene) applyScene(view.scene, view.camera);
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    applyRenderer(this.renderer, getGraphics(), w, h);
    this.renderer.setSize(w, h, false);
    this.post?.setSize();
    if (this.view?.camera) {
      this.view.camera.aspect = w / h;
      this.view.camera.updateProjectionMatrix();
    }
  }

  // Coordenadas normalizadas (-1..1) del ratón sobre el lienzo
  pointer(e) {
    const r = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  tick() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.paused || !this.view || this._ctxLost) return;
    GRASS_UNIFORMS.time.value = performance.now() / 1000;
    this.view.update?.(dt);
    // en el editor se ven todos los objetos; el césped y la vida marina sí respetan su distancia
    cullScene(this.view.scene, this.view.camera, { objects: false });
    if (this.view.renderModes && this.renderMode !== 'final') {
      // vista rápida: sin posprocesado
      this._applyMode();
      this.renderer.render(this.view.scene, this.view.camera);
    } else {
      if (this.view.renderModes) this._applyMode();
      this.post.render(this.view.scene, this.view.camera);
    }
    this.fps.tick(getGraphics().showFps);
    this.autoQ.tick();
  }
}
