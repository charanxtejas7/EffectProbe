/**
 * EffectProbe Main Application ES Module
 * Manages view routing (#probe, #results, #compare, #replay, #export),
 * token-authenticated API client, command palette (Cmd+K), and component orchestration.
 */

import { ToolConstellation } from './components/constellation.js';
import { CommutativityMatrix } from './components/matrix.js';
import { ProbeRunner } from './components/probe-runner.js';
import { Inspector } from './components/inspector.js';
import { InterleavingReplay } from './components/replay.js';
import { RunComparison } from './components/compare.js';
import { ConcurrencySimulator } from './components/simulator.js';
import { ContractExporter } from './components/export.js';

class ApiClient {
  constructor() {
    const meta = document.querySelector('meta[name="ep-token"]');
    this.token = meta ? meta.getAttribute('content') : '';
  }

  async get(url) {
    const headers = {};
    if (this.token) headers['X-EP-Token'] = this.token;
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    return res.json();
  }

  async post(url, body) {
    const headers = {
      'Content-Type': 'application/json'
    };
    if (this.token) headers['X-EP-Token'] = this.token;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      let msg = res.statusText;
      try {
        const errJson = await res.json();
        if (errJson && errJson.error) msg = errJson.error;
      } catch (e) {}
      throw new Error(`HTTP ${res.status}: ${msg}`);
    }
    return res.json();
  }
}

class DashboardApp {
  constructor() {
    this.api = new ApiClient();
    this.report = null;
    this.currentView = 'results';
    this.viewMode3D = true;
    this.colorBlind = false;

    this.initDOMElements();
    this.initComponents();
    this.initRouter();
    this.initCommandPalette();
    this.initFileDrop();
    this.checkServer();
    this.loadInitialReport();
  }

  initDOMElements() {
    this.el = {
      railItems: document.querySelectorAll('.rail-item'),
      srvIndicator: document.getElementById('srv-indicator'),
      viewTitle: document.getElementById('current-view-title'),
      workspaceContent: document.getElementById('workspace-view'),
      inspectorDrawer: document.getElementById('inspector-drawer'),
      cmdModal: document.getElementById('cmd-modal'),
      cmdInput: document.getElementById('cmd-input'),
      cmdResults: document.getElementById('cmd-results'),
      dropOverlay: document.getElementById('file-drop-overlay')
    };
  }

  initComponents() {
    // Right Inspector
    this.inspector = new Inspector(this.el.inspectorDrawer, tool => {
      // Called when tool sample arguments are saved
      console.log('Tool args updated:', tool.name);
    });

    // Sub-components will be mounted dynamically based on active view
  }

  async checkServer() {
    try {
      await this.api.get('/api/ping');
      this.el.srvIndicator.classList.remove('offline');
      this.el.srvIndicator.title = 'Local engine online (127.0.0.1)';
    } catch (e) {
      this.el.srvIndicator.classList.add('offline');
      this.el.srvIndicator.title = 'Offline mode (server unreachable)';
    }
  }

  async loadInitialReport() {
    try {
      const rep = await this.api.get('/api/report');
      this.setReport(rep);
    } catch (e) {
      // Fallback sample data if no report yet
      const sample = {
        version: 1,
        samples: 12,
        tools: [
          { name: "read_file", declared: { ro: 1, des: 0, idem: 1 }, observed: { ro: true, des: false, idem: true, rev: null }, drift: [], samples: [{ path: "a.txt" }] },
          { name: "write_file", declared: { ro: 0, des: 0, idem: 1 }, observed: { ro: false, des: true, idem: true, rev: false }, drift: ["claims non-destructive but destroys existing data"], samples: [{ path: "a.txt", text: "v2" }] },
          { name: "delete_file", declared: { ro: 0, des: 1, idem: 1 }, observed: { ro: false, des: true, idem: true, rev: false }, drift: [], samples: [{ path: "a.txt" }] },
          { name: "append_log", declared: { ro: 0, des: 0, idem: 1 }, observed: { ro: false, des: false, idem: false, rev: false }, drift: ["claims idempotent but repeating it changes state again", "changes state with no way to undo"], samples: [{ line: "log" }] },
          { name: "db_select", declared: { ro: 1, des: 0, idem: 1 }, observed: { ro: true, des: false, idem: true, rev: null }, drift: [], samples: [{}] },
          { name: "db_update_balance", declared: { ro: 0, des: 0, idem: 1 }, observed: { ro: false, des: false, idem: false, rev: true }, drift: ["claims idempotent but repeating it changes state again"], samples: [{ delta: 50 }] }
        ],
        matrix: {
          score: [
            [0.0, 0.5, 0.25, 0.0, 0.0, 0.0],
            [0.5, 0.0, 0.5, 0.0, 0.0, 0.0],
            [0.25, 0.5, 0.25, 0.0, 0.0, 0.0],
            [0.0, 0.0, 0.0, 0.5, 0.0, 0.0],
            [0.0, 0.0, 0.0, 0.0, 0.0, 1.0],
            [0.0, 0.0, 0.0, 0.0, 1.0, 0.0]
          ],
          n: [
            [4, 4, 4, 4, 2, 4],
            [4, 4, 4, 4, 2, 4],
            [4, 4, 4, 4, 2, 4],
            [4, 4, 4, 4, 2, 4],
            [2, 2, 2, 2, 1, 2],
            [4, 4, 4, 4, 2, 4]
          ]
        },
        counterexamples: {
          "0-1": { calls: ["read_file(path='a.txt')", "write_file(path='a.txt', text='v2')"], ab: { "ret:A": "('ok', 'v1')" }, ba: { "ret:A": "('ok', 'v2')" } }
        }
      };
      this.setReport(sample);
    }
  }

  setReport(rep) {
    this.report = rep;
    this.renderCurrentView();
  }

  initRouter() {
    this.el.railItems.forEach(item => {
      item.addEventListener('click', () => {
        window.location.hash = '#' + item.dataset.view;
      });
    });

    window.addEventListener('hashchange', () => this.handleRoute());
    this.handleRoute();

    // Global keyboard navigation: 1-5 for views when not focused in an input
    window.addEventListener('keydown', e => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '1') window.location.hash = '#probe';
      else if (e.key === '2') window.location.hash = '#results';
      else if (e.key === '3') window.location.hash = '#compare';
      else if (e.key === '4') window.location.hash = '#replay';
      else if (e.key === '5') window.location.hash = '#export';
    });
  }

  handleRoute() {
    const rawHash = (window.location.hash || '#results').replace(/^#/, '');
    const validRoutes = ['probe', 'results', 'compare', 'replay', 'export'];
    this.currentView = validRoutes.includes(rawHash) ? rawHash : 'results';

    this.el.railItems.forEach(item => {
      item.classList.toggle('active', item.dataset.view === this.currentView);
    });

    const titles = {
      probe: 'Probe Runner & Permutation Engine',
      results: 'Tool Contracts & Commutativity Matrix',
      compare: 'Run History & Regression Diff',
      replay: 'Interleaving Replay & Order Sandbox',
      export: 'Contract Export & CI Enforcement'
    };
    this.el.viewTitle.textContent = titles[this.currentView] || 'EffectProbe Lab';
    this.renderCurrentView();
  }

  renderCurrentView() {
    const target = this.el.workspaceContent;
    target.innerHTML = '';

    // Check reduced motion
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) this.viewMode3D = false;

    if (this.currentView === 'probe') {
      new ProbeRunner(target, this.api, rep => {
        this.setReport(rep);
        window.location.hash = '#results';
      });
    } else if (this.currentView === 'results') {
      this.renderResultsView(target);
    } else if (this.currentView === 'compare') {
      const cmp = new RunComparison(target, this.api);
      cmp.loadHistory(this.report);
    } else if (this.currentView === 'replay') {
      const rep = new InterleavingReplay(target, this.api);
      if (this.report) rep.loadReport(this.report);
    } else if (this.currentView === 'export') {
      const exp = new ContractExporter(target);
      if (this.report) exp.loadReport(this.report);
    }
  }

  renderResultsView(container) {
    if (!this.report) {
      container.innerHTML = '<div style="padding:48px;text-align:center;color:var(--ink-muted)">No active report. Execute a probe run first.</div>';
      return;
    }

    const tools = this.report.tools || [];
    const matrix = this.report.matrix ? this.report.matrix.score : [];
    const driftCount = tools.filter(t => t.drift && t.drift.length > 0).length;

    let totalPairs = 0, conflictPairs = 0;
    for (let i = 0; i < matrix.length; i++) {
      for (let j = i; j < matrix[i].length; j++) {
        if (matrix[i][j] !== null) {
          totalPairs++;
          if (matrix[i][j] > 0) conflictPairs++;
        }
      }
    }

    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:var(--s-4)">
        <!-- Hero Metrics Row -->
        <div class="stat-pill-row">
          <div class="stat-pill">
            <span class="stat-pill-label">Tools Audited</span>
            <span class="hero-figure">${tools.length}</span>
            <span style="font-size:12px;color:var(--ink-muted)">${tools.filter(t => t.observed && t.observed.ro).length} read-only</span>
          </div>
          <div class="stat-pill">
            <span class="stat-pill-label">Contract Drift</span>
            <span class="hero-figure" style="color:${driftCount > 0 ? 'var(--coral)' : 'var(--mint)'}">${driftCount}</span>
            <span style="font-size:12px;color:var(--ink-muted)">Deceptive hint flags</span>
          </div>
          <div class="stat-pill">
            <span class="stat-pill-label">Commutative Pairs</span>
            <span class="hero-figure">${totalPairs - conflictPairs}</span>
            <span style="font-size:12px;color:var(--ink-muted)">of ${totalPairs} total pairs</span>
          </div>
          <div class="stat-pill">
            <span class="stat-pill-label">Race Hazards</span>
            <span class="hero-figure" style="color:${conflictPairs > 0 ? 'var(--coral)' : 'var(--mint)'}">${conflictPairs}</span>
            <span style="font-size:12px;color:var(--ink-muted)">Require sequence locks</span>
          </div>
        </div>

        <!-- Main Visualization Card (3D Constellation / 2D Matrix) -->
        <div class="instrument-card">
          <div class="card-header">
            <div>
              <h3>Pairwise Commutativity Map</h3>
              <p style="font-size:12px;margin:2px 0 0">Edges indicate non-commutative hazard density; self-conflicts highlighted as rings.</p>
            </div>
            <div style="display:flex;gap:var(--s-2);align-items:center">
              <div class="toggle-group" id="view-mode-toggle">
                <button class="toggle-btn ${this.viewMode3D ? 'active' : ''}" id="btn-mode-3d">3D Constellation</button>
                <button class="toggle-btn ${!this.viewMode3D ? 'active' : ''}" id="btn-mode-2d">2D Matrix</button>
              </div>
              <button class="btn sm ${this.colorBlind ? 'primary' : 'alt'}" id="btn-toggle-cb" title="Toggle perceptually uniform / color-blind safe ramp">
                Color-Blind Ramp
              </button>
            </div>
          </div>

          <div id="vis-container">
            ${this.viewMode3D ? `
              <div class="canvas-holder">
                <canvas id="constellation-canvas"></canvas>
                <div class="canvas-toolbar">
                  <span style="font-family:var(--font-mono);font-size:11px;padding:2px 6px;color:var(--ink-secondary)">
                    Drag to Orbit · Scroll to Zoom · Click Node to Inspect
                  </span>
                </div>
              </div>
            ` : `
              <div class="matrix-grid-wrapper" id="matrix-wrapper"></div>
            `}
          </div>
        </div>

        <!-- Concurrency Simulator Panel -->
        <div id="concurrency-sim-mount"></div>
      </div>
    `;

    // Mount visualizer
    if (this.viewMode3D) {
      const cHolder = container.querySelector('.canvas-holder');
      if (cHolder) {
        this.constellation = new ToolConstellation(cHolder, tool => {
          this.inspector.inspectTool(tool);
        });
        this.constellation.loadReport(this.report);
      }
    } else {
      const mWrap = container.querySelector('#matrix-wrapper');
      if (mWrap) {
        this.matrix = new CommutativityMatrix(mWrap, (tA, tB, s, i, j) => {
          const cxKey = `${Math.min(i, j)}-${Math.max(i, j)}`;
          const cx = this.report.counterexamples ? this.report.counterexamples[cxKey] : null;
          this.inspector.inspectPair(tA, tB, s, cx);
        });
        this.matrix.setColorBlindSafe(this.colorBlind);
        this.matrix.loadReport(this.report);
      }
    }

    // Mount Concurrency Simulator
    const simMount = container.querySelector('#concurrency-sim-mount');
    if (simMount) {
      const sim = new ConcurrencySimulator(simMount);
      sim.loadReport(this.report);
    }

    // Toggle 3D / 2D
    const btn3D = container.querySelector('#btn-mode-3d');
    const btn2D = container.querySelector('#btn-mode-2d');
    if (btn3D && btn2D) {
      btn3D.onclick = () => {
        if (!this.viewMode3D) {
          this.viewMode3D = true;
          this.renderResultsView(container);
        }
      };
      btn2D.onclick = () => {
        if (this.viewMode3D) {
          this.viewMode3D = false;
          if (this.constellation) this.constellation.dispose();
          this.renderResultsView(container);
        }
      };
    }

    // Toggle Color Blind
    const btnCb = container.querySelector('#btn-toggle-cb');
    if (btnCb) {
      btnCb.onclick = () => {
        this.colorBlind = !this.colorBlind;
        btnCb.classList.toggle('primary', this.colorBlind);
        if (this.matrix) this.matrix.setColorBlindSafe(this.colorBlind);
      };
    }
  }

  initCommandPalette() {
    const modal = this.el.cmdModal;
    const input = this.el.cmdInput;
    const results = this.el.cmdResults;

    const commands = [
      { id: 'view-results', title: 'Go to Results Matrix & Constellation', kbd: '#results', action: () => window.location.hash = '#results' },
      { id: 'view-probe', title: 'Launch Probe Runner', kbd: '#probe', action: () => window.location.hash = '#probe' },
      { id: 'view-replay', title: 'Open Interleaving Replay Sandbox', kbd: '#replay', action: () => window.location.hash = '#replay' },
      { id: 'view-compare', title: 'Run History & Regression Diff', kbd: '#compare', action: () => window.location.hash = '#compare' },
      { id: 'view-export', title: 'Export Contract JSON & CI Snippets', kbd: '#export', action: () => window.location.hash = '#export' },
      { id: 'toggle-3d', title: 'Toggle 3D Constellation / 2D Matrix', kbd: 'T', action: () => {
        this.viewMode3D = !this.viewMode3D;
        if (this.currentView === 'results') this.renderCurrentView();
      }},
      { id: 'toggle-cb', title: 'Toggle Color-Blind Safe Ramp', kbd: 'C', action: () => {
        this.colorBlind = !this.colorBlind;
        if (this.matrix) this.matrix.setColorBlindSafe(this.colorBlind);
      }}
    ];

    const openCmd = () => {
      modal.classList.add('open');
      input.value = '';
      renderOptions(commands);
      input.focus();
    };

    const closeCmd = () => {
      modal.classList.remove('open');
    };

    const renderOptions = (list) => {
      results.innerHTML = list.map((c, i) => `
        <li class="cmd-option ${i === 0 ? 'selected' : ''}" data-id="${c.id}">
          <span>${c.title}</span>
          <kbd>${c.kbd}</kbd>
        </li>
      `).join('');

      results.querySelectorAll('.cmd-option').forEach(opt => {
        opt.onclick = () => {
          const found = commands.find(c => c.id === opt.dataset.id);
          if (found) found.action();
          closeCmd();
        };
      });
    };

    input.oninput = () => {
      const q = input.value.toLowerCase().trim();
      const filtered = commands.filter(c => c.title.toLowerCase().includes(q) || c.kbd.toLowerCase().includes(q));
      renderOptions(filtered);
    };

    input.addEventListener('keydown', e => {
      const items = Array.from(results.querySelectorAll('.cmd-option'));
      if (items.length === 0) return;
      let selectedIdx = items.findIndex(el => el.classList.contains('selected'));
      if (selectedIdx === -1) selectedIdx = 0;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[selectedIdx].classList.remove('selected');
        const next = (selectedIdx + 1) % items.length;
        items[next].classList.add('selected');
        items[next].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[selectedIdx].classList.remove('selected');
        const prev = (selectedIdx - 1 + items.length) % items.length;
        items[prev].classList.add('selected');
        items[prev].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const selected = items[selectedIdx];
        if (selected) {
          const found = commands.find(c => c.id === selected.dataset.id);
          if (found) found.action();
          closeCmd();
        }
      }
    });

    window.addEventListener('keydown', e => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        if (modal.classList.contains('open')) closeCmd();
        else openCmd();
      } else if (e.key === 'Escape' && modal.classList.contains('open')) {
        closeCmd();
      }
    });

    modal.onclick = e => {
      if (e.target === modal) closeCmd();
    };

    const triggerBtn = document.getElementById('btn-cmd-palette');
    if (triggerBtn) triggerBtn.onclick = openCmd;
  }

  initFileDrop() {
    window.addEventListener('dragover', e => {
      e.preventDefault();
      if (this.el.dropOverlay) this.el.dropOverlay.style.display = 'grid';
    });

    window.addEventListener('dragleave', e => {
      if (e.clientX <= 0 || e.clientY <= 0) {
        if (this.el.dropOverlay) this.el.dropOverlay.style.display = 'none';
      }
    });

    window.addEventListener('drop', e => {
      e.preventDefault();
      if (this.el.dropOverlay) this.el.dropOverlay.style.display = 'none';

      const file = e.dataTransfer.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = ev => {
        try {
          const parsed = JSON.parse(ev.target.result);
          if (!parsed.tools || !parsed.matrix) {
            throw new Error('Invalid schema: Missing "tools" or "matrix" keys in report JSON.');
          }
          this.setReport(parsed);
          window.location.hash = '#results';
        } catch (err) {
          alert(`Invalid report.json file: ${err.message}`);
        }
      };
      reader.readAsText(file);
    });
  }
}

// Instantiate App
window.addEventListener('DOMContentLoaded', () => {
  new DashboardApp();
});
