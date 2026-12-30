/**
 * Probe Runner Component
 * Manages tool source selection, streaming execution via SSE (/api/run/stream),
 * cancellation via (/api/cancel), and progress animations.
 */

export class ProbeRunner {
  constructor(container, apiClient, onComplete) {
    this.container = container;
    this.api = apiClient;
    this.onComplete = onComplete;
    this.activeStream = null;
    this.isRunning = false;

    this.render();
  }

  render() {
    this.container.innerHTML = `
      <div class="instrument-card">
        <div class="card-header">
          <div>
            <h3>Probe Tool Contracts</h3>
            <p style="font-size:12px;margin:2px 0 0">Run sandbox permutations to discover commutativity, idempotence, and reversibility.</p>
          </div>
          <span class="view-badge" id="runner-state-badge">READY</span>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:var(--s-3);">
          <label style="display:flex;flex-direction:column;gap:var(--s-1)">
            <span style="font-family:var(--font-mono);font-size:11px;font-weight:700">TARGET SOURCE</span>
            <select id="src-type" style="padding:8px 12px;border:1.5px solid var(--border);border-radius:var(--radius-sm);background:var(--surface);font-family:var(--font-mono);font-size:13px">
              <option value="demo">Built-in Demo Tools (VFS + SQLite)</option>
              <option value="mcp">MCP Server (stdio JSON-RPC)</option>
              <option value="file">Python Tools File (*.py)</option>
            </select>
          </label>

          <label id="opt-mcp" style="display:none;flex-direction:column;gap:var(--s-1)">
            <span style="font-family:var(--font-mono);font-size:11px;font-weight:700">MCP COMMAND</span>
            <input id="src-mcp" placeholder="python3 demo_mcp_server.py" style="padding:8px 12px;border:1.5px solid var(--border);border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:13px">
          </label>

          <label id="opt-file" style="display:none;flex-direction:column;gap:var(--s-1)">
            <span style="font-family:var(--font-mono);font-size:11px;font-weight:700">TOOLS FILE PATH</span>
            <input id="src-file" placeholder="examples/my_tools.py" style="padding:8px 12px;border:1.5px solid var(--border);border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:13px">
          </label>

          <label style="display:flex;flex-direction:column;gap:var(--s-1)">
            <span style="font-family:var(--font-mono);font-size:11px;font-weight:700">SAMPLES PER PAIR (K)</span>
            <input id="src-k" type="number" min="1" max="50" value="12" style="padding:8px 12px;border:1.5px solid var(--border);border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:13px">
          </label>
        </div>

        <div id="progress-panel" style="display:none;flex-direction:column;gap:var(--s-2);padding:var(--s-3);background:var(--surface-subtle);border:1px solid var(--border);border-radius:var(--radius-sm)">
          <div style="display:flex;justify-content:space-between;align-items:center;font-family:var(--font-mono);font-size:12px">
            <span id="progress-label">Probing tool pairs...</span>
            <span id="progress-pct">0%</span>
          </div>
          <div style="width:100%;height:8px;background:var(--paper);border:1px solid var(--border);border-radius:2px;overflow:hidden">
            <div id="progress-bar" style="width:0%;height:100%;background:var(--ink);transition:width 0.15s ease"></div>
          </div>
          <div id="progress-stream-log" style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);max-height:60px;overflow-y:auto"></div>
        </div>

        <div id="runner-error" style="display:none;padding:10px 14px;background:var(--coral-subtle);border:1.5px solid var(--coral);border-radius:var(--radius-sm);font-family:var(--font-mono);font-size:12px;color:var(--coral)"></div>

        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:var(--s-2);border-top:1px solid var(--border-light)">
          <div style="display:flex;gap:var(--s-2)">
            <button class="btn primary" id="btn-start-probe">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
              Execute Probe Run
            </button>
            <button class="btn danger" id="btn-cancel-probe" style="display:none">Cancel Run</button>
          </div>
          <span style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted)">
            Isolated throwaway scratch sandboxes
          </span>
        </div>
      </div>
    `;

    const srcType = this.container.querySelector('#src-type');
    const optMcp = this.container.querySelector('#opt-mcp');
    const optFile = this.container.querySelector('#opt-file');
    srcType.onchange = () => {
      optMcp.style.display = srcType.value === 'mcp' ? 'flex' : 'none';
      optFile.style.display = srcType.value === 'file' ? 'flex' : 'none';
    };

    this.container.querySelector('#btn-start-probe').onclick = () => this.startRun();
    this.container.querySelector('#btn-cancel-probe').onclick = () => this.cancelRun();
  }

  async startRun() {
    if (this.isRunning) return;
    this.isRunning = true;

    const srcType = this.container.querySelector('#src-type').value;
    const mcp = this.container.querySelector('#src-mcp').value.trim();
    const filePath = this.container.querySelector('#src-file').value.trim();
    const k = Math.max(1, Math.min(50, parseInt(this.container.querySelector('#src-k').value, 10) || 12));

    const badge = this.container.querySelector('#runner-state-badge');
    const progPanel = this.container.querySelector('#progress-panel');
    const progLabel = this.container.querySelector('#progress-label');
    const progPct = this.container.querySelector('#progress-pct');
    const progBar = this.container.querySelector('#progress-bar');
    const logBox = this.container.querySelector('#progress-stream-log');
    const errBox = this.container.querySelector('#runner-error');
    const btnStart = this.container.querySelector('#btn-start-probe');
    const btnCancel = this.container.querySelector('#btn-cancel-probe');

    badge.textContent = 'RUNNING';
    badge.style.background = 'var(--sun-subtle)';
    badge.style.color = 'var(--ink)';
    progPanel.style.display = 'flex';
    errBox.style.display = 'none';
    btnStart.style.display = 'none';
    btnCancel.style.display = 'inline-flex';
    progBar.style.width = '0%';
    progPct.textContent = '0%';
    logBox.innerHTML = '';

    let totalPairs = 0;
    let completedPairs = 0;

    const streamUrl = `/api/run/stream?source=${encodeURIComponent(srcType)}&k=${k}` +
      (mcp ? `&mcp=${encodeURIComponent(mcp)}` : '') +
      (filePath ? `&tools_path=${encodeURIComponent(filePath)}` : '') +
      `&token=${encodeURIComponent(this.api.token)}`;

    try {
      const eventSource = new EventSource(streamUrl);
      this.activeStream = eventSource;

      eventSource.addEventListener('start', e => {
        const data = JSON.parse(e.data);
        totalPairs = data.pairs_count || 1;
        progLabel.textContent = `Probing ${data.tools_count} tools (${totalPairs} pairs)...`;
      });

      eventSource.addEventListener('tool', e => {
        const data = JSON.parse(e.data);
        const div = document.createElement('div');
        div.textContent = `[Tool] ${data.name} verified: ro=${data.observed ? data.observed.ro : 'ext'}`;
        logBox.appendChild(div);
        logBox.scrollTop = logBox.scrollHeight;
      });

      eventSource.addEventListener('pair', e => {
        const data = JSON.parse(e.data);
        completedPairs++;
        const pct = Math.min(100, Math.round((completedPairs / Math.max(1, totalPairs)) * 100));
        progBar.style.width = `${pct}%`;
        progPct.textContent = `${pct}%`;
        const div = document.createElement('div');
        div.textContent = `[Pair] ${data.tool_a} + ${data.tool_b} => ${data.conflict ? 'CONFLICT' : 'COMMUTES'}`;
        logBox.appendChild(div);
        logBox.scrollTop = logBox.scrollHeight;
      });

      eventSource.addEventListener('complete', e => {
        const rep = JSON.parse(e.data);
        eventSource.close();
        this.activeStream = null;
        this.isRunning = false;
        badge.textContent = 'COMPLETE';
        badge.style.background = 'var(--mint-subtle)';
        badge.style.color = 'var(--mint)';
        btnStart.style.display = 'inline-flex';
        btnCancel.style.display = 'none';
        if (this.onComplete) this.onComplete(rep);
      });

      eventSource.addEventListener('cancel', () => {
        eventSource.close();
        this.activeStream = null;
        this.isRunning = false;
        badge.textContent = 'CANCELLED';
        badge.style.background = 'var(--surface-subtle)';
        btnStart.style.display = 'inline-flex';
        btnCancel.style.display = 'none';
      });

      eventSource.addEventListener('error', e => {
        eventSource.close();
        this.activeStream = null;
        this.isRunning = false;
        badge.textContent = 'ERROR';
        badge.style.background = 'var(--coral-subtle)';
        badge.style.color = 'var(--coral)';
        errBox.textContent = 'Stream error during probe execution. Check server logs.';
        errBox.style.display = 'block';
        btnStart.style.display = 'inline-flex';
        btnCancel.style.display = 'none';
      });
    } catch (err) {
      this.isRunning = false;
      errBox.textContent = `Execution failed: ${err.message}`;
      errBox.style.display = 'block';
      btnStart.style.display = 'inline-flex';
      btnCancel.style.display = 'none';
    }
  }

  async cancelRun() {
    try {
      await this.api.post('/api/cancel', {});
    } catch (err) {
      console.warn('Cancel request error:', err);
    }
  }
}
