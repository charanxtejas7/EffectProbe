"""Vercel WSGI entrypoint for EffectProbe.

Serves the static dashboard/ and site/ UIs alongside the EffectProbe API
without requiring any third-party Python web framework.
"""

import json
import mimetypes
import os
import tempfile
import urllib.parse

import effectprobe as ep

ROOT = os.path.dirname(os.path.abspath(__file__))
VERCEL_TOKEN = os.environ.get("EP_VERCEL_TOKEN", "ep-vercel-session")
HISTORY_PATH = os.path.join(tempfile.gettempdir(), "ep_vercel_history.json")


def _json_response(start_response, status_code, payload, content_type="application/json"):
    status_map = {
        200: "200 OK",
        302: "302 Found",
        400: "400 Bad Request",
        403: "403 Forbidden",
        404: "404 Not Found",
        405: "405 Method Not Allowed",
    }
    body = payload if isinstance(payload, bytes) else json.dumps(payload).encode("utf-8")
    headers = [
        ("Content-Type", content_type),
        ("Content-Length", str(len(body))),
        ("Cache-Control", "no-store"),
    ]
    start_response(status_map.get(status_code, f"{status_code} OK"), headers)
    return [body]


def _redirect(start_response, location):
    start_response("302 Found", [("Location", location), ("Content-Length", "0")])
    return [b""]


def _load_history():
    if os.path.isfile(HISTORY_PATH):
        try:
            with open(HISTORY_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, list):
                    return data
        except Exception:
            pass
    return []


def _save_history(report, name="Run"):
    history = _load_history()
    entry = {
        "id": f"run-{len(history) + 1}",
        "name": name,
        "timestamp": ep.datetime.datetime.now(ep.datetime.timezone.utc).isoformat()
        if hasattr(ep, "datetime")
        else "",
        "report": report,
    }
    history.insert(0, entry)
    history = history[:50]
    try:
        with open(HISTORY_PATH, "w", encoding="utf-8") as f:
            json.dump(history, f, indent=1)
    except Exception:
        pass
    return entry


def app(environ, start_response):
    method = environ.get("REQUEST_METHOD", "GET").upper()
    path = environ.get("PATH_INFO", "/") or "/"
    query = urllib.parse.parse_qs(environ.get("QUERY_STRING", ""))

    if method == "GET":
        if path == "/":
            return _redirect(start_response, "/dashboard/")
        if path in ("/dashboard", "/site"):
            return _redirect(start_response, path + "/")
        if path == "/api/ping":
            return _json_response(start_response, 200, {"ok": True})
        if path == "/api/report":
            for candidate in ("report.json", os.path.join("examples", "sample_report.json")):
                fp = os.path.join(ROOT, candidate)
                if os.path.isfile(fp):
                    with open(fp, "rb") as f:
                        return _json_response(start_response, 200, f.read())
            return _json_response(start_response, 404, {"error": "No report yet. Run a probe first."})
        if path == "/api/history":
            return _json_response(start_response, 200, _load_history())
        if path == "/api/run/stream":
            chunks = []

            def sse(evt, payload):
                chunks.append(f"event: {evt}\ndata: {json.dumps(payload)}\n\n".encode("utf-8"))

            tools = None
            try:
                src_cfg = {
                    "source": query.get("source", ["demo"])[0],
                    "mcp": query.get("mcp", [None])[0],
                    "mcp_samples": query.get("mcp_samples", [None])[0],
                    "tools_path": query.get("tools_path", [None])[0],
                }
                k_val = max(1, min(50, int(query.get("k", ["12"])[0])))
                tools = ep.build_tools(src_cfg, ROOT)
                rep = ep.run(tools, k_val, on_progress=sse)
                _save_history(rep, f"Streamed Probe ({src_cfg['source']})")
            except Exception as exc:
                sse("error", {"error": f"{type(exc).__name__}: {exc}"})
            finally:
                if tools is not None and hasattr(tools, "close"):
                    tools.close()

            body = b"".join(chunks)
            start_response(
                "200 OK",
                [
                    ("Content-Type", "text/event-stream; charset=utf-8"),
                    ("Cache-Control", "no-cache"),
                    ("Content-Length", str(len(body))),
                ],
            )
            return [body]

        # Static files from dashboard/ or site/
        rel = path.lstrip("/") + ("index.html" if path.endswith("/") else "")
        top = rel.split("/")[0] if rel else ""
        fp = os.path.realpath(os.path.join(ROOT, rel))
        base = os.path.realpath(os.path.join(ROOT, top)) if top else ""
        if top not in ("dashboard", "site") or not fp.startswith(base + os.sep) or not os.path.isfile(fp):
            return _json_response(start_response, 404, {"error": "Not found."})
        with open(fp, "rb") as f:
            content = f.read().replace(b"__EP_TOKEN__", VERCEL_TOKEN.encode("utf-8"))
        ctype = mimetypes.guess_type(fp)[0] or "application/octet-stream"
        return _json_response(start_response, 200, content, ctype)

    if method == "POST":
        if path == "/api/cancel":
            return _json_response(start_response, 200, {"ok": True, "cancelled": True})

        try:
            length = int(environ.get("CONTENT_LENGTH") or 0)
        except ValueError:
            length = 0
        raw = environ["wsgi.input"].read(length) if length > 0 else b"{}"
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            return _json_response(start_response, 400, {"error": "The request body wasn't valid JSON."})

        if path == "/api/history":
            rep = body.get("report")
            if not rep or not isinstance(rep, dict):
                return _json_response(start_response, 400, {"error": "Missing or invalid report field."})
            entry = _save_history(rep, body.get("name", "Saved Report"))
            return _json_response(start_response, 200, {"ok": True, "id": entry["id"]})

        tools = None
        try:
            tools = ep.build_tools(body, ROOT)
            if path == "/api/run":
                rep = ep.run(tools, max(1, min(50, int(body.get("k", 12)))))
                _save_history(rep, f"Run ({body.get('source', 'demo')})")
                return _json_response(start_response, 200, rep)
            if path == "/api/try":
                return _json_response(start_response, 200, ep.try_pair(tools, body["a"], body["b"]))
            return _json_response(start_response, 404, {"error": "Unknown endpoint."})
        except Exception as exc:
            return _json_response(start_response, 400, {"error": f"{type(exc).__name__}: {exc}"})
        finally:
            if tools is not None and hasattr(tools, "close"):
                tools.close()

    return _json_response(start_response, 405, {"error": "Method not allowed."})
