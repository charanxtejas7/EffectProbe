/**
 * Safe Parallel Batches & "What-If" Concurrency Simulator
 * Computes maximal independent tool sets (cliques where all pairs commute)
 * and allows users to pick any subset of tools to check concurrency safety.
 */

export class ConcurrencySimulator {
  constructor(container) {
    this.container = container;
    this.report = null;
    this.selectedTools = new Set();
    this.render();
  }

  loadReport(report) {
    this.report = report;
    this.selectedTools = new Set();
    if (report && report.tools && report.tools.length > 0) {
      // Default to first 2 tools
      this.selectedTools.add(0);
      if (report.tools.length > 1) this.selectedTools.add(1);
    }
    this.render();
  }

  computeSafeBatches() {
    if (!this.report || !this.report.tools) return [];
    const tools = this.report.tools;
    const N = tools.length;
    const matrix = this.report.matrix ? this.report.matrix.score : [];

    // Greedy graph coloring for maximal independent sets (batches of mutually commuting tools)
    const batches = [];
    const assigned = new Set();

    while (assigned.size < N) {
      const currentBatch = [];
      for (let i = 0; i < N; i++) {
        if (assigned.has(i)) continue;
        // Check if i commutes with all tools already in currentBatch
        let canAdd = true;
        for (const j of currentBatch) {
          const s = matrix[i] ? matrix[i][j] : null;
          if (s === null || s > 0) {
            canAdd = false;
            break;
          }
        }
        if (canAdd) {
          currentBatch.push(i);
          assigned.add(i);
        }
      }
      if (currentBatch.length === 0) {
        // Fallback for remaining singletons
        for (let i = 0; i < N; i++) {
          if (!assigned.has(i)) {
            batches.push([i]);
            assigned.add(i);
          }
        }
        break;
      }
      batches.push(currentBatch);
    }

    return batches;
  }

  render() {
    if (!this.report || !this.report.tools) {
      this.container.innerHTML = '<div style="padding:24px;text-align:center;color:var(--ink-muted)">No report loaded yet.</div>';
      return;
    }

    const tools = this.report.tools;
    const batches = this.computeSafeBatches();
    const speedup = (tools.length / Math.max(1, batches.length)).toFixed(1);

    this.container.innerHTML = `
      <div class="instrument-card">
        <div class="card-header">
          <div>
            <h3>Safe Parallel Execution Batches</h3>
            <p style="font-size:12px;margin:2px 0 0">Computed independent sets: tools in the same batch commute and can execute simultaneously.</p>
          </div>
          <span class="view-badge" style="background:var(--mint-subtle);color:var(--ink);font-weight:700">
            SPEEDUP: ${speedup}x
          </span>
        </div>

        <!-- Visual Multi-Batch Pipeline -->
        <div style="display:flex;gap:var(--s-3);overflow-x:auto;padding-bottom:var(--s-2)">
          ${batches.map((batch, bIdx) => `
            <div style="flex:1;min-width:200px;background:var(--surface-subtle);border:1.5px solid var(--border);border-radius:var(--radius-sm);padding:var(--s-3)">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
                <span style="font-family:var(--font-mono);font-size:11px;font-weight:700">BATCH ${bIdx + 1}</span>
                <span class="view-badge" style="font-size:10px">${batch.length > 1 ? 'PARALLEL' : 'SEQUENTIAL'}</span>
              </div>
              <div style="display:flex;flex-direction:column;gap:4px">
                ${batch.map(tIdx => `
                  <div style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-xs);padding:6px 10px;font-family:var(--font-mono);font-size:11px">
                    ${tools[tIdx].name}
                  </div>
                `).join('')}
              </div>
            </div>
          `).join('<div style="align-self:center;font-family:var(--font-mono);font-size:18px;font-weight:800;color:var(--ink-muted)">➔</div>')}
        </div>

        <!-- "What-If" Concurrency Simulator -->
        <div style="border-top:1.5px solid var(--border);padding-top:var(--s-3);margin-top:var(--s-2)">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--s-2)">
            <div>
              <h4>"What-If" Tool Batch Simulator</h4>
              <p style="font-size:12px;margin:2px 0 0">Pick any tools to test whether they can safely execute in the same concurrency batch.</p>
            </div>
            <button class="btn sm" id="btn-reset-whatif">Reset Selection</button>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:var(--s-3)" id="whatif-pills">
            ${tools.map((t, idx) => `
              <button class="toggle-btn ${this.selectedTools.has(idx) ? 'active' : ''}" data-idx="${idx}">
                ${t.name}
              </button>
            `).join('')}
          </div>

          <div id="whatif-verdict" style="padding:12px 16px;border-radius:var(--radius-sm);border:1.5px solid var(--border);font-family:var(--font-mono);font-size:12px">
            <!-- Verdict rendered below -->
          </div>
        </div>
      </div>
    `;

    this.container.querySelectorAll('#whatif-pills .toggle-btn').forEach(btn => {
      btn.onclick = () => {
        const idx = +btn.dataset.idx;
        if (this.selectedTools.has(idx)) {
          this.selectedTools.delete(idx);
          btn.classList.remove('active');
        } else {
          this.selectedTools.add(idx);
          btn.classList.add('active');
        }
        this.updateWhatIfVerdict();
      };
    });

    this.container.querySelector('#btn-reset-whatif').onclick = () => {
      this.selectedTools.clear();
      this.container.querySelectorAll('#whatif-pills .toggle-btn').forEach(b => b.classList.remove('active'));
      this.updateWhatIfVerdict();
    };

    this.updateWhatIfVerdict();
  }

  updateWhatIfVerdict() {
    const verdictEl = this.container.querySelector('#whatif-verdict');
    if (!verdictEl) return;

    const selected = Array.from(this.selectedTools);
    if (selected.length < 2) {
      verdictEl.style.background = 'var(--surface-subtle)';
      verdictEl.style.borderColor = 'var(--border)';
      verdictEl.style.color = 'var(--ink-muted)';
      verdictEl.textContent = 'Select at least 2 tools above to evaluate concurrency safety.';
      return;
    }

    const matrix = this.report.matrix ? this.report.matrix.score : [];
    const tools = this.report.tools;
    const conflicts = [];

    for (let i = 0; i < selected.length; i++) {
      for (let j = i + 1; j < selected.length; j++) {
        const a = selected[i], b = selected[j];
        const s = matrix[a] ? matrix[a][b] : null;
        if (s === null) {
          conflicts.push(`${tools[a].name} + ${tools[b].name} (Unprobed External)`);
        } else if (s > 0) {
          conflicts.push(`${tools[a].name} + ${tools[b].name} (Conflict Rate: ${(s * 100).toFixed(0)}%)`);
        }
      }
    }

    if (conflicts.length === 0) {
      verdictEl.style.background = 'var(--mint-subtle)';
      verdictEl.style.borderColor = 'var(--mint)';
      verdictEl.style.color = 'var(--ink)';
      verdictEl.innerHTML = `✓ PARALLEL BATCH SAFE: All ${selected.length} selected tools commute mutually. They can run simultaneously with zero race hazard risk.`;
    } else {
      verdictEl.style.background = 'var(--coral-subtle)';
      verdictEl.style.borderColor = 'var(--coral)';
      verdictEl.style.color = 'var(--coral)';
      verdictEl.innerHTML = `⚠ CANNOT RUN TOGETHER: ${conflicts.length} pairwise conflict(s) detected:<br>${conflicts.map(c => `• ${c}`).join('<br>')}`;
    }
  }
}
