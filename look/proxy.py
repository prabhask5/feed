# The live demo, with a page that tells where it is. Only /demo is asked for.
import http.server,urllib.request,sys,time,os
UP='https://feed.prabhas.io'; T0=time.time(); LOG=open(sys.argv[1],'a',buffering=1); FIX=open(sys.argv[2]).read() if len(sys.argv)>2 and os.path.exists(sys.argv[2]) else ''
JS='''<script>(function(){var was="";function say(why){try{var v=visualViewport,b=document.querySelector(".demo-bar .face,.demo-slip"),s=document.querySelector(".stage"),a=document.activeElement;var t=[location.pathname,"sY",Math.round(scrollY),"oT",Math.round(v.offsetTop),"pT",Math.round(v.pageTop),"vh",Math.round(v.height),"ih",innerHeight,"ch",document.documentElement.clientHeight,"sh",document.documentElement.scrollHeight,"bar",b&&Math.round(b.getBoundingClientRect().top),"stage",s&&Math.round(s.getBoundingClientRect().top)+"/"+Math.round(s.getBoundingClientRect().height),a&&a.tagName,document.documentElement.dataset.keyboard!==undefined?"kb":"",matchMedia("(display-mode: standalone)").matches?"home":""].join(" ");if(t!==was){was=t;fetch("/demo-log",{method:"POST",body:why+" "+t,keepalive:true})}}catch(e){}}["scroll","resize"].forEach(function(n){visualViewport.addEventListener(n,function(){say("v"+n)});addEventListener(n,function(){say("w"+n)})});setInterval(function(){say("t")},150)})();'''+FIX+'''</script>'''
class H(http.server.BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(self,*a): pass
    def do_POST(self):
        n=int(self.headers.get('content-length') or 0); b=self.rfile.read(n)
        if self.path=='/demo-log': LOG.write('%7.2f %s\n'%(time.time()-T0,b.decode()[:400]))
        self.send_response(204); self.send_header('content-length','0'); self.end_headers()
    def do_GET(self):
        r=urllib.request.Request(UP+self.path,headers={k:v for k,v in self.headers.items() if k.lower() in('user-agent','accept','accept-language','rsc','next-router-state-tree','next-url')})
        try:
            with urllib.request.urlopen(r,timeout=30) as a: st,hd,b=a.status,a.headers,a.read()
        except urllib.error.HTTPError as e: st,hd,b=e.code,e.headers,e.read()
        t=hd.get('content-type','')
        if 'text/html' in t: b=b.replace(b'<head>',b'<head>'+JS.encode(),1)
        self.send_response(st)
        for k in('content-type','cache-control','service-worker-allowed'):
            if hd.get(k): self.send_header(k,hd[k])
        self.send_header('content-length',str(len(b))); self.end_headers(); self.wfile.write(b)
http.server.ThreadingHTTPServer(('127.0.0.1',8000),H).serve_forever()
