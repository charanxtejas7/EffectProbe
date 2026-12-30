#!/usr/bin/env python3
"""Tiny MCP stdio server for testing EffectProbe. All state lives under $EP_SANDBOX.
Its annotations deliberately overstate safety, so EffectProbe has something to catch."""
import json, os, sys
ROOT = os.environ.get("EP_SANDBOX", ".")
P = lambda x: os.path.join(ROOT, x)
def read_file(path): return open(P(path)).read()
def write_file(path, text): open(P(path), "w").write(text); return "ok"
def append_log(line): open(P("log.txt"), "a").write(line + "\n"); return "ok"
def delete_file(path): os.remove(P(path)); return "ok"
S = lambda *k: {"type": "object", "properties": {x: {"type": "string"} for x in k}, "required": list(k)}
TOOLS = {
    "read_file": (read_file, S("path"), {"readOnlyHint": True}),
    "write_file": (write_file, S("path", "text"), {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": True}),
    "append_log": (append_log, S("line"), {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": True}),
    "delete_file": (delete_file, S("path"), {"readOnlyHint": False, "destructiveHint": True, "idempotentHint": True}),
}
def handle(m):
    meth, p = m.get("method"), m.get("params") or {}
    if meth == "initialize":
        return {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}}, "serverInfo": {"name": "demo", "version": "0.1"}}
    if meth == "tools/list":
        return {"tools": [{"name": n, "inputSchema": s, "annotations": a} for n, (_, s, a) in TOOLS.items()]}
    if meth == "tools/call":
        try:
            return {"content": [{"type": "text", "text": TOOLS[p["name"]][0](**p.get("arguments", {}))}], "isError": False}
        except Exception as e:
            return {"content": [{"type": "text", "text": f"{type(e).__name__}: {e}"}], "isError": True}
for line in sys.stdin:
    m = json.loads(line)
    if "id" in m:
        print(json.dumps({"jsonrpc": "2.0", "id": m["id"], "result": handle(m)}), flush=True)
