"""Static HTTP server for Dmed HTML sandbox.

Serves sandbox/pages/ at http://localhost:8080/.
CORS enabled so the Chrome extension content script can fetch page resources
without cross-origin issues during development.

Usage:
    python sandbox/server.py
    # open http://localhost:8080/ in Chrome
"""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys

PORT = 8080
# Раздаём весь sandbox/ — pages-mock (живые мокапы), pages (дампы для справки),
# vendor (jQuery + шимы Kendo/TinyMCE).
SERVE_DIR = Path(__file__).resolve().parent


class CORSRequestHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("[sandbox] %s - %s\n" % (self.address_string(), fmt % args))


def main() -> None:
    if not SERVE_DIR.is_dir():
        sys.exit(f"[sandbox] dir missing: {SERVE_DIR}")

    handler = lambda *a, **kw: CORSRequestHandler(*a, directory=str(SERVE_DIR), **kw)
    with ThreadingHTTPServer(("127.0.0.1", PORT), handler) as srv:
        print(f"[sandbox] serving {SERVE_DIR} on http://localhost:{PORT}/")
        print(f"[sandbox] open: http://localhost:{PORT}/pages-mock/index.html")
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            print("\n[sandbox] stopped")


if __name__ == "__main__":
    main()
