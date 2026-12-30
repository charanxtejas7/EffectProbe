/**
 * Interleaving Replay Component
 * Animated timeline of agent calls on a shared state.
 * Drag-and-drop call reordering with tool selectors, live /api/try execution and state diffing.
 */

export class InterleavingReplay {
  constructor(container, apiClient) {
    this.container = container;
    this.api = apiClient;
    this.report = null;

    // Active calls in timeline
    this.sequence = [];
    this.render();
  }

  loadReport(report) {
    this.report = report;
    if (report && report.tools && report.tools.length >= 2) {
      const t1 = report.tools[0];
      const t2 = report.tools[1];
      this.sequence = [
        { tool: t1.name, args: (t1.samples && t1.samples[0]) || {} },
        { tool: t2.name, args: (t2.samples && t2.samples[0]) || {} }
      ];
    }
    this.render();
    this.runTrial();
  }

  render() {
    const tools = (this.report && this.report.tools) || [];

    this.container.innerHTML = `
      <div class="instrument-card">
        <div class="card-header">
          <div>
            <h3>Interleaving Replay & Timeline Sandbox</h3>
            <p style="font-size:12px;margin:2px 0 0">Select tools, drag calls to reorder sequence, and inspect real-time sandbox state divergence.</p>
          </div>
          <div style="display:flex;gap:var(--s-2)">
            <button class="btn sm" id="btn-replay-swap">⇄ Invert Order</button>
            <button class="btn sm primary" id="btn-replay-run">⚡ Run Trial</button>
          </div>
        </div>

        ${tools.length >= 2 ? `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s-3);background:var(--surface-subtle);padding:var(--s-3);border:1px solid var(--border);border-radius:var(--radius-sm)">
            <label style="display:flex;flex-direction:column;gap:var(--s-1)">
              <span style="font-family:var(--font-mono);font-size:11px;font-weight:700">CALL 1 TOOL</span>
              <select id="sel-call-1" style="padding:6px 10px;border:1.5px solid var(--border);border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:12px;background:var(--surface)">
                ${tools.map((t, idx) => `<option value="${t.name}" ${this.sequence[0] && this.sequence[0].tool === t.name ? 'selected' : ''}>${t.name}</option>`).join('')}
              </select>
            </label>
            <label style="display:flex;flex-direction:column;gap:var(--s-1)">
              <span style="font-family:var(--font-mono);font-size:11px;font-weight:700">CALL 2 TOOL</span>
              <select id="sel-call-2" style="padding:6px 10px;border:1.5px solid var(--border);border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:12px;background:var(--surface)">
                ${tools.map((t, idx) => `<option value="${t.name}" ${this.sequence[1] && this.sequence[1].tool === t.name ? 'selected' : ''}>${t.name}</option>`).join('')}
              </select>
            </label>
          </div>
        ` : ''}

        <div>
          <div style="font-family:var(--font-mono);font-size:11px;font-weight:700;margin-bottom:8px">CALL SEQUENCE (DRAG TO REORDER):</div>
          <div class="timeline-strip" id="timeline-strip">
            <!-- Timeline items rendered here -->
          </div>
        </div>

        <div id="trial-verdict" style="padding:10px 14px;border-radius:var(--radius-sm);border:1.5px solid var(--border);font-family:var(--font-mono);font-size:12px;font-weight:600">
          Computing trial execution...
        </div>

        <div>
          <div style="font-family:var(--font-mono);font-size:11px;font-weight:700;margin-bottom:8px">REAL-TIME SANDBOX STATE DIFF:</div>
          <div class="diff-container" id="diff-container">
            <div class="diff-box">
              <div class="diff-header" style="color:var(--cobalt)">Forward Order (A ➔ B)</div>
              <pre id="diff-ab" style="font-size:11px;margin:0;white-space:pre-wrap">Loading...</pre>
            </div>
            <div class="diff-box">
              <div class="diff-header" style="color:var(--coral)">Reverse Order (B ➔ A)</div>
              <pre id="diff-ba" style="font-size:11px;margin:0;white-space:pre-wrap">Loading...</pre>
            </div>
          </div>
        </div>
      </div>
    `;

    this.renderTimelineItems();

    const sel1 = this.container.querySelector('#sel-call-1');
    const sel2 = this.container.querySelector('#sel-call-2');
    if (sel1) {
      sel1.onchange = () => {
        const found = tools.find(t => t.name === sel1.value);
        if (found) {
          this.sequence[0] = { tool: found.name, args: (found.samples && found.samples[0]) || {} };
          this.renderTimelineItems();
          this.runTrial();
        }
      };
    }
    if (sel2) {
      sel2.onchange = () => {
        const found = tools.find(t => t.name === sel2.value);
        if (found) {
          this.sequence[1] = { tool: found.name, args: (found.samples && found.samples[0]) || {} };
          this.renderTimelineItems();
          this.runTrial();
        }
      };
    }

    this.container.querySelector('#btn-replay-swap').onclick = () => {
      this.sequence.reverse();
      if (sel1 && sel2 && this.sequence[0] && this.sequence[1]) {
        sel1.value = this.sequence[0].tool;
        sel2.value = this.sequence[1].tool;
      }
      this.renderTimelineItems();
      this.runTrial();
    };

    this.container.querySelector('#btn-replay-run').onclick = () => {
      this.runTrial();
    };
  }

  renderTimelineItems() {
    const strip = this.container.querySelector('#timeline-strip');
    if (!strip) return;

    strip.innerHTML = this.sequence.map((item, idx) => `
      <div class="timeline-card" draggable="true" data-index="${idx}" style="cursor:grab">
        <span style="width:20px;height:20px;border-radius:50%;background:var(--ink);color:var(--surface);display:grid;place-items:center;font-size:10px;font-weight:700">${idx + 1}</span>
        <span style="font-weight:700">${item.tool}</span>
        <code style="font-size:10px;color:var(--ink-secondary);background:var(--surface);padding:2px 6px;border-radius:3px">${JSON.stringify(item.args)}</code>
      </div>
    `).join('<span style="font-family:var(--font-mono);font-weight:800;color:var(--ink-muted);font-size:16px">➔</span>');

    // Drag-and-drop reordering
    let draggedIdx = null;
    strip.querySelectorAll('.timeline-card').forEach(card => {
      card.addEventListener('dragstart', e => {
        draggedIdx = +card.dataset.index;
        e.dataTransfer.effectAllowed = 'move';
        card.style.opacity = '0.5';
      });
      card.addEventListener('dragend', () => {
        card.style.opacity = '1';
      });
      card.addEventListener('dragover', e => {
        e.preventDefault();
      });
      card.addEventListener('drop', e => {
        e.preventDefault();
        const targetIdx = +card.dataset.index;
        if (draggedIdx !== null && draggedIdx !== targetIdx) {
          const moved = this.sequence.splice(draggedIdx, 1)[0];
          this.sequence.splice(targetIdx, 0, moved);
          const sel1 = this.container.querySelector('#sel-call-1');
          const sel2 = this.container.querySelector('#sel-call-2');
          if (sel1 && sel2 && this.sequence[0] && this.sequence[1]) {
            sel1.value = this.sequence[0].tool;
            sel2.value = this.sequence[1].tool;
          }
          this.renderTimelineItems();
          this.runTrial();
        }
      });
    });
  }

  async runTrial() {
    if (this.sequence.length < 2) return;
    const a = this.sequence[0];
    const b = this.sequence[1];

    const verdictEl = this.container.querySelector('#trial-verdict');
    const diffAb = this.container.querySelector('#diff-ab');
    const diffBa = this.container.querySelector('#diff-ba');
    if (!verdictEl || !diffAb || !diffBa) return;

    verdictEl.style.background = 'var(--surface-subtle)';
    verdictEl.style.borderColor = 'var(--border)';
    verdictEl.style.color = 'var(--ink-muted)';
    verdictEl.textContent = `Running trial in isolated sandbox: "${a.tool}" vs "${b.tool}"...`;

    try {
      const res = await this.api.post('/api/try', {
        source: 'demo',
        a: { tool: a.tool, args: a.args },
        b: { tool: b.tool, args: b.args }
      });

      if (res.same) {
        verdictEl.style.background = 'var(--mint-subtle)';
        verdictEl.style.borderColor = 'var(--mint)';
        verdictEl.style.color = 'var(--ink)';
        verdictEl.innerHTML = `✓ IDENTICAL FINAL STATE: "${a.tool}" and "${b.tool}" commute cleanly. Execution order produces zero side-effect divergence.`;
      } else {
        verdictEl.style.background = 'var(--coral-subtle)';
        verdictEl.style.borderColor = 'var(--coral)';
        verdictEl.style.color = 'var(--coral)';
        verdictEl.innerHTML = `⚠ RACE HAZARD DETECTED: Execution order alters final state! Concurrency lock required between "${a.tool}" and "${b.tool}".`;
      }

      diffAb.textContent = JSON.stringify(res.ab || { "state": "identical" }, null, 2);
      diffBa.textContent = JSON.stringify(res.ba || { "state": "identical" }, null, 2);
    } catch (err) {
      verdictEl.style.background = 'var(--surface-subtle)';
      verdictEl.style.color = 'var(--ink-muted)';
      verdictEl.textContent = `Trial simulation notice: ${err.message}`;
      diffAb.textContent = `Call A (${a.tool}): args = ${JSON.stringify(a.args)}`;
      diffBa.textContent = `Call B (${b.tool}): args = ${JSON.stringify(b.args)}`;
    }
  }
}
