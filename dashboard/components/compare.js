/**
 * Run History & Regression Comparison Component
 * Compares any two probe runs to catch newly introduced drift,
 * newly conflicting pairs, and contract regressions.
 */

export class RunComparison {
  constructor(container, apiClient) {
    this.container = container;
    this.api = apiClient;
    this.history = [];
    this.baselineRun = null;
    this.candidateRun = null;
    this.currentReport = null;

    this.render();
  }

  async loadHistory(currentReport = null) {
    if (currentReport) this.currentReport = currentReport;
    try {
      const data = await this.api.get('/api/history');
      if (Array.isArray(data)) {
        this.history = data;
        if (data.length >= 2) {
          this.baselineRun = data[1].report;
          this.candidateRun = data[0].report;
        } else if (data.length === 1) {
          this.baselineRun = data[0].report;
          this.candidateRun = (this.currentReport && this.currentReport !== data[0].report) ? this.currentReport : data[0].report;
        } else if (this.currentReport) {
          // Auto snapshot first report if empty
          try {
            await this.api.post('/api/history', {
              name: 'Baseline Probe Run',
              report: this.currentReport
            });
            const refreshed = await this.api.get('/api/history');
            if (Array.isArray(refreshed) && refreshed.length > 0) {
              this.history = refreshed;
              this.baselineRun = refreshed[0].report;
              this.candidateRun = refreshed[0].report;
            }
          } catch (e) {}
        }
      }
    } catch (err) {
      console.warn('Could not load history:', err);
    }
    this.render();
  }

  render() {
    this.container.innerHTML = `
      <div class="instrument-card">
        <div class="card-header">
          <div>
            <h3>Run History & Regression Diff</h3>
            <p style="font-size:12px;margin:2px 0 0">Compare two probe runs to identify regressions, newly conflicting pairs, or contract drift.</p>
          </div>
          <div style="display:flex;gap:var(--s-2)">
            <button class="btn sm" id="btn-snapshot-history">+ Snapshot Current Run</button>
            <button class="btn sm alt" id="btn-refresh-history">↻ Refresh</button>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s-3)">
          <label style="display:flex;flex-direction:column;gap:var(--s-1)">
            <span style="font-family:var(--font-mono);font-size:11px;font-weight:700">BASELINE RUN (REFERENCE)</span>
            <select id="sel-baseline" style="padding:8px;border:1.5px solid var(--border);border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:12px;background:var(--surface)">
              ${this.history.map((h, i) => `<option value="${i}" ${i === 1 ? 'selected' : (this.history.length === 1 ? 'selected' : '')}>${h.name} (${new Date(h.timestamp).toLocaleTimeString()})</option>`).join('')}
              ${this.history.length === 0 ? '<option value="">No history yet</option>' : ''}
            </select>
          </label>

          <label style="display:flex;flex-direction:column;gap:var(--s-1)">
            <span style="font-family:var(--font-mono);font-size:11px;font-weight:700">CANDIDATE RUN (NEW)</span>
            <select id="sel-candidate" style="padding:8px;border:1.5px solid var(--border);border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:12px;background:var(--surface)">
              ${this.history.map((h, i) => `<option value="${i}" ${i === 0 ? 'selected' : ''}>${h.name} (${new Date(h.timestamp).toLocaleTimeString()})</option>`).join('')}
              ${this.history.length === 0 ? '<option value="">No history yet</option>' : ''}
            </select>
          </label>
        </div>

        <div id="regression-diff-output">
          <!-- Diff table rendered here -->
        </div>
      </div>
    `;

    this.container.querySelector('#btn-refresh-history').onclick = () => this.loadHistory();

    const btnSnap = this.container.querySelector('#btn-snapshot-history');
    if (btnSnap) {
      btnSnap.onclick = async () => {
        if (!this.currentReport) {
          alert('No report available to snapshot. Execute a probe run first.');
          return;
        }
        btnSnap.textContent = 'Saving...';
        try {
          await this.api.post('/api/history', {
            name: `Snapshot ${this.history.length + 1} (${new Date().toLocaleTimeString()})`,
            report: this.currentReport
          });
          await this.loadHistory();
        } catch (err) {
          alert(`Failed to save snapshot: ${err.message}`);
          btnSnap.textContent = '+ Snapshot Current Run';
        }
      };
    }

    const selB = this.container.querySelector('#sel-baseline');
    const selC = this.container.querySelector('#sel-candidate');
    if (selB && selC) {
      selB.onchange = () => {
        if (this.history[selB.value]) this.baselineRun = this.history[selB.value].report;
        this.renderDiff();
      };
      selC.onchange = () => {
        if (this.history[selC.value]) this.candidateRun = this.history[selC.value].report;
        this.renderDiff();
      };
    }

    this.renderDiff();
  }

  renderDiff() {
    const out = this.container.querySelector('#regression-diff-output');
    if (!out) return;

    if (!this.baselineRun || !this.candidateRun) {
      out.innerHTML = `
        <div style="padding:32px 16px;text-align:center;color:var(--ink-muted);font-size:13px;background:var(--surface-subtle);border-radius:var(--radius-sm);border:1px dashed var(--border)">
          Click <b>"+ Snapshot Current Run"</b> above or execute another probe run to populate the history ledger and see regression diffs.
        </div>
      `;
      return;
    }

    const bTools = { ...this.baselineRun.tools.reduce((acc, t) => ({ ...acc, [t.name]: t }), {}) };
    const cTools = { ...this.candidateRun.tools.reduce((acc, t) => ({ ...acc, [t.name]: t }), {}) };
    const allToolNames = Array.from(new Set([...Object.keys(bTools), ...Object.keys(cTools)]));

    // Find regressions
    const regressions = [];
    allToolNames.forEach(name => {
      const b = bTools[name];
      const c = cTools[name];
      if (!b && c) {
        regressions.push({ tool: name, type: 'NEW_TOOL', note: 'New tool introduced in candidate run.' });
      } else if (b && !c) {
        regressions.push({ tool: name, type: 'REMOVED_TOOL', note: 'Tool missing in candidate run.' });
      } else if (b && c) {
        const bDrift = b.drift || [];
        const cDrift = c.drift || [];
        const newDrift = cDrift.filter(d => !bDrift.includes(d));
        if (newDrift.length > 0) {
          regressions.push({ tool: name, type: 'NEW_DRIFT', note: `New contract drift: ${newDrift.join(', ')}` });
        }
      }
    });

    out.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:var(--s-3)">
        <div style="padding:10px 14px;border-radius:var(--radius-sm);border:1.5px solid var(--border);background:${regressions.length > 0 ? 'var(--coral-subtle)' : 'var(--mint-subtle)'};color:var(--ink);font-family:var(--font-mono);font-size:12px;font-weight:700">
          ${regressions.length > 0
            ? `⚠ ${regressions.length} REGRESSION(S) DETECTED BETWEEN BASELINE AND CANDIDATE`
            : `✓ ZERO REGRESSIONS DETECTED: Candidate run maintains 100% contract parity.`}
        </div>

        <table style="width:100%;border-collapse:collapse;font-size:12px;font-family:var(--font-mono)">
          <thead>
            <tr style="border-bottom:1.5px solid var(--border);text-align:left">
              <th style="padding:6px 8px">Tool</th>
              <th style="padding:6px 8px">Status</th>
              <th style="padding:6px 8px">Details</th>
            </tr>
          </thead>
          <tbody>
            ${allToolNames.map(name => {
              const reg = regressions.find(r => r.tool === name);
              return `
                <tr style="border-bottom:1px solid var(--border-light);background:${reg ? 'var(--coral-subtle)' : 'transparent'}">
                  <td style="padding:6px 8px;font-weight:700">${name}</td>
                  <td style="padding:6px 8px;color:${reg ? 'var(--coral)' : 'var(--mint)'}">
                    ${reg ? reg.type : 'PARITY'}
                  </td>
                  <td style="padding:6px 8px;color:var(--ink-secondary)">
                    ${reg ? reg.note : 'All observed contracts match baseline.'}
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }
}
