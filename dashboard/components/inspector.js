/**
 * Right Drawer Tool & Pair Inspector
 * Explains contracts, highlights drift, calculates transparent risk scores,
 * and allows argument editing.
 */

export class Inspector {
  constructor(container, onUpdateArgs) {
    this.container = container;
    this.onUpdateArgs = onUpdateArgs;
    this.currentData = null;
    this.renderEmpty();
  }

  renderEmpty() {
    this.container.innerHTML = `
      <div class="card-header">
        <h4>Inspector</h4>
        <span class="view-badge">IDLE</span>
      </div>
      <div style="padding:var(--s-4) 0;text-align:center;color:var(--ink-muted);font-size:13px">
        Select a tool from the constellation or click any matrix cell to inspect contract properties, counterexample evidence, and risk analysis.
      </div>
    `;
  }

  inspectTool(tool, matrixContext = null) {
    this.currentData = { type: 'tool', tool, matrixContext };
    const o = tool.observed;
    const d = tool.declared || {};
    const driftList = tool.drift || [];

    // Calculate Risk Score:
    // Risk = 40 * has_drift + 30 * conflict_rate + 20 * non_idempotent + 10 * irreversible
    let conflictRate = 0;
    if (matrixContext && matrixContext.scores) {
      const valid = matrixContext.scores.filter(s => s !== null);
      if (valid.length > 0) {
        conflictRate = valid.reduce((a, b) => a + b, 0) / valid.length;
      }
    }
    const driftPenalty = driftList.length > 0 ? 40 : 0;
    const idemPenalty = o && !o.idem ? 20 : 0;
    const revPenalty = o && o.rev === false ? 10 : 0;
    const conflictPenalty = Math.round(conflictRate * 30);
    const riskScore = Math.min(100, driftPenalty + conflictPenalty + idemPenalty + revPenalty);

    const riskColor = riskScore > 50 ? 'var(--coral)' : riskScore > 20 ? 'var(--sun)' : 'var(--mint)';

    this.container.innerHTML = `
      <div class="card-header">
        <div>
          <h4>Tool Inspector</h4>
          <span style="font-family:var(--font-mono);font-size:14px;font-weight:700;color:var(--ink)">${tool.name}</span>
        </div>
        <span class="view-badge" style="background:${riskColor};color:var(--ink);font-weight:700">
          RISK: ${riskScore}/100
        </span>
      </div>

      <!-- Risk Score Formula Breakdown -->
      <div style="background:var(--surface-subtle);border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px;font-size:11px;font-family:var(--font-mono)">
        <div style="font-weight:700;margin-bottom:4px">RISK SCORE FORMULA:</div>
        <div style="color:var(--ink-secondary)">
          • Contract Drift: +${driftPenalty} pts<br>
          • Concurrency Conflicts: +${conflictPenalty} pts<br>
          • Non-Idempotent Repeat: +${idemPenalty} pts<br>
          • Irreversible Mutation: +${revPenalty} pts
        </div>
      </div>

      <!-- Declared vs Observed Table -->
      <div>
        <div style="font-family:var(--font-mono);font-size:11px;font-weight:700;margin-bottom:6px">CONTRACT PROPERTIES:</div>
        <table style="width:100%;border-collapse:collapse;font-size:12px;font-family:var(--font-mono)">
          <thead>
            <tr style="border-bottom:1.5px solid var(--border);text-align:left">
              <th style="padding:4px 0">Property</th>
              <th style="padding:4px 0">Declared</th>
              <th style="padding:4px 0">Observed</th>
            </tr>
          </thead>
          <tbody>
            <tr style="border-bottom:1px solid var(--border-light)">
              <td style="padding:4px 0">Read Only</td>
              <td>${d.ro ? 'yes' : 'no'}</td>
              <td style="font-weight:700;color:${o && o.ro ? 'var(--mint)' : 'var(--ink)'}">${o ? (o.ro ? 'YES' : 'NO') : 'EXT'}</td>
            </tr>
            <tr style="border-bottom:1px solid var(--border-light)">
              <td style="padding:4px 0">Destructive</td>
              <td>${d.des ? 'yes' : 'no'}</td>
              <td style="font-weight:700;color:${o && o.des ? 'var(--coral)' : 'var(--ink)'}">${o ? (o.des ? 'YES' : 'NO') : 'EXT'}</td>
            </tr>
            <tr style="border-bottom:1px solid var(--border-light)">
              <td style="padding:4px 0">Idempotent</td>
              <td>${d.idem ? 'yes' : 'no'}</td>
              <td style="font-weight:700;color:${o && !o.idem ? 'var(--coral)' : 'var(--mint)'}">${o ? (o.idem ? 'YES' : 'NO') : 'EXT'}</td>
            </tr>
            <tr>
              <td style="padding:4px 0">Reversible</td>
              <td>—</td>
              <td style="font-weight:700;color:${o && o.rev ? 'var(--mint)' : o && o.rev === false ? 'var(--coral)' : 'var(--ink-muted)'}">${o ? (o.rev === true ? 'YES' : o.rev === false ? 'NO' : 'N/A') : 'EXT'}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Drift Alerts -->
      ${driftList.length > 0 ? `
        <div style="background:var(--coral-subtle);border:1.5px solid var(--coral);border-radius:var(--radius-sm);padding:10px">
          <div style="font-family:var(--font-mono);font-size:11px;font-weight:800;color:var(--coral);margin-bottom:4px">CONTRACT DRIFT DETECTED:</div>
          ${driftList.map(item => `<div style="font-size:12px;color:var(--ink);margin-bottom:2px">• ${item}</div>`).join('')}
        </div>
      ` : `
        <div style="background:var(--mint-subtle);border:1px solid var(--mint);border-radius:var(--radius-sm);padding:8px;font-size:12px;color:var(--ink)">
          ✓ No contract drift detected. Declared hints match sandbox observations.
        </div>
      `}

      <!-- Sample Arguments Editor -->
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
          <span style="font-family:var(--font-mono);font-size:11px;font-weight:700">SAMPLE ARGUMENTS (JSON)</span>
          <button class="btn sm" id="btn-save-args">Save Args</button>
        </div>
        <textarea id="sample-args-editor" rows="4" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:12px;background:var(--surface-subtle)">${JSON.stringify(tool.samples || [], null, 2)}</textarea>
        <span id="args-status" style="font-size:11px;font-family:var(--font-mono);color:var(--ink-muted)"></span>
      </div>
    `;

    const btnSave = this.container.querySelector('#btn-save-args');
    const txtArea = this.container.querySelector('#sample-args-editor');
    const statSpan = this.container.querySelector('#args-status');

    btnSave.onclick = () => {
      try {
        const parsed = JSON.parse(txtArea.value);
        if (!Array.isArray(parsed)) throw new Error('Must be a JSON array of argument objects.');
        tool.samples = parsed;
        statSpan.textContent = 'Saved successfully.';
        statSpan.style.color = 'var(--mint)';
        if (this.onUpdateArgs) this.onUpdateArgs(tool);
      } catch (err) {
        statSpan.textContent = `Error: ${err.message}`;
        statSpan.style.color = 'var(--coral)';
      }
    };
  }

  inspectPair(toolA, toolB, score, counterexample) {
    this.currentData = { type: 'pair', toolA, toolB, score, counterexample };
    const isExternal = score === null;
    const commutes = score === 0;

    this.container.innerHTML = `
      <div class="card-header">
        <div>
          <h4>Pair Evidence</h4>
          <span style="font-family:var(--font-mono);font-size:13px;font-weight:700">${toolA.name} + ${toolB.name}</span>
        </div>
        <span class="view-badge" style="background:${isExternal ? 'var(--surface-subtle)' : commutes ? 'var(--mint)' : 'var(--coral)'};color:var(--ink);font-weight:700">
          ${isExternal ? 'UNPROBED' : commutes ? 'COMMUTES' : `CONFLICT ${(score * 100).toFixed(0)}%`}
        </span>
      </div>

      <div style="font-size:13px;color:var(--ink-secondary);line-height:1.5">
        ${isExternal
          ? 'One or both tools talk to outside unsnapshotted services. Reversibility and commutativity cannot be determined locally.'
          : commutes
          ? '✓ Mathematical commutativity confirmed across all sampled trials. Both execution orders yield identical disk files, database rows, and return codes.'
          : '⚠ Race hazard detected. Execution order alters the final sandbox state or return values. Concurrency lock required.'
        }
      </div>

      ${counterexample ? `
        <div style="display:flex;flex-direction:column;gap:var(--s-2)">
          <div style="font-family:var(--font-mono);font-size:11px;font-weight:700">COUNTEREXAMPLE TRACE:</div>
          <div style="background:var(--surface-subtle);border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px;font-family:var(--font-mono);font-size:11px">
            <div><b>Call A:</b> ${counterexample.calls ? counterexample.calls[0] : ''}</div>
            <div><b>Call B:</b> ${counterexample.calls ? counterexample.calls[1] : ''}</div>
          </div>

          <div style="font-family:var(--font-mono);font-size:11px;font-weight:700">STATE DIVERGENCE:</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-family:var(--font-mono);font-size:11px">
            <div style="background:var(--surface-subtle);border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px">
              <div style="font-weight:700;color:var(--cobalt);margin-bottom:4px">Order A then B:</div>
              <pre style="margin:0;white-space:pre-wrap">${JSON.stringify(counterexample.ab || {}, null, 2)}</pre>
            </div>
            <div style="background:var(--surface-subtle);border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px">
              <div style="font-weight:700;color:var(--coral);margin-bottom:4px">Order B then A:</div>
              <pre style="margin:0;white-space:pre-wrap">${JSON.stringify(counterexample.ba || {}, null, 2)}</pre>
            </div>
          </div>
        </div>
      ` : ''}
    `;
  }
}
