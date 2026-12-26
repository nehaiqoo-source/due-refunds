from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading

from server.demo_case_api import DemoCaseAPI

ROOT = Path(__file__).resolve().parent


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        if self.server.server_port in (4311,4312) and self.path.split('?')[0] in ('/agent-manifest.json','/juniper.network.json','/ledger.network.json','/links.json','/.well-known/nsdeploy.json','/.well-known/nsdeploy-agent.json'):
            self.send_header('Access-Control-Allow-Origin','http://127.0.0.1:4310')
        super().end_headers()

    def _case_route(self, method):
        api = getattr(self.server, 'api', None)
        if api is not None and self.path.split('?', 1)[0] == '/api/demo/case':
            api.handle(self, method)
            return True
        return False

    def do_GET(self):
        if not self._case_route('GET'):
            super().do_GET()

    def do_POST(self):
        if not self._case_route('POST'):
            self.send_error(501, 'Unsupported method')

    def do_PATCH(self):
        if not self._case_route('PATCH'):
            self.send_error(501, 'Unsupported method')

    def do_DELETE(self):
        if not self._case_route('DELETE'):
            self.send_error(501, 'Unsupported method')

    def do_OPTIONS(self):
        if not self._case_route('OPTIONS'):
            self.send_error(501, 'Unsupported method')

    def translate_path(self, path):
        local = Path(super().translate_path(path)).relative_to(self.directory)
        if local.parts[:1] == ('work',):
            return str(Path(self.directory) / '.not-served')
        if local.parts[:1] in (('runtime',), ('shared',)):
            return str(ROOT / local)
        return str(Path(self.directory) / local)


def serve(site, port, api=None):
    def handler(*args):
        return Handler(*args, directory=str(ROOT / 'apps' / site))
    httpd = ThreadingHTTPServer(('127.0.0.1', port), handler)
    httpd.api = api
    return httpd


def main():
    store = serve('store', 4311, DemoCaseAPI(ROOT))
    payment = serve('payment', 4312)
    shopper = serve('shopper', 4310)
    threading.Thread(target=store.serve_forever, daemon=True).start()
    threading.Thread(target=payment.serve_forever, daemon=True).start()
    shopper.serve_forever()


if __name__ == '__main__':
    main()
