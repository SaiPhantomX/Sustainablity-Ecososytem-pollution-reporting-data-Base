"""
start_server.py — AirWatch local development server
Run with:  python start_server.py
Then open: http://localhost:8080/index.html
"""
import http.server
import socketserver
import os
import sys
import webbrowser

# Force UTF-8 output on Windows
if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8")

PORT = 8080
DIRECTORY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")

class CORSHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        # Allow ES modules
        if self.path.endswith(".js"):
            self.send_header("Content-Type", "application/javascript; charset=utf-8")
        super().end_headers()

    def log_message(self, format, *args):
        print(f"  [{self.address_string()}] {format % args}")

if __name__ == "__main__":
    with socketserver.TCPServer(("", PORT), CORSHandler) as httpd:
        print("=" * 58)
        print("  AirWatch — Local Development Server")
        print("=" * 58)
        print(f"  Dashboard    →  http://localhost:{PORT}/index.html")
        print(f"  AR Scene     →  http://localhost:{PORT}/scene.html")
        print(f"  Test Suite   →  http://localhost:{PORT}/tests.html")
        print(f"  Markers      →  http://localhost:{PORT}/markers.html")
        print("=" * 58)
        print("  Press Ctrl+C to stop")
        print("=" * 58)
        webbrowser.open(f"http://localhost:{PORT}/index.html")
        httpd.serve_forever()
