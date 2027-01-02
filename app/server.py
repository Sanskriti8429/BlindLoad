"""BlindLoad local app. Run from the project folder:

    python app/server.py

It opens http://127.0.0.1:8000 in your browser. It only answers this computer,
because the match data may not be shared.
"""
import argparse
import json
import sys
import threading
import webbrowser
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit

PROJECT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT))
from app.advice import Advisor  # noqa: E402
from app.analysis import Analyst  # noqa: E402
from app.brief import brief  # noqa: E402
from app.coach import Coach  # noqa: E402
from app.match import Matches  # noqa: E402
from app.operator_profile import profile  # noqa: E402
from app.players import Players  # noqa: E402
from app.replay import review  # noqa: E402
from app.radar import Radar  # noqa: E402
from app.utility import MissingData, Store  # noqa: E402

PAGES = {"/": ("index.html", "text/html"), "/home.js": ("home.js", "text/javascript"), "/plan": ("plan.html", "text/html"), "/buy.js": ("buy.js", "text/javascript"),
         "/match": ("match.html", "text/html"), "/match.js": ("match.js", "text/javascript"),
         "/players": ("players.html", "text/html"), "/players.js": ("players.js", "text/javascript"),
         "/replay": ("replay.html", "text/html"), "/replay.js": ("replay.js", "text/javascript"),
         "/buy": ("buy.html", "text/html"), "/brief.js": ("brief.js", "text/javascript"),
         "/utility": ("utility.html", "text/html"), "/style.css": ("style.css", "text/css"),
         "/app.js": ("app.js", "text/javascript"), "/common.js": ("common.js", "text/javascript"),
         "/operator": ("operator.html", "text/html"), "/operator.js": ("operator.js", "text/javascript"),
         "/radar": ("radar.html", "text/html"), "/radar.js": ("radar.js", "text/javascript"),
         "/scene.js": ("scene.js", "text/javascript"), "/sky.js": ("sky.js", "text/javascript"), "/arena.js": ("arena.js", "text/javascript"),
         "/lay.js": ("lay.js", "text/javascript"), "/finish.js": ("finish.js", "text/javascript"), "/sound.js": ("sound.js", "text/javascript"), "/ragdoll.js": ("ragdoll.js", "text/javascript"), "/reader.js": ("reader.js", "text/javascript"),
         "/figures.js": ("figures.js", "text/javascript"), "/stage.js": ("stage.js", "text/javascript"), "/analysis.js": ("analysis.js", "text/javascript"), "/vendor/three.js": ("vendor/three.js", "text/javascript")}
PAGES |= {f"/vendor/{name}.woff2": (f"vendor/{name}.woff2", "font/woff2") for name in (
    "saira-latin-400-normal", "saira-latin-600-normal",
    "saira-condensed-latin-500-normal", "saira-condensed-latin-700-normal")}


def make_handler(store, problem=""):
    radar = Radar(store) if store else None
    advisor = Advisor(store, radar.examples) if store else None
    players = Players(store) if store else None
    matches = Matches(store, players) if store else None
    coach = Coach(store) if store else None
    analyst = Analyst(store, matches, coach) if store else None
    briefs = {}  # the data never changes while the app runs, so each brief is worked out once

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"  # keeps one connection open, so a page doesn't reconnect for every file
        timeout = 60

        def do_GET(self):
            url = urlsplit(self.path)
            host = self.headers.get("Host", "").rsplit(":", 1)[0]
            if host not in ("127.0.0.1", "localhost"):
                return self.reply(403, b"Local use only", "text/plain")
            if url.path in PAGES:
                name, kind = PAGES[url.path]
                path = PROJECT / "web" / name
                info = path.stat()
                mark = f'"{info.st_mtime_ns:x}-{info.st_size:x}"'  # changes when the file does
                if self.headers.get("If-None-Match") == mark:
                    return self.reply(304, b"", kind, mark)
                return self.reply(200, path.read_bytes(), kind, mark)
            if url.path in ("/api/options", "/api/utility", "/api/operator", "/api/radar", "/api/radar/games", "/api/radar/expect",
                            "/api/brief", "/api/advice", "/api/lineup", "/api/player", "/api/replay", "/api/ground", "/api/shape",
                            "/api/matches", "/api/match", "/api/round", "/api/fights", "/api/report"):
                if store is None:
                    return self.send(503, {"problem": problem})
                if url.path == "/api/options":
                    return self.send(200, store.options())
                filters = dict(parse_qsl(url.query))
                if url.path in ("/api/lineup", "/api/player", "/api/replay"):
                    answer = (players.lineup(filters) if url.path == "/api/lineup" else
                              players.profile(filters) if url.path == "/api/player" else review(players, filters, coach))
                    return self.send(200 if answer else 404, answer)
                if url.path in ("/api/matches", "/api/match", "/api/round"):
                    number = filters.get("round", "")
                    answer = (matches.list() if url.path == "/api/matches" else matches.rounds(filters.get("game")) if url.path == "/api/match"
                              else matches.round(filters.get("game"), int(number)) if number.isdigit() else None)
                    return self.send(200 if answer else 404, answer)
                if url.path in ("/api/fights", "/api/report"):
                    number = filters.get("round", "")
                    answer = analyst.match(filters.get("game")) if url.path == "/api/report" else analyst.round(filters.get("game"), int(number)) if number.isdigit() else None
                    return self.send(200 if answer else 404, answer)
                if url.path == "/api/ground":
                    return self.send(200, {"floor": store.ground.get(filters.get("map"), [])})
                if url.path == "/api/shape":
                    answer = store.shapes.send(filters.get("map", ""))
                    return self.send(200 if answer else 404, answer)
                if url.path == "/api/advice":
                    answer = advisor.advise(filters)
                    return self.send(200 if answer else 400, answer)
                if url.path == "/api/brief":
                    key = (filters.get("team"), filters.get("map"))
                    answer = briefs[key] = briefs.get(key) or brief(store, radar.examples, filters, coach)
                    return self.send(200 if answer else 404, answer)
                if url.path.startswith("/api/radar"):
                    answer = (radar.games() if url.path.endswith("games") else
                              radar.expect(filters) if url.path.endswith("expect") else radar.forecast(filters))
                    return self.send(200 if answer is not None else 404, answer)
                return self.send(200, profile(store, filters) if url.path == "/api/operator" else store.query(filters))
            self.reply(404, b"Not found", "text/plain")

        def send(self, code, data):
            self.reply(code, json.dumps(data).encode(), "application/json")

        def reply(self, code, body, kind, mark=None):
            self.send_response(code)
            self.send_header("Content-Type", kind if kind.startswith("font") else f"{kind}; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            if mark:  # the browser keeps the file, and asks each time whether it changed
                self.send_header("ETag", mark)
            self.send_header("Cache-Control", "no-cache" if mark else "no-store")
            self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    return Handler


def main():
    ap = argparse.ArgumentParser(description="BlindLoad local app")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--data", default=str(PROJECT / "data" / "processed"))
    ap.add_argument("--no-open", action="store_true", help="do not open the browser")
    args = ap.parse_args()
    store, problem = None, ""
    try:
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
    ThreadingHTTPServer.allow_reuse_address = sys.platform != "win32"  # Windows would let two copies share a port, and the old one would answer
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(store, problem))
    except OSError:
        raise SystemExit(f"Another copy of BlindLoad is still running (port {args.port} is busy).\n"
                         "Close every other terminal, then run this again.\n"
                         f"If something else uses that port: python app/server.py --port {args.port + 1}")
    address = f"http://127.0.0.1:{args.port}"
    print(f"\nBlindLoad is running at {address}\nPress Ctrl+C to stop.")
    if not args.no_open:
        threading.Timer(0.5, webbrowser.open, [address]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopped")


if __name__ == "__main__":
    main()
