from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading
ROOT = Path(__file__).resolve().parent

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        if self.server.server_port in (4311,4312) and self.path.split('?')[0] in ('/agent-manifest.json','/juniper.network.json','/ledger.network.json','/links.json','/.well-known/nsdeploy.json','/.well-known/nsdeploy-agent.json'):
            self.send_header('Access-Control-Allow-Origin','http://127.0.0.1:4310')
        super().end_headers()

    def translate_path(self, path):
        local = Path(super().translate_path(path)).relative_to(self.directory)
        if local.parts[:1] in (('runtime',), ('shared',)):
            return str(ROOT / local)
        return str(Path(self.directory) / local)

def serve(site, port):
    def handler(*args):
        return Handler(*args, directory=str(ROOT / 'apps' / site))
    return ThreadingHTTPServer(('127.0.0.1',port), handler)

store = serve('store', 4311)
payment = serve('payment', 4312)
shopper = serve('shopper', 4310)
threading.Thread(target=store.serve_forever,daemon=True).start()
threading.Thread(target=payment.serve_forever,daemon=True).start()
shopper.serve_forever()
