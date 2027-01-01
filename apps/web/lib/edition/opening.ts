// What is seen before the app is (spec 23): how it opens, and what there is to look at when the whole of
// it takes long to come. Both are over the page, or before it, and never in its way.

/** The app has been opened in this tab: what comes after that is getting about in it. */
const OPENED_KEY = "fd-opened";

/** Drawn is not shown yet: Safari shows what a worker draws when the page has a moment for it. The ground
 * under the first picture stays for so long, or there would be a hole; it is seen through much later. */
const SHOWN_MS = 400;

/**
 * Runs once the page has the paper of the day on, before it is painted. Started from its icon or in a
 * new tab, and not come back to, loaded again or led to by a link, Feed opens: a canvas over the page is
 * drawn on by a worker. The blank page under it has the cursor from the start. A key ends it and is
 * written; a touch ends it, and is a touch on the page. In the demo a journey shows it.
 */
export const OPENING_SCRIPT = `(function(){try{var d=document,h=d.documentElement,s=sessionStorage,n=performance.getEntriesByType("navigation")[0],b=s.getItem("${OPENED_KEY}")||s.getItem("fd-arrive");s.setItem("${OPENED_KEY}","1");if(b||h.dataset.demo||location.pathname!=="/"||location.search||!n||n.type!=="navigate"||d.visibilityState!=="visible"||matchMedia("(prefers-reduced-motion:reduce)").matches||!HTMLCanvasElement.prototype.transferControlToOffscreen)return;var c=d.createElement("canvas"),p=getComputedStyle(d.querySelector(".write-sheet")).getPropertyValue("--paper");c.className="opening";c.ariaHidden="true";c.style.background=p;d.body.append(c);var w=new Worker("/demo/workers/opening.js"),o=c.transferControlToOffscreen(),e=function(){clearTimeout(t);w.terminate();c.remove();["keydown","input"].forEach(function(k){removeEventListener(k,e,true)});dispatchEvent(new Event("fd-open"))},t=setTimeout(e,4000);w.onerror=e;w.onmessage=function(m){if(m.data==="drawn")setTimeout(function(){c.style.background="none"},${SHOWN_MS});else e()};w.postMessage({canvas:o,width:innerWidth,height:innerHeight,dense:Math.min(2,devicePixelRatio||1),paper:p},[o]);["keydown","input"].forEach(function(k){addEventListener(k,e,true)});c.onclick=function(){e();if(h.dataset.lock===undefined)d.querySelector(".write-sheet textarea").focus()}}catch(e){}})()`;

/** An app that is here within this shows nothing while it comes. */
const PATIENT_MS = 700;
/**
 * While the whole app is on its way to a page that is not the blank one, or to the lock, a cat looks at
 * papers going by. It is fetched when it is needed, comes after the opening, and goes when the app is
 * there. The blank page needs nothing of the app, and never waits.
 */
export const WAITING_SCRIPT = `(function(){try{var d=document,h=d.documentElement,u=h.dataset,q=function(){return "arriving"in u||u.lock==="locked"},l=function(){if(!q())return;if(d.querySelector(".opening"))return addEventListener("fd-open",l,{once:true});var e=d.createElement("div");e.className="on-the-way";d.body.append(e);fetch("/demo/pictures/way.svg").then(function(r){return r.ok?r.text():""}).then(function(t){e.innerHTML=t}).catch(function(){});new MutationObserver(function(_,o){if(q())return;o.disconnect();e.style.opacity="0";setTimeout(function(){e.remove()},360)}).observe(h,{attributes:true})};if(q())setTimeout(l,${PATIENT_MS})}catch(e){}})()`;
