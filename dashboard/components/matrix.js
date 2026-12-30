/**
 * 2D Commutativity Matrix Component
 * OKLCH monotonic lightness ramp + Color-blind-safe Viridis option.
 */

export class CommutativityMatrix {
  constructor(container, onSelectCell) {
    this.container = container;
    this.onSelectCell = onSelectCell;
    this.colorBlindSafe = false;
    this.report = null;
    this.selectedCell = null;
  }

  setColorBlindSafe(enabled) {
    this.colorBlindSafe = enabled;
    if (this.report) this.render();
  }

  getColor(score) {
    if (score === null || score === undefined) return null; // external / not probed
    const s = Math.max(0, Math.min(1, score));

    if (this.colorBlindSafe) {
      // Color-blind safe monotonic Blue -> Amber ramp
      // s=0: Light Blue (L=0.92, C=0.08, H=230) -> s=1: Dark Blue/Violet (L=0.45, C=0.18, H=280)
      const l = (0.92 - s * 0.45).toFixed(3);
      const c = (0.08 + s * 0.12).toFixed(3);
      const h = (230 + s * 50).toFixed(1);
      return `oklch(${l} ${c} ${h})`;
    } else {
      // Standard OKLCH Monotonic Lightness Ramp: Mint (safe) -> Sun (partial) -> Coral (hazard)
      // Lightness monotonically decreases from 0.90 down to 0.52 to ensure strong contrast & perception
      const l = (0.90 - s * 0.38).toFixed(3);
      const c = (0.09 + s * 0.11).toFixed(3);
      const h = (165 - s * 130).toFixed(1); // 165 (mint) down to 35 (coral)
      return `oklch(${l} ${c} ${h})`;
    }
  }

  loadReport(report) {
    this.report = report;
    this.render();
  }

  render() {
    if (!this.report || !this.report.tools) {
      this.container.innerHTML = '<div style="padding:24px;text-align:center;color:var(--ink-muted)">No report data available.</div>';
      return;
    }

    const tools = this.report.tools;
    const N = tools.length;
    const matrix = this.report.matrix ? this.report.matrix.score : [];

    let html = `<div class="matrix-grid" style="grid-template-columns: 120px repeat(${N}, minmax(28px, 1fr));">`;
    html += '<span></span>';
    for (let j = 0; j < N; j++) {
      const short = tools[j].name.length > 6 ? tools[j].name.slice(0, 5) + '…' : tools[j].name;
      html += `<span class="col" title="${tools[j].name}">${short}</span>`;
    }

    for (let i = 0; i < N; i++) {
      html += `<span class="lab" title="${tools[i].name}">${tools[i].name}</span>`;
      for (let j = 0; j < N; j++) {
        const s = matrix[i] ? matrix[i][j] : null;
        const col = this.getColor(s);
        const isExternal = s === null;
        const isSelected = this.selectedCell && this.selectedCell.i === i && this.selectedCell.j === j;

        html += `
          <button class="matrix-cell ${isExternal ? 'external' : ''}"
                  style="${isExternal ? '' : `background:${col};`}"
                  data-i="${i}"
                  data-j="${j}"
                  aria-selected="${isSelected}"
                  title="${tools[i].name} + ${tools[j].name}: ${isExternal ? 'Not probed (external)' : `Conflict rate: ${(s * 100).toFixed(0)}%`}">
          </button>
        `;
      }
    }
    html += '</div>';

    this.container.innerHTML = html;

    this.container.querySelectorAll('.matrix-cell').forEach(cell => {
      cell.onclick = () => {
        const i = +cell.dataset.i;
        const j = +cell.dataset.j;
        this.selectedCell = { i, j };
        this.container.querySelectorAll('.matrix-cell').forEach(c => c.setAttribute('aria-selected', c === cell));
        if (this.onSelectCell) {
          const s = matrix[i] ? matrix[i][j] : null;
          this.onSelectCell(tools[i], tools[j], s, i, j);
        }
      };
    });
  }
}
