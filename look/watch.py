import sys,json,time,io
from playwright.sync_api import sync_playwright
from PIL import Image
url,out,size=sys.argv[1:4]; J=int(sys.argv[4])-1; ALL=J<0; w=size=='wide'
W,H,C,R=(480,300,4,5) if w else (201,437,9,3)
buf=[];n=0
def flush():
    global buf,n
    if buf:
        o=Image.new('RGB',(W*C,H*R))
        for i,m in enumerate(buf): o.paste(m,(W*(i%C),H*(i//C)))
        o.save(f'{out}/{n:03}.jpg',quality=80); n+=1; buf=[]
def ask(pg,js,arg=None):
    for _ in range(60):
        try: return pg.evaluate(js,arg)
        except Exception as e:
            if 'context' not in str(e) and 'navigation' not in str(e): raise
            time.sleep(.1)
with sync_playwright() as p:
    b=p.webkit.launch()
    c=b.new_context(viewport={'width':1440,'height':900} if w else {'width':402,'height':874},has_touch=not w,is_mobile=not w,device_scale_factor=2)
    pg=c.new_page(); errs=[];bad=[];outside=set()
    pg.on('pageerror',lambda e:errs.append(str(e)[:200])); pg.on('response',lambda r: bad.append(f'{r.status} {r.url[:120]}') if r.status>=400 else None)
    pg.on('request',lambda r: outside.add(r.url[:120]) if '/demo' not in r.url and not r.url.startswith(('blob:','data:')) else None)
    pg.goto(url+'/demo'); pg.wait_for_selector('.demo-slip')
    # how long each jump takes, in every journey, from the last part to the first
    slowest=[]
    for j in (range(9) if ALL else [J]):
        pg.get_by_role('button',name='Journeys').click(); pg.locator('.demo-journey').nth(j).click(); time.sleep(3.5)
        line=pg.locator('.demo-bar [role=slider]'); many=int(line.get_attribute('aria-valuemax')); got=[]
        for to in range(many,0,-1):
            ask(pg,"()=>sessionStorage.removeItem('fd-demo-jumps')")
            x=ask(pg,"n=>{const a=[...document.querySelectorAll('.demo-bar .line path:not(.done)')];const r=a[n-1].getBoundingClientRect();return r.left+r.width/2-document.querySelector('.demo-bar .along').getBoundingClientRect().left}",to)
            line.click(position={'x':x,'y':9}); time.sleep(.05); end=time.time()+40; v=None
            while time.time()<end and not v: v=ask(pg,"()=>sessionStorage.getItem('fd-demo-jumps')"); time.sleep(.05)
            got.append(round(json.loads(v)[0]['ms']) if v else None); time.sleep(.9)
        slowest.append(max([g or 99999 for g in got])); print('journey',j+1,'jumps',got[::-1],flush=True)
        pg.get_by_role('button',name='Stop the journey').click(); time.sleep(.8)
    ask(pg,'()=>Object.keys(sessionStorage).filter(k=>k.startsWith("fd-demo-over")).forEach(k=>sessionStorage.removeItem(k))')
    # all of it, at its own pace, a picture every 2 s
    pg.get_by_role('button',name='Journeys').click(); (pg.get_by_role('button',name='Play all') if ALL else pg.locator('.demo-journey').nth(J)).click()
    start=time.time(); seen={}
    while time.time()-start<2400:
        t=time.time()
        try:
            buf.append(Image.open(io.BytesIO(pg.screenshot(type='jpeg',quality=70))).convert('RGB').resize((W,H)))
            if len(buf)==C*R: flush()
            for i in range(9):
                v=ask(pg,'k=>sessionStorage.getItem(k)',f'fd-demo-over-{i}')
                if v and i not in seen: seen[i]=json.loads(v)['missed']; print('journey',i+1,'missed',seen[i],round(time.time()-start),flush=True)
        except Exception as e: print('?',str(e)[:100],flush=True)
        if (8 if ALL else J) in seen: break
        time.sleep(max(0,2-(time.time()-t)))
    flush(); print('errors',errs[:5],'bad',bad[:5],'outside',sorted(outside)[:5]); b.close()
