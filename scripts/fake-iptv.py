#!/usr/bin/env python3
"""A pretend Xtream Codes provider for the emulator check: http only, refuses script-like
clients, allows one viewer at a time, and writes what happens to the log given as argument 1."""
import json, re, subprocess, sys, tempfile, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

USER, PASS = "tester", "s3cret-Pa55"
LOG = open(sys.argv[1], "a", buffering=1)
viewer = threading.Lock()
CATS = [{"category_id": "1", "category_name": "رياضة"}, {"category_id": 2, "category_name": "News HD"}]
CHANNELS = [{"stream_id": 100 + i, "name": f"Sport {i}", "category_id": "1", "stream_icon": "http://10.0.2.2:8099/logo.png", "num": i} for i in range(1, 71)] \
    + [{"stream_id": "900", "name": "Broken News", "category_id": "2", "stream_icon": None}]

MOVIES = [{"stream_id": 501, "name": "Film One", "category_id": "7", "stream_icon": "", "container_extension": "mp4"},
          {"stream_id": 502, "name": "Film Two", "category_id": "7", "container_extension": "mkv"},
          {"stream_id": 503, "name": "Film Three", "category_id": "7", "container_extension": "mkv"}]
SERIES = [{"series_id": 60, "name": "Show One", "category_id": "8", "cover": ""}]
EPISODES = {"episodes": {"1": [{"id": "611", "title": "Pilot", "container_extension": "mp4", "episode_num": 1, "info": []},
                               {"id": 612, "title": "Second", "container_extension": "mp4", "episode_num": 2}],
                         "2": [{"id": "621", "title": "Return", "container_extension": "mp4", "episode_num": 1}]}}
FILES = {}
for kind, seconds in (("movie", 120), ("series", 12)):
    path = f"{tempfile.mkdtemp()}/{kind}.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=15", "-f", "lavfi", "-i", "sine=330", "-t", str(seconds), "-c:v", "libx264",
                    "-preset", "ultrafast", "-g", "15", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", path], check=True)
    FILES[kind] = open(path, "rb").read()

# Film Three is really an HLS playlist behind an .mkv address, with parts called .js, as a real provider does.
HLS = tempfile.mkdtemp()
subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=15", "-f", "lavfi", "-i", "sine=550", "-t", "60", "-c:v", "libx264", "-preset", "ultrafast",
                "-g", "15", "-pix_fmt", "yuv420p", "-c:a", "aac", "-f", "hls", "-hls_time", "10", "-hls_list_size", "0", "-hls_segment_filename", f"{HLS}/index_%03d.js", f"{HLS}/list"], check=True)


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
            data = {"": {"user_info": {"auth": 1, "status": "Active", "exp_date": "1893456000", "active_cons": 0, "max_connections": "1"}}, "get_live_categories": CATS, "get_live_streams": CHANNELS,
                    "get_vod_categories": [{"category_id": "7", "category_name": "Drama Films"}], "get_vod_streams": MOVIES,
                    "get_series_categories": [{"category_id": "8", "category_name": "Drama Shows"}], "get_series": SERIES, "get_series_info": EPISODES}.get(action, [])
            return self.send(200, json.dumps(data).encode())
        if part[0] == "live" and part[1:3] == [USER, PASS] and part[3].endswith(".ts") and part[3] != "900.ts":
            if not viewer.acquire(blocking=False): LOG.write("busy\n"); return self.send(403)
            LOG.write(f"start {part[3]}\n")
            show = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-re", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=25", "-f", "lavfi", "-i", "sine=440",
                                     "-c:v", "libx264", "-preset", "ultrafast", "-g", "25", "-pix_fmt", "yuv420p", "-c:a", "aac", "-f", "mpegts", "-"], stdout=subprocess.PIPE)
            try:
                self.send_response(200); self.send_header("Content-Type", "video/mp2t"); self.end_headers()
                while data := show.stdout.read(188 * 20):
                    # Channel 103 has no picture markers: they become empty filler of the same length.
                    if part[3] == "103.ts": data = data.replace(b"\0\0\0\1\x09\xf0", b"\0\0\0\1\x0c\x80")
                    self.wfile.write(data)
            except OSError: pass
            finally: show.kill(); show.wait(); viewer.release(); LOG.write(f"stop {part[3]}\n")
            return
        if part == ["movie", USER, PASS, "503.mkv"]:
            self.send_response(302); self.send_header("Location", "/cdn/token/list"); self.send_header("Content-Length", "0"); self.end_headers(); return
        if part[:2] == ["cdn", "token"] and re.fullmatch(r"list|index_\d+\.js", part[-1]):
            LOG.write(f"hls {part[-1]}\n")
            return self.send(200, open(f"{HLS}/{part[-1]}", "rb").read(), "application/vnd.apple.mpegurl" if part[-1] == "list" else "application/javascript")
        if part[0] in FILES and part[1:3] == [USER, PASS] and part[3].endswith(".mp4"):
            data = FILES[part[0]]; at = int((re.match(r"bytes=(\d+)", self.headers.get("Range", "")) or [0, 0])[1])
            LOG.write(f"file {part[3]}\n")
            self.send_response(206 if "Range" in self.headers else 200); self.send_header("Content-Type", "video/mp4"); self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Range", f"bytes {at}-{len(data) - 1}/{len(data)}"); self.send_header("Content-Length", str(len(data) - at)); self.end_headers()
            try: self.wfile.write(data[at:])
            except OSError: pass
            return
        self.send(404)


ThreadingHTTPServer(("0.0.0.0", 8099), Provider).serve_forever()
