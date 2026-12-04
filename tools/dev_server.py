"""Local preview server that behaves like the live site's .htaccess:
clean addresses (/creators serves creators.html, /creators.html redirects to /creators),
the same security headers (read from .htaccess so local testing uses the real policy),
and the same allowlist: only the root pages, assets/, robots.txt, sitemap.xml and
favicon.ico are served. Everything else (supabase/seed with creators' contact details,
.git, tools, docs ...) answers 404, and the server only listens on this computer.

    python -I tools/dev_server.py [port]      (default 5510; .claude/launch.json uses it)
"""
import http.server, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HEADERS = re.findall(r'^\s*Header always set ([\w-]+) "(.*?)"\s*(?:"expr=.*")?$', (ROOT / ".htaccess").read_text(encoding="utf-8"), re.M)
SKIP = {"Strict-Transport-Security"}  # localhost is plain http
# same rule as the allowlist in .htaccess; hidden files (.DS_Store ...) are refused too
PUBLIC = re.compile(r"^/(?:|[A-Za-z0-9_-]+\.html|robots\.txt|sitemap\.xml|favicon\.ico|assets/(?:[^/.][^/]*/)*[^/.][^/]*)$")


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".webp": "image/webp", ".svg": "image/svg+xml", ".js": "text/javascript"}
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def end_headers(self):
        for name, value in HEADERS:
            if name not in SKIP:
                self.send_header(name, value.replace("upgrade-insecure-requests", "").rstrip("; "))
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _redirect(self, to):
        self.send_response(301); self.send_header("Location", to); self.end_headers()

    def _route(self):
        """Clean URLs + allowlist. Returns False when the response was already sent."""
        path, _, query = self.path.partition("?")
        path = path.split("#", 1)[0]
        q = "?" + query if query else ""
        m = re.fullmatch(r"/([A-Za-z0-9_-]+)\.html/?", path)
        if m:
            self._redirect(("/" if m.group(1) == "index" else "/" + m.group(1)) + q); return False
        m = re.fullmatch(r"/([A-Za-z0-9_-]+)/?", path)
        if m and (ROOT / f"{m.group(1)}.html").is_file():
            if path.endswith("/") or m.group(1) == "index":
                self._redirect(("/" if m.group(1) == "index" else "/" + m.group(1)) + q); return False
            path = f"/{m.group(1)}.html"
            self.path = path + q
        if "%" in path or ".." in path or not PUBLIC.match(path):
            self.send_error(404); return False
        return True

    def do_GET(self):
        if self._route():
            super().do_GET()

    def do_HEAD(self):
        if self._route():
            super().do_HEAD()

    def list_directory(self, path):  # never list folders (like "Options -Indexes")
        self.send_error(404)
        return None

    def send_error(self, code, message=None, explain=None):
        if code == 404 and (ROOT / "404.html").is_file():
            body = (ROOT / "404.html").read_bytes()
            self.send_response(404); self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body))); self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
            return
        super().send_error(code, message, explain)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5510
    print(f"Serving {ROOT} on http://localhost:{port} (this computer only; clean URLs + .htaccess headers)")
    http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
