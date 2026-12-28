/* Feed, the working edition: every screen of the app on invented data, with the press that moves them.
   Times are in milliseconds and all go through SP, so that slow motion is one number. */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), fx = $('#fx'), still = matchMedia('(prefers-reduced-motion: reduce)');
let SP = 1;
const speed = (n) => { SP = n; document.documentElement.style.setProperty('--sp', n); };
const wait = (ms) => new Promise((r) => setTimeout(r, still.matches ? Math.min(ms, 40) : ms * SP));
const EASE = { out: 'cubic-bezier(.2,.8,.2,1)', io: 'cubic-bezier(.6,0,.2,1)', snap: 'cubic-bezier(.3,1.5,.5,1)', fall: 'cubic-bezier(.5,0,.9,.4)', lin: 'linear', cover: 'cubic-bezier(.45,.05,.12,1)', rise: 'cubic-bezier(.2,1.25,.4,1)' };
/* One movement. It leaves nothing behind: what stays is what the page's own styles say. */
function move(el, frames, ms, ease = 'out', delay = 0) {
  if (still.matches) { ms = 1; delay = 0; }
  const a = el.animate(frames, { duration: ms * SP, delay: delay * SP, easing: EASE[ease] || ease, fill: 'both' });
  return a.finished.then(() => a.cancel(), () => {});
}
const make = (cls, html = '') => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; return e; };
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const PEN = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4.5L16.5 4a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L8.5 19zM14.5 6l3.5 3.500"/></svg>Write';
const BACK = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
$$('[data-go=write]').forEach((b) => (b.innerHTML = PEN));

/* ---- what is known ---- */
const TODAY = '2026-12-23', DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const at = (day) => new Date(day + 'T12:00:00');
const dow = (day) => at(day).getDay();
const long = (day) => `${DAYS[dow(day)]}, ${at(day).getDate()} ${MONTHS[at(day).getMonth()]}`;
const HOW = { Home: 'at home', Train: 'on the train', Out: 'out', Work: 'at work', Bakery: 'at the bakery' };
const clock = (h, m) => `${(h + 11) % 12 + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
const by = (t) => `${clock(t.h, t.m)}, ${HOW[t.place]}`;
const many = (n, w = 'thought') => `${WORDS[n] || n} ${n === 1 ? w : w + 's'}`;
let ALL = RAW.map(([day, h, m, place, wx, text], i) => ({ id: 't' + i, day, h, m, place, wx, text }));
const S = { day: TODAY, story: null, min: 2, online: true, unsent: 0, from: 'paper', locked: '' };
const on = (day) => ALL.filter((t) => t.day === day).sort((a, b) => b.h * 60 + b.m - a.h * 60 - a.m);
const age = (day) => (((at(day) - Date.UTC(2000, 0, 6, 18, 14)) / 864e5 + .45) % 29.530588);
const moon = (day) => { const a = age(day); return a < 1.5 || a > 28 ? 'New moon' : a < 6.4 ? 'Young moon' : a < 8.6 ? 'Half moon' : a < 13.2 ? 'Nearly full' : a < 16.4 ? 'Full moon' : a < 21 ? 'Waning moon' : a < 23.4 ? 'Half moon' : 'Old moon'; };
const SKY = { clear: 'clear skies', cloud: 'cloudy', rain: 'rain', snow: 'snow' };
/* How large a headline is, by how long it is. Past 180 letters it is a story with its first sentence on top. */
const size = (n, big = 0) => (n <= 24 ? 52 : n <= 62 ? 42 : n <= 100 ? 34 : n <= 180 ? 28 : 23) - big;
const cut = (t) => { if (t.length <= 180) return [t, '']; const m = t.match(/^.{12,140}?[.!?](?=\s)/); return m ? [m[0], t.slice(m[0].length).trim()] : ['', t]; };

/* ---- the picture: dots of one ink, drawn from the hour, the moon, the weather and the place ---- */
function picture(cv, t) {
  const w = cv.clientWidth || 342, h = cv.clientHeight || 150, k = 2, g = cv.getContext('2d'), css = getComputedStyle(cv);
  cv.width = w * k; cv.height = h * k;
  const ink = css.getPropertyValue('--pic'), bg = css.getPropertyValue('--picbg');
  const hr = t.h + t.m / 60, night = hr < 6.5 || hr >= 18.5, f = night ? .72 : (hr - 6.5) / 12;
  const X = night ? w * .73 : w * (.18 + .62 * f), Y = night ? h * .39 : h * (.5 - .22 * Math.sin(Math.PI * f)), R = h * (night ? .25 : .17), a = age(t.day) / 29.53;
  let s = [...t.day + t.place].reduce((n, c) => (n * 31 + c.charCodeAt(0)) | 0, 7);
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const clouds = t.wx === 'clear' ? [] : [[.2, .25, .13], [.31, .19, .17], [.42, .26, .12], [.62, .4, .1], [.7, .35, .14], [.8, .41, .1]].map(([x, y, r]) => [x * w, y * h, r * h * 1.5]);
  const tone = (x, y) => {
    for (const [cx, cy, r] of clouds) if (Math.hypot(x - cx, (y - cy) * 1.25) < r) return y > cy + r * .3 ? .34 : y > cy ? .1 : 0;
    const dx = (x - X) / R, dy = (y - Y) / R, d = Math.hypot(dx, dy);
    if (d < 1) {
      if (!night) return 0;
      const edge = Math.cos(2 * Math.PI * a) * Math.sqrt(1 - dy * dy), lit = a < .5 ? dx > edge : dx < -edge;
      if (!lit) return .62;
      for (const [cx, cy, r] of [[-.3, -.25, .3], [.25, .1, .22], [-.05, .45, .2], [.35, -.4, .13]]) if (Math.hypot(dx - cx, dy - cy) < r) return .2;
      return 0;
    }
    if (night) { const v = .3 + .5 * (1 - y / h); return d < 2.7 ? v * (.32 + .68 * (d - 1) / 1.7) : v; }
    if (d < 1.35) return 0;
    if (d < 2.5 && Math.floor((Math.atan2(dy, dx) / Math.PI + 1) * 9) % 2) return .5 * (2.6 - d);
    return .1 + .2 * (1 - y / h);
  };
  const dots = [], sp = w > 420 ? 7 : 6;
  for (let j = 0; j * sp / 2 < h; j++) for (let x = (j % 2) * sp / 2; x < w + sp; x += sp) {
    const y = j * sp / 2; let v = tone(x, y);
    if (t.wx === 'rain' && (x + y * .4) % 26 < sp && (y + Math.floor(x / 26) * 17) % 44 < 26) v = night ? 0 : .8;
    if (v > .04) dots.push([x, y, sp * .5 * Math.sqrt(v)]);
  }
  const flakes = t.wx === 'snow' ? Array.from({ length: 46 }, () => [rnd() * w, rnd() * h * .9, 1.6 + rnd() * 2]) : [];
  const solids = [], lights = [], P = (pts) => solids.push(pts);
  const base = h * .8;
  if (t.place === 'Train') { P([[0, h * .7], [w * .2, h * .58], [w * .45, h * .72], [w * .72, h * .56], [w, h * .68], [w, h], [0, h]]); for (let i = 0; i < 4; i++) { const x = w * .1 + i * w * .2; lights.push(['car', x, h * .74, w * .19, h * .13]); } }
  else if (t.place === 'Bakery') { P([[0, h * .84], [w, h * .84], [w, h], [0, h]]); P([[w * .3, h * .45], [w * .7, h * .45], [w * .7, h], [w * .3, h]]); P([[w * .05, h * .6], [w * .26, h * .6], [w * .26, h], [w * .05, h]]); P([[w * .76, h * .54], [w * .97, h * .54], [w * .97, h], [w * .76, h]]); for (let i = 0; i < 5; i++) lights.push(['r', w * (.315 + i * .078), h * .6, w * .039, h * .08]); lights.push(['r', w * .34, h * .72, w * .14, h * .2], ['r', w * .55, h * .72, w * .1, h * .28]); }
  else if (t.place === 'Out') { P([[0, h * .8], [w * .3, h * .74], [w * .7, h * .82], [w, h * .74], [w, h], [0, h]]); for (let i = 0; i < 7; i++) { const x = w * (.06 + i * .15) + rnd() * 14, r = h * (.09 + rnd() * .08); lights.push(['tree', x, h * .72 - r * .4, r]); } }
  else { let x = -8; while (x < w) { const tall = t.place === 'Work', bw = 24 + rnd() * 34, y = tall ? h * (.35 + rnd() * .4) : base - rnd() * h * .2, r = rnd(); if (!tall && r < .5) P([[x, h], [x, y], [x + bw / 2, y - 13], [x + bw + 1, y], [x + bw + 1, h]]); else P([[x, h], [x, y], [x + bw * .6, y], [x + bw * .6, y - 7], [x + bw * .8, y - 7], [x + bw * .8, y], [x + bw + 1, y], [x + bw + 1, h]]); for (let q = 0; q < (tall ? 3 : 1); q++) if (rnd() < .7) lights.push(['r', x + 5 + rnd() * (bw - 14), y + 10 + rnd() * (h - y - 22), 5, 7]); x += bw; } }
  /* p runs from 0 to 1 as the roller goes down: dots swell under it */
  return (p = 1) => {
    const front = p * h * 1.35;
    g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = ink; g.beginPath();
    for (const [x, y, r] of dots) { const q = Math.min(1, (front - y) / (h * .3)); if (q > 0) { g.moveTo(x + r * q, y); g.arc(x, y, r * q, 0, 7); } }
    g.fill(); g.save(); g.beginPath(); g.rect(0, 0, w, front - h * .1); g.clip();
    for (const pts of solids) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.fill(); }
    for (const l of lights) {
      if (l[0] === 'tree') { g.beginPath(); g.arc(l[1], l[2], l[3], 0, 7); g.fill(); g.fillRect(l[1] - 1.5, l[2], 3, h); }
      else if (l[0] === 'car') { g.fillStyle = bg; g.fillRect(l[1] - 2, l[2] - 2, l[3] + 1, l[4] + 4); g.fillStyle = ink; g.fillRect(l[1], l[2], l[3] - 3, l[4]); g.fillStyle = bg; for (let i = 0; i < 4; i++) g.fillRect(l[1] + 6 + i * l[3] * .22, l[2] + l[4] * .25, l[3] * .13, l[4] * .36); g.fillStyle = ink; }
      else { g.fillStyle = bg; g.fillRect(l[1], l[2], l[3], l[4]); g.fillStyle = ink; }
    }
    g.fillStyle = bg; for (const [x, y, r] of flakes) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    g.restore();
  };
}
/* Runs a drawing from 0 to 1. */
function run(draw, ms, delay = 0) {
  if (still.matches || !ms) { draw(1); return Promise.resolve(); }
  return new Promise((done) => { const t0 = performance.now() + delay * SP; draw(0); requestAnimationFrame(function f(now) { const p = Math.max(0, Math.min(1, (now - t0) / (ms * SP))); draw(p); p < 1 ? requestAnimationFrame(f) : done(); }); });
}

/* ---- the screens ---- */
const body = (v) => $('.body', $('#' + v));
const tint = (v, day) => { const e = $('#' + v); e.className = 'view d' + dow(day); };
const dot = (t) => (t.unsent ? '<span class="dot"></span>' : '');
const item = (t) => `<button class="item" data-story="${t.id}">${dot(t)}${esc(t.text)}<p class="by">${by(t)}</p></button>`;
let draws = {};
const line = (t) => `<button class="brief" data-story="${t.id}">${esc(t.text)} <span class="by">${clock(t.h, t.m)}</span></button>`;
/* The stories are set in columns: each goes where there is most room, so no column is left empty beside a full one.
   On a computer there are three, and the lead stands over the first two. What does not fit under the smallest
   picture is set as a line instead of a story, the oldest first; only when even that is too much does the page scroll. */
function setColumns(rest) {
  const news = $('#paper .news'), n = rest.length; if (!n) return; news.classList.add('set');
  const v = $('#paper'), hid = v.hidden; v.hidden = false;
  const N = wide() ? (news.clientWidth > 700 ? 3 : 2) : Math.min(2, n), lead = $('.lead', news); news.style.setProperty('--n', N);
  const width = (news.clientWidth - (N - 1) * 28) / N; let tall, low;
  const sizes = () => { const probe = make('probe'); news.append(probe); probe.style.width = width + 'px'; probe.innerHTML = rest.map(item).join('') + rest.map(line).join(''); const kids = [...probe.children]; tall = kids.slice(0, n).map((e) => e.offsetHeight + 25); low = kids.slice(n).map((e) => e.offsetHeight + ($('#paper').classList.contains('dense') ? 13 : 17)); probe.remove(); }; sizes();
  const over = N > 2 ? 2 : 0; let head = over ? lead.offsetHeight + 25 : 0;
  const lay = (full) => { const c = Array.from({ length: N }, () => []), h = c.map((_, i) => (i < over ? head : 0)); rest.forEach((t, i) => { const k = h.indexOf(Math.min(...h)); c[k].push(i < full ? item(t) : line(t)); h[k] += i < full ? tall[i] : low[i]; }); return [c, Math.max(...h)]; };
  let full = wide() ? n : 6, got = lay(full);
  if (wide()) {
    const sc = $('#paper .scroll').clientHeight, below = $('#paper .under') ? 62 : 0;
    const room = () => sc - ($('#paper .ears').offsetHeight + $('#paper .dateline').offsetHeight + 22 + 136 + ($('#paper').classList.contains('dense') ? 100 : 130) + 34 + (over ? 0 : lead.offsetHeight + 25));
    const fit = (free) => { for (full = n; full >= Math.min(n, 2); full--) if ((got = lay(full))[1] <= free) return true; return false; };
    /* First with the day before still in sight under it; then without; then set closer: a lower head, a lower picture and a smaller headline. */
    if (!fit(room() - below) && !fit(room())) { $('#paper').classList.add('dense'); sizes(); const h = $('.H', lead); if (h) h.style.fontSize = Math.max(23, parseFloat(h.style.fontSize) * .8) + 'px'; head = over ? lead.offsetHeight + 25 : 0; if (!fit(room())) { full = 0; got = lay(0); } }
  }
  const col = (c) => `<div class="col">${c.map((h, i) => (i ? `<div class="hr${h.includes('class="brief"') && c[i - 1].includes('class="brief"') ? ' near' : ''}"></div>` : '') + h).join('')}</div>`;
  if (over === 2) { news.classList.add('three'); news.innerHTML = '<div class="main"><div class="pair"></div></div>'; $('.main', news).prepend(lead); got[0][0].length ? ($('.pair', news).innerHTML = got[0].slice(0, 2).filter((c) => c.length).map(col).join('')) : $('.pair', news).remove(); news.insertAdjacentHTML('beforeend', col(got[0][2])); }
  else if (wide()) news.insertAdjacentHTML('beforeend', `<div class="pair">${got[0].map(col).join('')}</div>`);
  else { const few = rest.slice(0, 6), c = lay(6)[0].map((x) => x.filter((h) => h.includes('class="item"'))); news.insertAdjacentHTML('beforeend', `<div class="pair">${c.map(col).join('')}</div>${n > few.length ? `<h3 class="sub">In brief</h3>${rest.slice(6).map(line).join('')}` : ''}`); }
  v.hidden = hid;
}
function drawPaper(day = S.day) {
  S.day = day; tint('paper', day); $('#paper').classList.remove('dense');
  const T = on(day), lead = T.find((t) => t.lead) || T[0], rest = T.filter((t) => t !== lead), late = day === TODAY;
  const prev = [...new Set(ALL.map((t) => t.day))].filter((d) => d < day).pop();
  const under = prev ? `<button class="under d${dow(prev)}" data-day="${prev}"><span>${late ? 'Yesterday, ' + DAYS[dow(prev)] : long(prev)}</span><span>${many(on(prev).length)}</span></button>` : '';
  const ears = `<div class="ears"><p>${moon(day)},<br>${SKY[(lead || { wx: 'clear' }).wx]}</p><h1 class="name">Feed</h1><p>${late ? (app.classList.contains('night') ? 'Night' : 'Late') : 'Final'}<br>edition</p></div><div class="dateline"><span>${long(day)} 2026</span><span>${many(T.length)}</span></div>`;
  if (!lead) { draws.paper = null; body('paper').innerHTML = ears + `<div class="none">${EMPTY.today()}<h2 class="H">Nothing happened today. Yet.</h2><p class="say">The first thing you write is the front page.</p></div>` + under; return; }
  const [hd, more] = cut(lead.text), n = rest.length;
  body('paper').innerHTML = ears + `<canvas class="pic" role="img" aria-label="${moon(day)} and ${SKY[lead.wx]}, ${HOW[lead.place]}, printed in dots"></canvas><div class="news">
    <button class="lead" data-story="${lead.id}">${hd ? `<h2 class="H" style="font-size:${size(hd.length) - (n ? 0 : -4)}px">${dot(lead)}${esc(hd)}</h2>` : ''}${more ? `<p class="rest">${esc(more.length > 220 ? more.slice(0, 210).replace(/\s\S*$/, '') + '…' : more)}</p>` : ''}<p class="by">${by(lead)}</p></button></div>` + under;
  setColumns(rest);
  draws.paper = () => picture($('.pic', $('#paper')), lead);
}
function drawStory(id = S.story) {
  const t = ALL.find((x) => x.id === id); S.story = id; tint('story', t.day);
  const [hd, more] = cut(t.text), words = t.text.split(/\s+/).length;
  body('story').innerHTML = `<div class="top"><button class="txt" data-close aria-label="Back">${BACK}${t.day === TODAY ? 'Today' : long(t.day)}</button></div><div class="wire" style="margin-top:6px"><i></i></div>
    ${hd ? `<h1 class="H" style="font-size:${size(hd.length, -2)}px">${esc(hd)}</h1>` : '<div style="height:20px"></div>'}${more ? `<p class="long">${esc(more)}</p>` : ''}<p class="by" style="font-size:15px">${by(t)}</p>${t.fixed ? `<p class="by fixed" style="font-size:15px;margin-top:3px">Corrected at ${t.fixed}. <button style="text-decoration:underline">See the first version</button></p>` : ''}
    <dl class="facts"><div><dt>Printed</dt><dd>${long(t.day)}</dd></div><div><dt>Sky</dt><dd>${moon(t.day)}, ${SKY[t.wx]}</dd></div><div><dt>Length</dt><dd>${words} words</dd></div></dl>`;
  $('#sbar').innerHTML = `<button class="btn" data-edit style="display:flex">Edit</button>${t === (on(t.day).find((x) => x.lead) || on(t.day)[0]) ? '' : '<button class="btn2" data-lead>Make it the lead</button>'}<button class="btn2" data-del aria-label="Delete"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button>`;
}
const tile = (day) => { const T = on(day), l = T.find((t) => t.lead) || T[0]; return `<button class="tile d${dow(day)}" data-day="${day}" data-n="${Math.min(3, T.length)}" aria-label="${long(day)}, ${many(T.length)}"><b>${at(day).getDate()}<small>${DAYS[dow(day)].slice(0, 3)}</small></b><span>${esc(l.text)}</span></button>`; };
function drawStand() {
  const days = [...new Set(ALL.map((t) => t.day))].reverse(); let html = `<div class="top"><h1 class="title">Papers</h1><button class="txt" data-go="settings" aria-label="Settings"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg></button></div>
    <label class="find"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/></svg><span class="sr">Find a story</span><input id="q" type="search" placeholder="Find a story" autocomplete="off"></label><div id="found">`;
  for (let m = 11; m >= 0; m--) { const d = days.filter((x) => +x.slice(5, 7) === m + 1); if (d.length) html += `<div class="month"><h2>${MONTHS[m]}</h2><span>${ALL.filter((t) => +t.day.slice(5, 7) === m + 1).length} thoughts</span></div><div class="tiles">${d.map(tile).join('')}</div>`; }
  if (!days.length) html += `<div class="none">${EMPTY.papers()}<h2 class="H">No papers so far.</h2><p class="say">Every day you write becomes one, and lands here.</p></div>`;
  body('stand').innerHTML = html + '</div>'; tint('stand', TODAY);
}
function find(q) {
  const box = $('#found'); q = q.trim().toLowerCase(); if (!q) { const v = $('#q').value; drawStand(); $('#q').value = v; $('#q').focus(); return; }
  const hits = ALL.filter((t, i, a) => t.text.toLowerCase().includes(q) && a.findLastIndex((o) => o.text === t.text) === i).reverse(), re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  box.innerHTML = `<p style="font-size:15px;color:var(--soft);margin:12px 0">${hits.length ? `${many(hits.length, 'stor').replace('stors', 'stories').replace(/stor$/, 'story')} with “${esc(q)}”` : `Nothing printed mentions “${esc(q)}”.`}</p>` + hits.slice(0, 40).map((t, i) => `<button class="hit" data-story="${t.id}" style="--k:${Math.min(i, 8)}">${esc(t.text).replace(re, (m) => `<mark>${m}</mark>`)}<p class="by">${long(t.day)}, ${clock(t.h, t.m)}</p></button>`).join('');
  if (!hits.length) { box.innerHTML = `<div class="none">${EMPTY.search()}<h2 class="H">Nothing printed mentions “${esc(q)}”.</h2></div>`; return; }
  $$('.hit', box).slice(0, 8).forEach((e, i) => move(e, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 200, 'out', i * 28));
}
/* The back page */
const top1 = (f) => { const c = {}; ALL.forEach((t) => { const k = f(t); c[k] = (c[k] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]; };
function clues() {
  const hours = ['TWELVE', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN'];
  const w = top1((t) => dow(t.day)), h = top1((t) => t.h), p = top1((t) => t.place), m = top1((t) => +t.day.slice(5, 7)), x = top1((t) => t.wx);
  return [['Your busiest day of the week', DAYS[w[0]], `${w[1]} of ${ALL.length}`], ['The hour your head is loudest', hours[h[0] % 12], `${h[1]} came after ${h[0] % 12} pm`], ['Where most of it happens', p[0], `${p[1]} of ${ALL.length}`], ['Your fullest month', MONTHS[m[0] - 1], `${m[1]} thoughts`], ['The sky you think best under', x[0], `${x[1]} of ${ALL.length}`]];
}
let shift = 0;
function drawBack() {
  tint('back', TODAY); const days = new Set(ALL.map((t) => t.day)).size;
  if (ALL.length < 10) { draws.back = null; body('back').innerHTML = `<div style="display:flex;align-items:baseline;justify-content:space-between;padding:12px 0 8px"><h1 class="title">The back page</h1><p style="font-size:15px;font-weight:600">2026</p></div><div class="wire"><i></i></div><div class="none" style="padding-top:14px">${EMPTY.back()}<h2 class="H">Too early for a crossword.</h2><p class="say">Come back when you have written ten thoughts. ${ALL.length ? WORDS[ALL.length] + ' so far.' : ''}</p></div>`; return; }
  const C = clues();
  body('back').innerHTML = `<div style="display:flex;align-items:baseline;justify-content:space-between;padding:12px 0 8px"><h1 class="title">The back page</h1><p style="font-size:15px;font-weight:600">2026</p></div><div class="wire"><i></i></div><div class="grid"><div><p class="say">Your year as a crossword. White squares are the ${days} days you wrote. Black ones kept quiet.</p><canvas id="cw" role="img" aria-label="The year in squares: ${days} days written"></canvas><p id="where">Press a white square to open that day.</p></div><div id="clues">${[0, 1, 2].map((i) => clue(C[(i + shift) % C.length], i)).join('')}</div></div>`;
  draws.back = () => cross($('#cw'));
}
const clue = ([q, a, n], i) => `<div class="clue"><p>${i + 1}. ${q}</p><span><span class="boxes" role="img" aria-label="${a}">${[...a.toUpperCase()].map((l) => `<i><b>${l}</b></i>`).join('')}</span><em>${n}</em></span></div>`;
const YEAR = Array.from({ length: 357 }, (_, i) => { const d = new Date(2026, 0, 1 + i, 12); return `2026-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
function cross(cv) {
  const w = cv.clientWidth, h = w * 17 / 21, k = 2, g = cv.getContext('2d'), css = getComputedStyle(cv), c = w / 21, wrote = new Set(ALL.map((t) => t.day));
  cv.width = w * k; cv.height = h * k; const ink = css.getPropertyValue('--ink'), sq = css.getPropertyValue('--sq'), spot = css.getPropertyValue('--spot'), line = css.getPropertyValue('--line');
  const night = !!cv.closest('.night');
  return (p = 1) => {
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
    YEAR.forEach((d, i) => { const x = i % 21, y = Math.floor(i / 21), q = Math.max(0, Math.min(1, (p * 1.5 - (x + y) / 38) * 2.4)), e = 1 - (1 - q) ** 3, z = (c + .3) * e;
      g.fillStyle = d === TODAY ? spot : wrote.has(d) ? sq : night ? '#0C080D' : ink; if (e > 0) g.fillRect(x * c + (c - z) / 2, y * c + (c - z) / 2, z, z); });
    g.strokeStyle = night ? line : ink; g.lineWidth = 1; g.beginPath(); for (let i = 0; i <= 21; i++) { const x = Math.min(w - .5, Math.max(.5, i * c)); g.moveTo(x, 0); g.lineTo(x, h); } for (let i = 0; i <= 17; i++) { const y = Math.min(h - .5, Math.max(.5, i * c)); g.moveTo(0, y); g.lineTo(w, y); } g.stroke();
  };
}
/* Each time the page is come to, its clues are solved, one soon after another. */
const unsolved = () => $('#back').classList.add('unsolved');
async function solve() {
  const all = $$('#back .clue').flatMap((c, i) => { const l = $$('.boxes b', c); return [move($('em', c), [{ opacity: 0, transform: 'translateX(-8px)' }, { opacity: 1, transform: 'none' }], 240, 'out', i * 160 + l.length * 45), ...l.map((e, k) => move(e, [{ opacity: 0, transform: 'rotateX(-90deg) translateY(-8px)' }, { opacity: 1, transform: 'none' }], 210, 'snap', i * 160 + k * 45))]; });
  $('#back').classList.remove('unsolved'); await Promise.all(all);
}
/* Settings */
function drawSettings() {
  const r = (t, s, id, c) => `<label class="row"><span>${t}<small>${s}</small></span><input class="sw" type="checkbox" id="${id}"${c ? ' checked' : ''}></label>`, a = (t, s, p) => `<button class="row"${p ? ` data-page="${p}"` : ''}><span>${t}<small>${s}</small></span><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>`;
  body('settings').innerHTML = `<div class="top"><button class="txt" data-go="stand">${BACK}Papers</button></div><h1 class="title" style="margin:6px 0 4px">Settings</h1>${r('Night edition', 'Dark paper. Follows your phone unless you change it.', 'sNight', app.classList.contains('night'))}${r('Say where I am', 'Each thought gets a place name, worked out on your phone.', 'sPlace', 1)}${r('Note the weather', 'Your server asks for it, with a rounded location.', 'sWx', 1)}${r('Lock', 'Asks for your passcode after five minutes away.', 'sLock', 1)}${a('Passcode', 'Change it, passkeys, and how soon it asks', 'passcode')}${a('Devices', 'This one and 2 others', 'devices')}${a('API tokens', '2 in use', 'tokens')}${a('Connection', 'Your Supabase, and what goes over the wire')}${a('Bring in and take out', 'Export everything as plain files')}${a('Write from anywhere', 'Shortcut and Action button')}${a('Thrown away', 'Kept for thirty days')}${a('Places', 'Your own names for them')}<div class="row"><span>Demo mode<small>Invented things, to show somebody.</small></span><button class="small">Open</button></div>${a('About', 'Version 2.1.0, API')}${r('Signal', 'Only in this prototype: switch it off to try writing offline.', 'sSig', S.online)}`;
  tint('settings', TODAY);
}
/* The pages of the settings */
const CHEV = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.500l6 6 6-6"/></svg>';
/* (The devices, the tokens and the passcode's page are the shared screens', approved on 27 December 2026.) */
const KNOWN = { devices: [['Safari on iPhone', 'Here now', ''], ['Feed on iPhone', 'Last seen 4 minutes ago', 'Sign out'], ['Chrome on MacBook', 'Last seen yesterday', 'Sign out']], tokens: [['iPhone app', 'fd_8Kq2…, never used', 'Stop it'], ['Morning script', 'fd_x2Af…, used today', 'Stop it']], passkeys: [['This iPhone', 'Added today, used today', 'Remove'], ['MacBook', 'Added 3 December, used yesterday', 'Remove']] };
const known = (what) => KNOWN[what].map(([a, b, c]) => `<li><span>${a}<small>${b}</small></span>${c ? `<button class="small">${c}</button>` : '<b class="this-one">This one</b>'}</li>`).join('');
const head = (t, back = 'Settings', to = 'data-go="settings"') => `<div class="top"><button class="txt" ${to}>${BACK}${back}</button></div><h1 class="title" style="margin:6px 0 4px">${t}</h1>`;
const PAGES = {
  devices: () => head('Devices') + `<ul class="list" data-list="devices">${known('devices')}</ul><div class="two"><button class="btn2">Sign out here</button><button class="btn2">Sign out everywhere</button></div><p class="note">Tokens go on working. Stop them under API tokens.</p>`,
  tokens: () => head('API tokens') + `<p class="say">For your iPhone app, a Shortcut or a script. Whoever has one can read and write everything here.</p>
    <ul class="list" data-list="tokens">${known('tokens')}</ul>
    <label class="field">What is the new one for?<input id="tn" placeholder="iPhone app" autocomplete="off"></label><button class="btn main" data-mint type="button">Make a token</button>`,
  passcode: () => head('Passcode') + `<p class="say">It opens Feed on every device.</p><button class="row" data-page="pad"><span>Change it<small>6 to 12 digits. It asks for the one you have first.</small></span><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button><label class="row"><span>Ask for it<small>When you come back after</small></span><span class="choice"><select><option>Five minutes</option><option>An hour</option><option>Never</option></select>${CHEV}</span></label>
    <h2 class="sec">Passkeys</h2><ul class="list" data-list="passkeys">${known('passkeys')}</ul><button class="btn2">${PLUS}Add a passkey</button><p class="note">Face ID, Touch ID or a security key. A passkey is optional: the passcode always works too.</p><p class="note">Forgotten your passcode? Start the container once with <code>RESET_PASSCODE=1</code>.</p><p class="note">The lock keeps your thoughts from other eyes on this device. It is not encryption.</p>`
};
const PLUS = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
function drawPage(which) { const v = $('#page'); v.className = 'view d' + dow(TODAY); if (which === 'pad') return drawPad(); body('page').innerHTML = PAGES[which](); }
/* What the server knows comes a moment later. Its place is kept, in blind type; then each line is printed, from the top. */
async function comes(list, ready) {
  const ul = $(`[data-list="${list}"]`), li = [...ul.children], b = blindRows(ul); ul.classList.add('waits'); ul.append(b); await ready;
  ul.classList.remove('waits'); await Promise.all([...li.flatMap((e, i) => [...e.children].map((c) => move(c, [{ clipPath: 'inset(0px 0px 100% 0px)' }, { clipPath: 'inset(0px 0px 0px 0px)' }], 280, 'io', i * 80))), ...[...b.children].map((e) => move(e, [{ opacity: 1 }, { opacity: 0 }], 220, 'io', +e.dataset.i * 80 + 40).then(() => e.remove()))]); b.remove();
}
function blindRows(ul) { const b = make('blind'), o = ul.getBoundingClientRect(); [...ul.children].forEach((li, i) => $$('span,small,button', li).forEach((e) => { const g = document.createRange(); g.selectNodeContents(e.tagName === 'SPAN' ? e.firstChild : e); const r = e.tagName === 'BUTTON' ? e.getBoundingClientRect() : g.getBoundingClientRect(), h = e.tagName === 'BUTTON' ? r.height : r.height * .56, bar = document.createElement('i'); bar.dataset.i = i; Object.assign(bar.style, { left: r.left - o.left + 'px', top: r.top - o.top + (r.height - h) / 2 + 'px', width: r.width + 'px', height: h + 'px', borderRadius: e.tagName === 'BUTTON' ? '8px' : '' }); b.append(bar); })); return b; }
/* A new token is beside the address, both with a sign to copy them. It is there at once, and the rest moves down for it. */
const COPY = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.500 8h7a2.500 2.500 0 0 1 2.500 2.500v7a2.500 2.500 0 0 1-2.500 2.500h-7a2.500 2.500 0 0 1-2.500-2.500v-7a2.500 2.500 0 0 1 2.500-2.500M16 5.500A2 2 0 0 0 14 4H6a2 2 0 0 0-2 2v8a2 2 0 0 0 1.500 2"/></svg>';
function minted(name = 'iPhone app', token = 'fd_7Hx7Hx7Hx7Hx7Hx7Hx7Hx7Hx') {
  const line = (n, v) => `<div class="copies"><b>${n}</b><div><code>${v}</code><button>${COPY}</button></div></div>`;
  $('#page .say').insertAdjacentHTML('afterend', `<div class="made"><b>For ${name === 'iPhone app' ? 'the iPhone app' : esc(name)}</b><p>${name === 'iPhone app' ? 'Type both into the app once. ' : ''}The token is shown only now.</p>${line('Address', 'https://feed.example.com')}${line('Token', token)}</div>`);
}
/* What can't be undone is asked first: from the foot of a phone, in the middle on a computer. */
function asks(question, about, verb) {
  $('#asking')?.remove(); const e = document.createElement('div'); e.id = 'asking'; e.className = 'd' + dow(TODAY); app.append(e);
  e.innerHTML = `<i></i><div class="ask"><h2>${question}</h2><p class="say">${about}</p><div class="two"><button class="btn2 danger">${verb}</button><button class="btn2">Stay</button></div></div>`;
}
/* Changing the passcode: the squares of the lock. The one now, a new one, and that one once more. */
const PAD = { step: 0, typed: '', first: '', n: 6, busy: false }, ASKS = [['Your passcode now', ''], ['A new one', 'Six digits, or more'], ['Once more', 'So that it is the one you meant']];
const slots = (n) => '<i></i>'.repeat(n);
function drawPad() {
  Object.assign(PAD, { step: 0, typed: '', first: '', n: 6, busy: false });
  body('page').innerHTML = `<div class="top"><button class="txt" data-page="passcode">${BACK}Passcode</button></div><div class="pad"><h1 class="title" id="pask">${ASKS[0][0]}</h1><div class="slots" id="pslots">${slots(6)}</div><p id="psay">${ASKS[0][1]}</p><div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-pk="${n}">${n}</button>`).join('')}<button class="t" data-pk="more" style="visibility:hidden">Longer</button><button data-pk="0">0</button><button class="t" data-pk="del">Delete</button></div></div>`;
}
async function ask(step, n = PAD.n) {
  const all = $$('#pslots i'); await Promise.all(all.map((e, i) => move(e, [{ transform: 'none' }, { transform: 'rotateX(90deg)' }], 130, 'fall', i * 18).then(() => (e.style.visibility = 'hidden'))));
  Object.assign(PAD, { step, typed: '', n }); $('#pslots').innerHTML = slots(n); $('#pslots').dataset.n = n; $('#psay').textContent = ''; typeset($('#pask'), ASKS[step][0]); typeset($('#psay'), ASKS[step][1]); $('[data-pk=more]').style.visibility = step === 1 ? '' : 'hidden';
  await Promise.all($$('#pslots i').map((e, i) => move(e, [{ transform: 'rotateX(-90deg)' }, { transform: 'none' }], 170, 'out', i * 18)));
}
async function pad(k) {
  if (PAD.busy) return;
  if (k === 'more') { if (PAD.n < 12) { PAD.n++; $('#pslots').insertAdjacentHTML('beforeend', '<i></i>'); $('#pslots').dataset.n = PAD.n; const l = $('#pslots').lastElementChild; await move(l, [{ transform: 'rotateX(-90deg)' }, { transform: 'none' }], 170, 'out'); } return; }
  PAD.typed = k === 'del' ? PAD.typed.slice(0, -1) : (PAD.typed + k).slice(0, PAD.n); $$('#pslots i').forEach((e, i) => e.classList.toggle('on', i < PAD.typed.length)); if (PAD.typed.length < PAD.n) return;
  PAD.busy = true; await wait(190); const wrong = async (say) => { typeset($('#psay'), say); await move($('#pslots'), [0, -11, 9, -6, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), 340, 'lin'); PAD.typed = ''; $$('#pslots i').forEach((e) => e.classList.remove('on')); };
  if (PAD.step === 0) PAD.typed === '000000' ? await wrong('Not that one.') : await ask(1); else if (PAD.step === 1) { PAD.first = PAD.typed; await ask(2); }
  else if (PAD.typed !== PAD.first) { await wrong('That was another one. From the start.'); await ask(1); } else { await page('passcode'); slip('The passcode is changed.', '', null, 4000); }
  PAD.busy = false;
}
/* The lock: no words, a stand that is not open yet, the squares and the keys. The picture is the one of the
   shared screens, approved on 27 December 2026, in the colours of the day's paper. */
function standArt(w, h) { const p = 0; const W=w>600?560:402,H=Math.round(W*h/w)+48,k=W/402,cx=W/2,g=H-52,n=Math.ceil(W/38),sh=Math.max(60,g-58);
 const pat=[.75,1.25,1.75].map((r,i)=>`<pattern id="fd${i}" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="${r}" fill="var(--spot)"/><circle cx="4.5" cy="4.5" r="${r}" fill="var(--spot)"/></pattern>`).join('');
 const cols = [6, 4, 3, 1, 5, 2, 0];
 const shelf=Array.from({length:Math.ceil((W-48)/50)},(_,i)=>Array.from({length:Math.ceil((g-100)/62)},(_,r)=>`<g class="d${cols[(i*3+r*2)%7]}" transform="translate(${30+i*50} ${112+r*62})"><path d="M0 0h40v50H0z" fill="var(--paper)" stroke="var(--ink)" stroke-width="2"/><path d="M6 9h28" stroke="var(--ink)" stroke-width="4"/><path d="M6 17h28M6 22h28M6 27h28M6 32h16" stroke="var(--ink)" stroke-width="1.2"/></g>`).join('')).join('');
 const slats=Array.from({length:Math.floor((g-98)/13)},(_,i)=>`<path d="M24 ${84+i*13}h${W-48}" stroke="var(--spot)" stroke-width="2"/>`).join('');
 const cat=`<g transform="translate(${cx+4} ${g-44})"><g class="breathe"><path d="M-42 0C-47-24-26-39 3-39C32-39 48-21 45 0Z" fill="var(--ink)"/><path d="M12-4C10-19 24-28 36-21" stroke="var(--paper)" stroke-width="2" fill="none"/></g><path d="M-52-20L-50-37L-39-28L-31-29L-21-38L-18-20Z" fill="var(--ink)" stroke="var(--paper)" stroke-width="2"/><ellipse cx="-35" cy="-14" rx="18.500" ry="15" fill="var(--ink)" stroke="var(--paper)" stroke-width="2"/><path d="M-50-20L-49-34L-39-26L-31-27L-22-35L-19-20Z" fill="var(--ink)"/><path d="M-46-13q4 3.500 8 0M-32-13q4 3.500 8 0M-37-7.500l2 1.500 2-1.500" stroke="var(--paper)" stroke-width="1.800" fill="none"/><path class="tail" d="M40-3c13 3 17 17 9 27c-4 5-10 5-12 1" stroke="var(--ink)" stroke-width="8" fill="none" stroke-linecap="round"/></g>`;
 const bundle=`<g transform="translate(${cx-72} ${g-44})">${[0,1,2,3].map(i=>`<rect x="${i%2?2:0}" y="${i*13}" width="${i%2?142:146}" height="13" rx="4" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.200"/><path d="M8 ${i*13+6.500}h${i%2?122:130}" stroke="var(--ink)" stroke-width="1"/>`).join('')}<path class="twine" d="M46-1V53M100-1V53" stroke="var(--spot)" stroke-width="4"/></g>`;
 return `<svg class="standart" viewBox="0 48 ${W} ${H-48}" style="--p:${p}"><defs>${pat}<clipPath id="fdc"><path d="M24 30h${W-48}v${g-30}H24z"/></clipPath></defs><path d="M0 0h${W}v${H}H0z" fill="var(--paper)"/><path d="M0 0h${W}v${g}H0z" fill="url(#fd1)"/><path d="M24 30h${W-48}v${g-30}H24z" fill="var(--paper)"/><g clip-path="url(#fdc)">${shelf}<g class="shutter" style="transform:translateY(calc(var(--p)*-${sh*.42}px))"><path d="M24 30h${W-48}v${g-30}H24z" fill="var(--paper)"/><path d="M24 30h${W-48}v${g-30}H24z" fill="url(#fd0)"/>${slats}<path d="M24 ${g-9}h${W-48}v7H24z" fill="var(--ink)"/><rect x="${cx-18}" y="${g-22}" width="36" height="9" rx="4.500" fill="var(--ink)"/></g></g><path d="M20 26V${g}M${W-20} 26V${g}" stroke="var(--ink)" stroke-width="8"/><path d="M0 ${g}h${W}v52H0z" fill="var(--paper)"/><path d="M0 ${g}h${W}v52H0z" fill="url(#fd2)"/><path d="M0 ${g}h${W}" stroke="var(--ink)" stroke-width="3"/>${bundle}${cat}<path d="M0 0h${W}v52H0z" fill="var(--paper)"/><path d="M0 50h${W}" stroke="var(--ink)" stroke-width="4"/>${Array.from({length:n+1},(_,i)=>`<path d="M${i*38} 50h38v24a19 15 0 0 1-38 0z" fill="${i%2?'var(--paper)':'var(--ink)'}" stroke="var(--ink)" stroke-width="2"/>`).join('')}</svg>`}
function drawLock() {
  S.locked = ''; $('#lock').className = 'view d' + dow(TODAY); $('#lock').innerHTML = `<div class="shopfront"></div><div class="pin"><div class="slots" role="img" aria-label="Passcode">${'<i></i>'.repeat(6)}</div><p id="lsay"></p><div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-key="${n}">${n}</button>`).join('')}<span></span><button data-key="0">0</button><button class="t" data-key="del">Delete</button></div></div>`;
  requestAnimationFrame(() => { const e = $('.shopfront'), c = getComputedStyle(e); e.innerHTML = standArt(e.clientWidth, e.clientHeight - parseFloat(c.paddingTop)); });
}
const lift = () => $('.standart')?.style.setProperty('--p', S.locked.length / 6);
async function key(k) {
  if (k === 'face') { S.locked = '111111'; $$('.slots i').forEach((e, i) => setTimeout(() => e.classList.add('on'), i * 35 * SP)); await wait(330); return unlock(); }
  $('#lsay').textContent = ''; if (k === 'del') S.locked = S.locked.slice(0, -1); else if (S.locked.length < 6) S.locked += k;
  $$('.slots i').forEach((e, i) => e.classList.toggle('on', i < S.locked.length));
  lift(); if (S.locked.length === 6) { await wait(190); if (S.locked === '000000') { $('#lsay').textContent = 'Not that one.'; await move($('.slots'), [0, -11, 9, -6, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), 340, 'lin'); S.locked = ''; lift(); $$('.slots i').forEach((e) => e.classList.remove('on')); } else unlock(); }
}
async function unlock() { $('.standart').classList.add('opens'); await wait(420); const r = $('.slots').getBoundingClientRect(); await Promise.all($$('.slots i').map((e, i) => move(e, [{ transform: 'none' }, { transform: 'rotateX(90deg)' }], 130, 'fall', i * 22).then(() => (e.style.visibility = 'hidden')))); await unfold('write', rel(r)); meta(); }
/* Setup */
let step = 0;
const STEPS = [['Where do your papers live?', 'Feed keeps everything in your own Supabase.', [['Supabase address', 'https://database.example.com', 1], ['Anon key', 'eyJhbGciOi…', 1], ['Service role key', '••••••••••••', 'That is the anon key again. The service role key is the other one.']], ['Reached it', 'Both keys work', 'Live updates are on', 'Tables are ready'], 'Connect'], ['Choose a passcode', 'Six digits or more. It opens Feed on every device.', [['Passcode', '••••••']], ['Your key is made', 'This device is signed in'], 'Set it'], ['Two small things', 'Both are optional, and both can change later.', null, null, 'Print the first edition']];
/* (A field is looked at as it is left, and says what is wrong: the shared screens', approved on 27 December 2026.) */
const TICK = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4.500 4.500L19 7"/></svg>';
function drawSetup() {
  const [h, p, f, c, b] = STEPS[step];
  body('setup').innerHTML = `<div class="top"><p>Setting up Feed</p><p>${step + 1} of 3</p></div><div class="steps">${STEPS.map((_, i) => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div><h1 class="title" style="line-height:44px">${h}</h1><p class="say">${p}</p>${f ? f.map(([l, v, is], i) => `<label class="field">${l}<span><input value="${v}" id="f${i}">${is === 1 ? TICK : ''}</span>${is && is !== 1 ? `<small>${is}</small>` : ''}</label>`).join('') + (step ? '' : '<details class="more"><summary>The tables can’t be made with the keys alone?</summary></details>') : `<label class="row"><span>Say where I am<small>Worked out on your phone</small></span><input class="sw" type="checkbox" checked></label><label class="row"><span>Note the weather<small>Your server asks, with a rounded location</small></span><input class="sw" type="checkbox"></label>`}${c ? `<ul class="checks">${c.map((x) => `<li><b><span>×</span></b>${x}</li>`).join('')}</ul>` : ''}<button class="btn" data-next style="width:100%;margin-top:24px">${b}</button>`;
  tint('setup', TODAY);
}
async function next() {
  for (const li of $$('#setup .checks li')) { await wait(260); li.classList.add('ok'); move($('span', li), [{ transform: 'scale(2.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], 200, 'out'); move(li, [{ transform: 'translateX(5px)' }, { transform: 'none' }], 200); }
  $$('#setup .steps i')[step].classList.add('on'); await wait(480);
  if (step === 2) { step = 0; return go('write', 'fresh'); }
  const old = snap('setup'); fx.append(old); step++; drawSetup();
  await Promise.all([move(old, [{ transform: 'none' }, { transform: 'translateY(-104%)' }], 460, 'io').then(() => old.remove()), move($('#setup'), [{ transform: 'translateY(60px)' }, { transform: 'none' }], 460, 'io')]);
}
