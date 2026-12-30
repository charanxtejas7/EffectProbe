/**
 * Export & CI Contract Generator Component
 * Generates verified JSON contracts, Markdown reports, CLI commands, and GitHub Actions CI files.
 */

export class ContractExporter {
  constructor(container) {
    this.container = container;
    this.report = null;
    this.activeTab = 'json';
    this.render();
  }

  loadReport(report) {
    this.report = report;
    this.render();
  }

  getContractJson() {
    if (!this.report) return '{}';
    const contract = {
      version: 1,
      generated_at: new Date().toISOString(),
      tools: (this.report.tools || []).map(t => ({
        name: t.name,
        verified_contract: {
          read_only: t.observed ? t.observed.ro : null,
          destructive: t.observed ? t.observed.des : null,
          idempotent: t.observed ? t.observed.idem : null,
          reversible: t.observed ? t.observed.rev : null
        },
        drift: t.drift || []
      })),
      matrix: this.report.matrix || {}
    };
    return JSON.stringify(contract, null, 2);
  }

  getMarkdownReport() {
    if (!this.report) return '# EffectProbe Report\nNo data.';
    const tools = this.report.tools || [];
    let md = `# EffectProbe Tool Contract Report\n\n`;
    md += `Generated: ${new Date().toUTCString()}\n\n`;
    md += `| Tool | Read-Only | Destructive | Idempotent | Reversible | Label Check |\n`;
    md += `| :--- | :--- | :--- | :--- | :--- | :--- |\n`;
    tools.forEach(t => {
      const o = t.observed;
      md += `| \`${t.name}\` | ${o ? (o.ro ? 'Yes' : 'No') : '—'} | ${o ? (o.des ? 'Yes' : 'No') : '—'} | ${o ? (o.idem ? 'Yes' : 'No') : '—'} | ${o ? (o.rev === true ? 'Yes' : o.rev === false ? 'No' : '—') : '—'} | ${t.drift && t.drift.length ? t.drift.join('; ') : 'Matches'} |\n`;
    });
    return md;
  }

  getCiCommand() {
    return `python3 effectprobe.py ci --in report.json --fail-on label-mismatch`;
  }

  getGithubWorkflow() {
    return `name: Tool Contract Verification
on: [push, pull_request]

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.11"
      - name: Run EffectProbe
        run: |
          python effectprobe.py run --out report.json
          python effectprobe.py ci --fail-on label-mismatch
`;
  }

  render() {
    this.container.innerHTML = `
      <div class="instrument-card">
        <div class="card-header">
          <div>
            <h3>Contract Export & CI Enforcement</h3>
            <p style="font-size:12px;margin:2px 0 0">Export verified behavioral schemas or copy CI pipeline enforcement configurations.</p>
          </div>
          <div style="display:flex;gap:var(--s-2)">
            <button class="btn sm" id="btn-copy-export">Copy to Clipboard</button>
            <button class="btn sm alt" id="btn-download-file">Download File</button>
          </div>
        </div>

        <div class="toggle-group" id="export-tabs">
          <button class="toggle-btn ${this.activeTab === 'json' ? 'active' : ''}" data-tab="json">Contract JSON</button>
          <button class="toggle-btn ${this.activeTab === 'markdown' ? 'active' : ''}" data-tab="markdown">Markdown Report</button>
          <button class="toggle-btn ${this.activeTab === 'ci' ? 'active' : ''}" data-tab="ci">CI CLI Command</button>
          <button class="toggle-btn ${this.activeTab === 'github' ? 'active' : ''}" data-tab="github">GitHub Actions</button>
        </div>

        <div style="background:var(--surface-subtle);border:1.5px solid var(--border);border-radius:var(--radius-sm);overflow:hidden">
          <pre id="export-code-display" style="padding:var(--s-3);font-family:var(--font-mono);font-size:12px;margin:0;max-height:420px;overflow-y:auto;white-space:pre-wrap"></pre>
        </div>
      </div>
    `;

    this.container.querySelectorAll('#export-tabs .toggle-btn').forEach(btn => {
      btn.onclick = () => {
        this.activeTab = btn.dataset.tab;
        this.container.querySelectorAll('#export-tabs .toggle-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.updateCodeDisplay();
      };
    });

    this.container.querySelector('#btn-copy-export').onclick = async () => {
      const code = this.container.querySelector('#export-code-display').textContent;
      const btn = this.container.querySelector('#btn-copy-export');
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(code);
        } else {
          throw new Error('Clipboard API unavailable');
        }
      } catch (err) {
        try {
          const ta = document.createElement('textarea');
          ta.value = code;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        } catch (e) {}
      }
      btn.textContent = 'Copied!';
      setTimeout(() => btn.textContent = 'Copy to Clipboard', 1500);
    };

    this.container.querySelector('#btn-download-file').onclick = () => {
      const code = this.container.querySelector('#export-code-display').textContent;
      const isJson = this.activeTab === 'json';
      const isMd = this.activeTab === 'markdown';
      const filename = isJson ? 'contract.json' : isMd ? 'report.md' : 'workflow.yml';
      const blob = new Blob([code], { type: isJson ? 'application/json' : 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    };

    this.updateCodeDisplay();
  }

  updateCodeDisplay() {
    const el = this.container.querySelector('#export-code-display');
    if (!el) return;
    if (this.activeTab === 'json') el.textContent = this.getContractJson();
    else if (this.activeTab === 'markdown') el.textContent = this.getMarkdownReport();
    else if (this.activeTab === 'ci') el.textContent = this.getCiCommand();
    else if (this.activeTab === 'github') el.textContent = this.getGithubWorkflow();
  }
}
