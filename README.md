# EffectProbe

Probe what agent tools *really* do. EffectProbe runs each tool in a throwaway sandbox (a temp
directory plus a SQLite file) and measures three things:

| Question | How it is probed |
|---|---|
| Can it be undone? | Snapshot, call, run the tool's inverse, compare with the snapshot |
| Is it safe to repeat? | Compare the state after one call with the state after two identical calls |
| Can order change the result? | For each pair, run A then B and B then A from the same snapshot and compare state and return values |

It then compares the results with what each tool *claims* and reports mismatches. Python 3.9+, standard library only.

## Run it from the browser
```bash
python3 effectprobe.py serve --open        # or: serve --port 8123
```
Run this from the project folder. The dashboard then lets you **probe your tools** (built-in demo, an MCP
server command, or a Python tools file) and **try two calls** with your own arguments in both orders.
Results are saved to `report.json` and can be downloaded from the page.

Security: the server binds to `127.0.0.1` only. Because it can start the commands you type, every request
needs a per-session token that only the served page contains, and unexpected `Host` headers are rejected.
Never expose it on a network.

## Quick start
```bash
python effectprobe.py run --out report.json        # built-in demo tools
python effectprobe.py report                       # print the table
python effectprobe.py ci --fail-on label-mismatch  # exit 1 on any mismatch
```
Open `site/index.html` in any browser for the live interactive sandbox prober, or `dashboard/index.html` to explore the commutativity matrix, counterexamples, safe parallel batches and contract exports. Both work 100% offline with zero dependencies!

## Probe your own tools
**Python functions:** copy `examples/my_tools.py`. Each tool is `fn(box, **args)`; use `box.p("file")`
for paths and `box.db()` for the sandbox SQLite connection. Give each tool a few argument
`samples` and, if it can be undone, an `inverse`.
```bash
python effectprobe.py run --tools examples/my_tools.py
```
**MCP servers (stdio):**
```bash
python effectprobe.py run --mcp "python demo_mcp_server.py" --mcp-samples examples/mcp_samples.json
```
The server must keep **all** state under `$EP_SANDBOX` and read it fresh on every call, so snapshots can
rewind it. Declared hints come from the server's annotations (MCP spec defaults apply). Without a samples
file, arguments are generated from the input schema, which is crude: provide real samples.

## What the results mean
- A conflict is a real counterexample. "Commutes" only means no counterexample was found in the
  sampled cases, never a proof. More and better samples raise confidence.
- Tools marked `external=True` (anything that can't be snapshotted) are reported as *not probed*.
- A tool with no `inverse` that changes state is reported as having no way to undo.
- Run probes only against sandboxes, never against production systems.

## Layout
```
effectprobe.py        engine + CLI + local server (probes, MCP client, report, ci, stream, history)
demo_mcp_server.py    tiny MCP server with deliberately optimistic annotations
examples/             my_tools.py, mcp_samples.json, sample_report.json
tests/                unit test suite (python3 -m unittest discover -s tests)
dashboard/            precision lab instrument dashboard (ES modules, Three.js constellation)
  index.html          application shell & left rail navigation
  app.js              router, command palette, state management
  style.css           lab instrument tokens (OKLCH, 8px rhythm, hard shadows)
  components/         constellation, matrix, probe-runner, inspector, replay, compare, simulator, export
  vendor/             locally vendored Three.js ES module
site/                 product landing page & 3D showcase
.github/workflows/    CI that fails on label mismatch
```

## Not built yet
A live proxy that enforces the parallel batches, HTTP/OpenAPI adapters, schema-driven argument
generation, and an interleaving timeline view. Licence: add the official Apache-2.0 text as `LICENSE`.
