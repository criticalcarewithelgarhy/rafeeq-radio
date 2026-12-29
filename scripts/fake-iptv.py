#!/usr/bin/env python3
"""A pretend Xtream Codes provider for the emulator check: http only, refuses script-like
clients, allows one viewer at a time, and writes what happens to the log given as argument 1."""
import json, subprocess, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

USER, PASS = "tester", "s3cret-Pa55"
LOG = open(sys.argv[1], "a", buffering=1)
viewer = threading.Lock()
CATS = [{"category_id": "1", "category_name": "رياضة"}, {"category_id": 2, "category_name": "News HD"}]
CHANNELS = [{"stream_id": 100 + i, "name": f"Sport {i}", "category_id": "1", "stream_icon": "http://10.0.2.2:8099/logo.png", "num": i} for i in range(1, 71)] \
    + [{"stream_id": "900", "name": "Broken News", "category_id": "2", "stream_icon": None}]


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def send(self, code, body=b"", kind="application/json"):
        self.send_response(code); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body))); self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlparse(self.path); q = parse_qs(url.query); part = unquote(url.path).strip("/").split("/")
        if "Rafeeq" not in self.headers.get("User-Agent", ""): return self.send(403)
        if part[0] == "logo.png": LOG.write("logo\n"); return self.send(200, open("assets/icon.png", "rb").read(), "image/png")
        if part[0] == "list.m3u":
            return self.send(200, b'#EXTM3U\n#EXTINF:-1 tvg-logo="" group-title="Kids, Fun",Cartoon, One\nhttp://10.0.2.2:8099/live/tester/s3cret-Pa55/101.ts\n', "audio/x-mpegurl")
        if part[0] == "player_api.php":
            ok = q.get("username") == [USER] and q.get("password") == [PASS]
            if not ok: return self.send(200, b'{"user_info":{"auth":0}}')
            action = q.get("action", [""])[0]
            data = {"": {"user_info": {"auth": 1, "status": "Active", "exp_date": "1893456000"}}, "get_live_categories": CATS, "get_live_streams": CHANNELS}.get(action, [])
            return self.send(200, json.dumps(data).encode())
        if part[0] == "live" and part[1:3] == [USER, PASS] and part[3].endswith(".ts") and part[3] != "900.ts":
            if not viewer.acquire(blocking=False): LOG.write("busy\n"); return self.send(403)
            LOG.write(f"start {part[3]}\n")
            show = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-re", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=25", "-f", "lavfi", "-i", "sine=440",
                                     "-c:v", "libx264", "-preset", "ultrafast", "-g", "25", "-pix_fmt", "yuv420p", "-c:a", "aac", "-f", "mpegts", "-"], stdout=subprocess.PIPE)
            try:
                self.send_response(200); self.send_header("Content-Type", "video/mp2t"); self.end_headers()
                while data := show.stdout.read(4096): self.wfile.write(data)
            except OSError: pass
            finally: show.kill(); show.wait(); viewer.release(); LOG.write(f"stop {part[3]}\n")
            return
        self.send(404)


ThreadingHTTPServer(("0.0.0.0", 8099), Provider).serve_forever()
