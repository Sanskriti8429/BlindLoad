"""BlindLoad local app. Run from the project folder:

    python app/server.py

Then open http://127.0.0.1:8000 in a browser. It only answers this computer,
because the match data may not be shared.

    python app/server.py --demo            invented sample data, no download needed
    python app/server.py --demo --public   the same, reachable by others (for hosting)

--public works only with --demo, so real match data can never be put online.
"""
import argparse
import json
import os
import sys
import tempfile
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit

PROJECT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT))
from app.demo import write_demo  # noqa: E402
from app.operator_profile import profile  # noqa: E402
from app.utility import MissingData, Store  # noqa: E402

PAGES = {"/": ("index.html", "text/html"), "/style.css": ("style.css", "text/css"),
         "/app.js": ("app.js", "text/javascript"), "/common.js": ("common.js", "text/javascript"),
         "/operator": ("operator.html", "text/html"), "/operator.js": ("operator.js", "text/javascript")}


def make_handler(store, problem="", demo=False, public=False):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            url = urlsplit(self.path)
            host = self.headers.get("Host", "").rsplit(":", 1)[0]
            if not public and host not in ("127.0.0.1", "localhost"):
                return self.reply(403, b"Local use only", "text/plain")
            if url.path in PAGES:
                name, kind = PAGES[url.path]
                return self.reply(200, (PROJECT / "web" / name).read_bytes(), kind)
            if url.path in ("/api/options", "/api/utility", "/api/operator"):
                if store is None:
                    return self.send(503, {"problem": problem})
                if url.path == "/api/options":
                    return self.send(200, store.options() | {"demo": demo})
                filters = dict(parse_qsl(url.query))
                return self.send(200, profile(store, filters) if url.path == "/api/operator" else store.query(filters))
            self.reply(404, b"Not found", "text/plain")

        def send(self, code, data):
            self.reply(code, json.dumps(data).encode(), "application/json")

        def reply(self, code, body, kind):
            self.send_response(code)
            self.send_header("Content-Type", f"{kind}; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    return Handler


def main():
    ap = argparse.ArgumentParser(description="BlindLoad local app")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8000)))
    ap.add_argument("--demo", action="store_true", help="use invented sample data")
    ap.add_argument("--public", action="store_true", help="let other computers connect (only with --demo)")
    ap.add_argument("--data", default=str(PROJECT / "data" / "processed"))
    args = ap.parse_args()
    if args.public and not args.demo:
        raise SystemExit("--public needs --demo. The dataset license does not allow putting match data online.")
    store, problem = None, ""
    try:
        if args.demo:
            with tempfile.TemporaryDirectory() as folder:
                store = Store(write_demo(folder))
        else:
            store = Store(args.data)
        print(f"Loaded {len(store.casts)} ability casts from {store.options()['matches']} matches")
        print("Casts by type:", dict(Counter(c["category"] for c in store.casts).most_common()))
        other = Counter(c["ability"] for c in store.casts if c["category"].startswith("Movement"))
        print("In 'Movement, healing and other':", dict(other.most_common(60)))
        print("Sides in the data:", dict(store.sides_in_data))
        if not store.full_floor:
            print("CHECK: map_floor.csv is missing, so maps look patchy. Run core/parse_match.py again.")
        if not store.aim_ok:
            print("CHECK: aim values are not directions, so aim lines are hidden")
    except MissingData as e:
        problem = str(e)
        print(f"CHECK: {problem} Run core/parse_match.py first.")
    try:
        server = ThreadingHTTPServer(("0.0.0.0" if args.public else "127.0.0.1", args.port),
                                     make_handler(store, problem, args.demo, args.public))
    except OSError:
        raise SystemExit(f"Port {args.port} is busy. Try: python app/server.py --port {args.port + 1}")
    print(f"\nBlindLoad is running. Open http://127.0.0.1:{args.port}\nPress Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopped")


if __name__ == "__main__":
    main()
