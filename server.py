"""
SafeTrack - Python Frontend Server
Lightweight static file server for SafeTrack frontend on port 8080.
Drop-in alternative to server.js with zero Node.js dependencies.
"""
import sys
import os
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", 8080))
BASE_DIR = Path(__file__).resolve().parent

MIME_TYPES = {
    ".html": "text/html",
    ".css": "text/css",
    ".js": "text/javascript",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".ico": "image/x-icon",
}

class SafeTrackHTTPRequestHandler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        clean_path = path.split('?')[0].split('#')[0]
        if clean_path in ('', '/'):
            clean_path = '/index.html'
        elif clean_path == '/dashboard.html':
            clean_path = '/dashboard_v3.html'
            
        full_path = (BASE_DIR / clean_path.lstrip('/')).resolve()
        
        # SPA fallback: if file does not exist and has no extension, serve index.html
        if not full_path.exists() and not full_path.suffix:
            return str(BASE_DIR / 'index.html')
            
        return str(full_path)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        self.send_header('Service-Worker-Allowed', '/')
        super().end_headers()

    def guess_type(self, path):
        ext = Path(path).suffix.lower()
        return MIME_TYPES.get(ext, super().guess_type(path))

def run():
    server_address = ('', PORT)
    httpd = ThreadingHTTPServer(server_address, SafeTrackHTTPRequestHandler)
    print(f"SafeTrack server running at: http://localhost:{PORT}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server.")
        httpd.server_close()

if __name__ == "__main__":
    run()
