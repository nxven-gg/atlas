"""Serve the production build locally with the same URL prefix as GitHub Pages."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'dist'
PREFIX = '/ATLAS/'


class Handler(SimpleHTTPRequestHandler):
    def send_head(self):
        if self.path == '/':
            self.send_response(302)
            self.send_header('Location', PREFIX)
            self.end_headers()
            return None
        if not self.path.startswith(PREFIX):
            self.send_error(404)
            return None
        self.path = self.path[len(PREFIX) - 1:]
        return super().send_head()


if __name__ == '__main__':
    if not (ROOT / 'index.html').is_file():
        raise SystemExit('Run npm run build first.')
    with ThreadingHTTPServer(('127.0.0.1', 4174), partial(Handler, directory=str(ROOT))) as server:
        print('ATLAS is ready at http://127.0.0.1:4174/ATLAS/', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
