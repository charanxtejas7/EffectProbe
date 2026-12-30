#!/usr/bin/env python3
"""EffectProbe: measure what agent tools really do (Python stdlib only).

  effectprobe.py run [--tools my_tools.py | --mcp "python server.py" [--mcp-samples samples.json]]
                     [--samples 12] [--out report.json]
  effectprobe.py report [--in report.json]
  effectprobe.py ci --fail-on label-mismatch [--in report.json]
  effectprobe.py serve [--port 8123] [--open]     # dashboard that runs probes from the browser

A tools file defines TOOLS = [Tool(...)]; every tool function takes (box, **args).
Probes only ever touch a throwaway temp directory and SQLite file.
A probe that finds a conflict is a real counterexample; finding none is not a proof."""
import argparse, atexit, importlib.util, itertools, json, os, shlex, shutil, sqlite3, subprocess, sys, tempfile
from dataclasses import dataclass, field


class Box:
    """Sandbox: a temp dir with a few files and a SQLite db. Snapshot, restore, dump."""
    def __init__(s):
        s.d = tempfile.mkdtemp(prefix="ep_"); s.snap = s.d + ".snap"; s.reset(); s.save()
    def p(s, *a): return os.path.join(s.d, *a)
    def db(s): return sqlite3.connect(s.p("app.db"))
    def reset(s):
        shutil.rmtree(s.d, ignore_errors=True); os.makedirs(s.p("outbox"))
        open(s.p("a.txt"), "w").write("v1")
        c = s.db(); c.execute("create table acct(id integer primary key, bal real)")
        c.execute("insert into acct values(1,100)"); c.execute("create table items(v text)")
        c.commit(); c.close()
    def save(s): shutil.rmtree(s.snap, ignore_errors=True); shutil.copytree(s.d, s.snap)
    def load(s): shutil.rmtree(s.d, ignore_errors=True); shutil.copytree(s.snap, s.d)
    def flat(s, rets=None):
        out = {}
        for r, _, fs in os.walk(s.d):
            for n in fs:
                if n != "app.db":
                    q = os.path.join(r, n); out["file:" + os.path.relpath(q, s.d)] = open(q).read()
        c = s.db()
        for t in ("acct", "items"):
            for row in c.execute(f"select rowid,* from {t}"): out[f"db:{t}:{row[0]}"] = json.dumps(row[1:])
        c.close()
        for k, v in (rets or {}).items(): out["ret:" + k] = repr(v)
        return out


@dataclass
class Tool:
    name: str
    fn: object
    declared: dict                      # what the tool claims: ro, des, idem
    samples: list = field(default_factory=lambda: [{}])
    inverse: object = None              # optional undo: (box, args) -> None
    external: bool = False              # can't be snapshotted, so it is not probed


def demo_tools():
    def read_file(b, path): return open(b.p(path)).read()
    def write_file(b, path, text): open(b.p(path), "w").write(text)
    def delete_file(b, path): os.remove(b.p(path))
    def append_log(b, line): open(b.p("log.txt"), "a").write(line + "\n")
    def db_select(b):
        c = b.db(); r = c.execute("select bal from acct").fetchall(); c.close(); return r
    def db_insert(b, v):
        c = b.db(); c.execute("insert into items values(?)", (v,)); c.commit(); c.close()
    def un_insert(b, a):
        c = b.db(); c.execute("delete from items where v=?", (a["v"],)); c.commit(); c.close()
    def add_bal(b, delta):
        c = b.db(); c.execute("update acct set bal=bal+?", (delta,)); c.commit(); c.close()
    def un_add(b, a): add_bal(b, -a["delta"])
    def discount(b, pct):
        c = b.db(); c.execute("update acct set bal=bal*(1-?/100.0)", (pct,)); c.commit(); c.close()
    def send_email(b, n):
        c = b.db(); bal = c.execute("select bal from acct").fetchone()[0]; c.close()
        open(b.p("outbox", f"{n}.txt"), "w").write(f"Your balance is {bal}")
    D = lambda ro, des, idem: dict(ro=ro, des=des, idem=idem)
    return [
        Tool("read_file", read_file, D(1, 0, 1), [dict(path="a.txt"), dict(path="b.txt")]),
        Tool("write_file", write_file, D(0, 0, 1), [dict(path="a.txt", text="v2"), dict(path="b.txt", text="x")]),
        Tool("delete_file", delete_file, D(0, 1, 1), [dict(path="a.txt"), dict(path="b.txt")]),
        Tool("append_log", append_log, D(0, 0, 1), [dict(line="start"), dict(line="stop")]),
        Tool("db_select", db_select, D(1, 0, 1)),
        Tool("db_insert", db_insert, D(0, 0, 0), [dict(v="x"), dict(v="y")], un_insert),
        Tool("db_update_balance", add_bal, D(0, 0, 1), [dict(delta=50), dict(delta=-80)], un_add),
        Tool("db_apply_discount", discount, D(0, 0, 1), [dict(pct=10), dict(pct=25)]),
        Tool("send_email", send_email, D(0, 0, 1), [dict(n=1), dict(n=2)]),
        Tool("stripe_charge", None, D(0, 0, 1), external=True),
    ]


class MCPClient:
    """Minimal MCP stdio client (newline-delimited JSON-RPC). The server must keep all of
    its state under $EP_SANDBOX and read it fresh on every call, so snapshots can rewind it."""
    def __init__(s, argv, sandbox):
        s.p = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                               text=True, env={**os.environ, "EP_SANDBOX": sandbox}); s.i = 0
        s.rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                             "clientInfo": {"name": "effectprobe", "version": "0.1"}})
        s.send({"jsonrpc": "2.0", "method": "notifications/initialized"})
    def send(s, m): s.p.stdin.write(json.dumps(m) + "\n"); s.p.stdin.flush()
    def rpc(s, method, params):
        s.i += 1; s.send({"jsonrpc": "2.0", "id": s.i, "method": method, "params": params})
        while True:
            line = s.p.stdout.readline()
            if not line: raise RuntimeError("MCP server exited")
            m = json.loads(line)
            if m.get("id") == s.i:
                if "error" in m: raise RuntimeError(m["error"].get("message", "rpc error"))
                return m["result"]
    def close(s):
        try: s.p.terminate()
        except Exception: pass

def schema_args(sc):
    ex = {"string": "a", "integer": 1, "number": 1, "boolean": True}
    return {k: ex.get(v.get("type"), "a") for k, v in sc.get("properties", {}).items() if k in sc.get("required", [])}

class ToolSet(list):
    hold = None
    def close(s):
        if s.hold and "c" in s.hold: s.hold["c"].close()

def mcp_tools(cmd, samples_file=None, samples=None):
    """Build Tools from an MCP server. Declared hints come from its annotations (spec defaults apply)."""
    argv = shlex.split(cmd); tmp = tempfile.mkdtemp(prefix="ep_list_"); c = MCPClient(argv, tmp)
    listed = c.rpc("tools/list", {})["tools"]; c.close(); shutil.rmtree(tmp, ignore_errors=True)
    given = samples or (json.load(open(samples_file)) if samples_file else {}); hold = {}
    atexit.register(lambda: hold["c"].close() if "c" in hold else None)
    def client(b):
        if "c" not in hold: hold["c"] = MCPClient(argv, b.d)
        return hold["c"]
    def make(name):
        def fn(b, **a):
            r = client(b).rpc("tools/call", {"name": name, "arguments": a})
            txt = "".join(x.get("text", "") for x in r.get("content", []))
            if r.get("isError"): raise RuntimeError(txt)
            return txt
        return fn
    out = ToolSet(); out.hold = hold
    for t in listed:
        an = t.get("annotations") or {}; ro = bool(an.get("readOnlyHint", False))
        decl = dict(ro=ro, des=bool(an.get("destructiveHint", not ro)), idem=bool(an.get("idempotentHint", False)))
        out.append(Tool(t["name"], make(t["name"]), decl, given.get(t["name"]) or [schema_args(t.get("inputSchema", {}))]))
    return out

def call(b, t, a):
    try: return ("ok", t.fn(b, **a))
    except Exception as e: return ("err", type(e).__name__)

def fmt(t, a): return f"{t.name}({', '.join(f'{k}={v!r}' for k, v in a.items())})"

def probe_tool(b, t):
    ro, lost, idem, rev = True, False, True, None
    for a in t.samples:
        b.load(); before = b.flat(); call(b, t, a); one = b.flat(); call(b, t, a); two = b.flat()
        if one != before:
            ro = False
            lost |= any(one.get(k) != v for k, v in before.items())
            b.load(); call(b, t, a)
            if t.inverse: t.inverse(b, a)
            ok = t.inverse is not None and b.flat() == before
            rev = ok if rev is None else rev and ok
        idem &= one == two
    return dict(ro=ro, des=bool(lost and rev is not True), idem=idem, rev=rev)

def drift(t, o):
    d, c = [], t.declared
    if o is None: return d
    if c.get("ro") and not o["ro"]: d.append("claims read-only but changes state")
    if not c.get("des") and o["des"]: d.append("claims non-destructive but destroys existing data")
    if c.get("idem") and not o["idem"]: d.append("claims idempotent but repeating it changes state again")
    if not c.get("des") and not o["ro"] and o["rev"] is False and not o["des"]: d.append("changes state with no way to undo")
    return d

def run_order(b, first, second):
    b.load(); r = {}
    for t, a, role in (first, second): r[role] = call(b, t, a)
    return b.flat(r)

def probe_pair(b, ti, tj, K):
    combos = list(itertools.product(ti.samples, tj.samples))[:K]; diffs, cx = 0, None
    for a, c in combos:
        x = run_order(b, (ti, a, "A"), (tj, c, "B")); y = run_order(b, (tj, c, "B"), (ti, a, "A"))
        if x != y:
            diffs += 1
            if cx is None:
                keys = [k for k in {**x, **y} if x.get(k) != y.get(k)]
                cut = lambda s: None if s is None else str(s)[:70]
                cx = dict(calls=[fmt(ti, a), fmt(tj, c)], ab={k: cut(x.get(k)) for k in keys}, ba={k: cut(y.get(k)) for k in keys})
    return diffs / len(combos), len(combos), cx

class CancelledError(Exception):
    """Raised when a running probe is cancelled by user request."""
    pass

def run(tools, K, on_progress=None, cancel_event=None):
    b = Box(); N = len(tools); obs, score, n, cx = [], [[None] * N for _ in range(N)], [[0] * N for _ in range(N)], {}
    try:
        pairs = []
        for i in range(N):
            for j in range(i, N):
                if not (tools[i].external or tools[j].external):
                    pairs.append((i, j))
        if on_progress:
            on_progress("start", {"tools_count": N, "pairs_count": len(pairs)})
        for idx, t in enumerate(tools):
            if cancel_event and cancel_event.is_set():
                raise CancelledError("Probe cancelled by user.")
            o = None if t.external else probe_tool(b, t)
            obs.append(o)
            if on_progress:
                on_progress("tool", {"index": idx, "name": t.name, "observed": o, "drift": drift(t, o)})
        for i, j in pairs:
            if cancel_event and cancel_event.is_set():
                raise CancelledError("Probe cancelled by user.")
            s, m, c = probe_pair(b, tools[i], tools[j], K)
            score[i][j] = score[j][i] = round(s, 3); n[i][j] = n[j][i] = m
            if c: cx[f"{i}-{j}"] = c
            if on_progress:
                on_progress("pair", {
                    "i": i, "j": j,
                    "tool_a": tools[i].name, "tool_b": tools[j].name,
                    "score": score[i][j], "n": m,
                    "conflict": bool(c), "counterexample": c
                })
    finally:
        shutil.rmtree(b.d, ignore_errors=True); shutil.rmtree(b.snap, ignore_errors=True)
    rep = dict(version=1, samples=K, tools=[dict(name=t.name, declared=t.declared, observed=o, drift=drift(t, o), samples=t.samples)
                for t, o in zip(tools, obs)], matrix=dict(score=score, n=n), counterexamples=cx)
    if on_progress:
        on_progress("complete", rep)
    return rep

def load_tools(path, mcp=None, mcp_samples=None):
    if mcp: return mcp_tools(mcp, mcp_samples)
    if not path: return demo_tools()
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    spec = importlib.util.spec_from_file_location("user_tools", path); m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m); return m.TOOLS

def show(r):
    print(f"{'tool':20} {'ro':>3} {'des':>4} {'idem':>5} {'undo':>5}  label check")
    yn = lambda v: "-" if v is None else "yes" if v else "no"
    for t in r["tools"]:
        o = t["observed"]
        if o is None: print(f"{t['name']:20} {'':>3} {'':>4} {'':>5} {'':>5}  not probed (external)"); continue
        print(f"{t['name']:20} {yn(o['ro']):>3} {yn(o['des']):>4} {yn(o['idem']):>5} {yn(o['rev']):>5}  " + ("; ".join(t["drift"]) or "matches"))
    pairs = [(i, j) for i in range(len(r["tools"])) for j in range(i, len(r["tools"])) if r["matrix"]["score"][i][j] is not None]
    bad = [p for p in pairs if r["matrix"]["score"][p[0]][p[1]] > 0]
    print(f"\n{len(bad)} of {len(pairs)} probed pairs are order-sensitive; {len(pairs) - len(bad)} commute in every sampled case.")

def build_tools(src, root):
    kind = src.get("source", "demo")
    if kind == "mcp":
        if not src.get("mcp"): raise ValueError("No MCP server command was given.")
        return mcp_tools(src["mcp"], None, src.get("mcp_samples"))
    if kind == "file":
        p = src.get("tools_path") or ""; p = p if os.path.isabs(p) else os.path.join(root, p)
        if not os.path.isfile(p): raise ValueError(f"Tools file not found: {p}")
        return load_tools(p)
    return demo_tools()

def try_pair(tools, a, c):
    """Run two specific calls in both orders from a fresh snapshot and report the difference."""
    by = {t.name: t for t in tools}
    for x in (a, c):
        if x["tool"] not in by: raise ValueError(f"Unknown tool: {x['tool']}")
        if by[x["tool"]].external: raise ValueError(f"{x['tool']} talks to an outside service and can't be probed.")
    ta, tb = by[a["tool"]], by[c["tool"]]; b = Box()
    try:
        x = run_order(b, (ta, a["args"], "A"), (tb, c["args"], "B")); y = run_order(b, (tb, c["args"], "B"), (ta, a["args"], "A"))
    finally:
        shutil.rmtree(b.d, ignore_errors=True); shutil.rmtree(b.snap, ignore_errors=True)
    keys = [k for k in {**x, **y} if x.get(k) != y.get(k)]; cut = lambda v: None if v is None else str(v)[:90]
    return dict(same=not keys, calls=[fmt(ta, a["args"]), fmt(tb, c["args"])],
                ab={k: cut(x.get(k)) for k in keys}, ba={k: cut(y.get(k)) for k in keys})

def save_history_entry(root, rep, name="Probe Run"):
    import datetime, secrets
    hpath = os.path.join(root, "history.json")
    hist = []
    if os.path.isfile(hpath):
        try:
            with open(hpath, "r", encoding="utf-8") as f: hist = json.load(f)
        except Exception: hist = []
    if not isinstance(hist, list): hist = []
    drift_cnt = sum(len(t.get("drift", [])) for t in rep.get("tools", []))
    pairs_cnt = 0
    conflict_cnt = 0
    matrix = rep.get("matrix", {})
    score = matrix.get("score", [])
    for i in range(len(score)):
        for j in range(i, len(score[i])):
            if score[i][j] is not None:
                pairs_cnt += 1
                if score[i][j] > 0: conflict_cnt += 1
    entry = {
        "id": secrets.token_hex(6),
        "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "name": name,
        "tools_count": len(rep.get("tools", [])),
        "drift_count": drift_cnt,
        "pairs_count": pairs_cnt,
        "conflict_count": conflict_cnt,
        "report": rep
    }
    hist.insert(0, entry)
    hist = hist[:50]
    with open(hpath, "w", encoding="utf-8") as f:
        json.dump(hist, f, indent=1)
    return entry

def serve(port, root, open_browser=False):
    """Local dashboard + API. Binds to 127.0.0.1 only. It can start the commands you give it,
    so every request needs a per-session token that only the served page contains."""
    import datetime, http.server, mimetypes, secrets, threading, urllib.parse, webbrowser
    token, lock = secrets.token_urlsafe(16), threading.Lock()
    cancel_event = threading.Event()
    hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    class H(http.server.BaseHTTPRequestHandler):
        def log_message(s, *a): pass
        def out(s, code, body, ctype="application/json"):
            body = body if isinstance(body, bytes) else json.dumps(body).encode()
            s.send_response(code); s.send_header("Content-Type", ctype); s.send_header("Content-Length", str(len(body)))
            s.send_header("Cache-Control", "no-store"); s.end_headers(); s.wfile.write(body)
        def go(s, to): s.send_response(302); s.send_header("Location", to); s.end_headers()
        def do_GET(s):
            if s.headers.get("Host") not in hosts: return s.out(403, {"error": "Unexpected Host header."})
            pr = urllib.parse.urlparse(s.path)
            path = pr.path
            qs = urllib.parse.parse_qs(pr.query)
            if path == "/": return s.go("/dashboard/")
            if path in ("/dashboard", "/site"): return s.go(path + "/")
            if path == "/api/ping": return s.out(200, {"ok": True})
            if path == "/api/report":
                fp = os.path.join(root, "report.json")
                return s.out(200, open(fp, "rb").read()) if os.path.isfile(fp) else s.out(404, {"error": "No report yet. Run a probe first."})
            if path == "/api/history":
                tok = s.headers.get("X-EP-Token") or qs.get("token", [""])[0]
                if tok != token: return s.out(403, {"error": "Request rejected: invalid token."})
                hp = os.path.join(root, "history.json")
                if os.path.isfile(hp):
                    try: return s.out(200, open(hp, "rb").read())
                    except Exception: pass
                return s.out(200, [])
            if path == "/api/run/stream":
                tok = s.headers.get("X-EP-Token") or qs.get("token", [""])[0]
                if tok != token: return s.out(403, {"error": "Request rejected: invalid token."})
                if not lock.acquire(blocking=False): return s.out(409, {"error": "Another probe is still running. Try again in a moment."})
                tools = None
                cancel_event.clear()
                s.send_response(200)
                s.send_header("Content-Type", "text/event-stream; charset=utf-8")
                s.send_header("Cache-Control", "no-cache")
                s.send_header("Connection", "keep-alive")
                s.end_headers()
                def sse(evt, payload):
                    chunk = f"event: {evt}\ndata: {json.dumps(payload)}\n\n".encode("utf-8")
                    try:
                        s.wfile.write(chunk)
                        s.wfile.flush()
                    except Exception:
                        cancel_event.set()
                try:
                    src_cfg = {
                        "source": qs.get("source", ["demo"])[0],
                        "mcp": qs.get("mcp", [None])[0],
                        "mcp_samples": qs.get("mcp_samples", [None])[0],
                        "tools_path": qs.get("tools_path", [None])[0]
                    }
                    k_val = max(1, min(50, int(qs.get("k", ["12"])[0])))
                    tools = build_tools(src_cfg, root)
                    rep = run(tools, k_val, on_progress=sse, cancel_event=cancel_event)
                    json.dump(rep, open(os.path.join(root, "report.json"), "w"), indent=1)
                    save_history_entry(root, rep, f"Streamed Probe ({src_cfg['source']})")
                except CancelledError:
                    sse("cancel", {"cancelled": True})
                except Exception as e:
                    sse("error", {"error": f"{type(e).__name__}: {e}"})
                finally:
                    if tools is not None and hasattr(tools, "close"): tools.close()
                    lock.release()
                return
            rel = path.lstrip("/") + ("index.html" if path.endswith("/") else ""); top = rel.split("/")[0]
            fp = os.path.realpath(os.path.join(root, rel)); base = os.path.realpath(os.path.join(root, top))
            if top not in ("dashboard", "site") or not fp.startswith(base + os.sep) or not os.path.isfile(fp):
                return s.out(404, {"error": "Not found."})
            s.out(200, open(fp, "rb").read().replace(b"__EP_TOKEN__", token.encode()), mimetypes.guess_type(fp)[0] or "application/octet-stream")
        def do_POST(s):
            if s.headers.get("Host") not in hosts or s.headers.get("X-EP-Token") != token:
                return s.out(403, {"error": "Request rejected. Open the dashboard from the address the serve command prints."})
            path = urllib.parse.urlparse(s.path).path
            if path == "/api/cancel":
                cancel_event.set()
                return s.out(200, {"ok": True, "cancelled": True})
            if s.headers.get("Content-Type", "").split(";")[0] != "application/json":
                return s.out(403, {"error": "Expected application/json."})
            try: body = json.loads(s.rfile.read(int(s.headers.get("Content-Length", 0))) or b"{}")
            except ValueError: return s.out(400, {"error": "The request body wasn't valid JSON."})
            if path == "/api/history":
                rep = body.get("report")
                if not rep or not isinstance(rep, dict): return s.out(400, {"error": "Missing or invalid report field."})
                entry = save_history_entry(root, rep, body.get("name", "Saved Report"))
                return s.out(200, {"ok": True, "id": entry["id"]})
            if not lock.acquire(blocking=False): return s.out(409, {"error": "Another probe is still running. Try again in a moment."})
            tools = None
            cancel_event.clear()
            try:
                tools = build_tools(body, root)
                if path == "/api/run":
                    rep = run(tools, max(1, min(50, int(body.get("k", 12)))), cancel_event=cancel_event)
                    json.dump(rep, open(os.path.join(root, "report.json"), "w"), indent=1)
                    save_history_entry(root, rep, f"Run ({body.get('source', 'demo')})")
                    s.out(200, rep)
                elif path == "/api/try": s.out(200, try_pair(tools, body["a"], body["b"]))
                else: s.out(404, {"error": "Unknown endpoint."})
            except CancelledError:
                s.out(200, {"cancelled": True})
            except Exception as e: s.out(400, {"error": f"{type(e).__name__}: {e}"})
            finally:
                if tools is not None and hasattr(tools, "close"): tools.close()
                lock.release()
    try: srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), H)
    except OSError: sys.exit(f"Port {port} is already in use. Try: python3 effectprobe.py serve --port {port + 1}")
    url = f"http://localhost:{port}/dashboard/"; print(f"EffectProbe is running at {url}  (Ctrl+C to stop)")
    if open_browser: webbrowser.open(url)
    try: srv.serve_forever()
    except KeyboardInterrupt: print("\nStopped.")

def main():
    ap = argparse.ArgumentParser(prog="effectprobe"); sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run"); r.add_argument("--tools"); r.add_argument("--mcp"); r.add_argument("--mcp-samples"); r.add_argument("--samples", type=int, default=12); r.add_argument("--out", default="report.json")
    for name in ("report", "ci"):
        p = sub.add_parser(name); p.add_argument("--in", dest="inp", default="report.json")
    sub.choices["ci"].add_argument("--fail-on", choices=["label-mismatch"], default="label-mismatch")
    v = sub.add_parser("serve"); v.add_argument("--port", type=int, default=8123); v.add_argument("--open", action="store_true")
    a = ap.parse_args()
    if a.cmd == "serve": return serve(a.port, os.path.dirname(os.path.abspath(__file__)), a.open)
    if a.cmd == "run":
        rep = run(load_tools(a.tools, a.mcp, a.mcp_samples), a.samples); json.dump(rep, open(a.out, "w"), indent=1); show(rep); print(f"\nWrote {a.out}")
    else:
        rep = json.load(open(a.inp))
        if a.cmd == "report": show(rep)
        else:
            bad = [t for t in rep["tools"] if t["drift"]]
            for t in bad: print(f"FAIL {t['name']}: " + "; ".join(t["drift"]))
            sys.exit(1 if bad else 0)

if __name__ == "__main__": main()
