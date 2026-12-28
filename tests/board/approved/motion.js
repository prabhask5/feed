/* The press: how one screen becomes another, and what is on the page while something is read.
   Paper moves between places. Ink is what arrives. Only transform, opacity and clip-path ever move. */
const ids = ['write', 'paper', 'story', 'stand', 'back', 'settings', 'page', 'lock', 'setup', 'first'];
const wide = () => app.clientWidth >= 900;
const base = app.getBoundingClientRect.bind(app);
const rel = (r) => { const b = base(); return { x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height }; };
const place = (e, r) => Object.assign(e.style, { inset: 'auto', left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
let cur = 'write', busy = 0;
function show(name) { ids.forEach((i) => { const v = $('#' + i); v.hidden = i !== name && !(wide() && i === 'write' && !['lock', 'setup', 'first'].includes(name)); v.style.visibility = ''; }); cur = name; }
/* A picture of a screen that can be folded, turned or torn */
function snap(name) {
  const v = $('#' + name), c = v.cloneNode(true), a = $$('canvas', v), s = $$('.scroll', v).map((e) => e.scrollTop);
  c.hidden = false; c.style.visibility = ''; place(c, rel(v.getBoundingClientRect()));
  $$('canvas', c).forEach((e, i) => { e.width = a[i].width; e.height = a[i].height; if (a[i].width) e.getContext('2d').drawImage(a[i], 0, 0); });
  $$('textarea', c).forEach((e, i) => (e.value = $$('textarea', v)[i].value));
  c.put = (into) => { into.append(c); $$('.scroll', c).forEach((e, i) => (e.scrollTop = s[i])); return c; };
  return c;
}
const ink = (name) => draws[name]?.()(1);
function roller(dry) { const r = make('roller' + (dry ? ' dry' : ''), '<div class="tex"></div>'); return r; }
/* If something is still moving when the next thing is asked for, it arrives at once. */
async function settle() { if (!busy) return; document.getAnimations().forEach((a) => { if (a.effect?.getComputedTiming().iterations !== Infinity) try { a.finish(); } catch {} }); await new Promise((r) => setTimeout(r, 30)); }

/* ---- paper ---- */
/* A folded paper leaves `from`, grows, and opens downwards. With back = true it folds up and goes there. */
async function sheet(name, from, back) {
  const v = $('#' + name), R = rel(v.getBoundingClientRect()), w = make(''), cls = v.className.replace('view', '');
  place(w, R); w.style.transformOrigin = '0 0'; w.style.perspective = '1500px';
  const top = make('half'); top.style.top = 0; const low = make(''); low.className = cls; Object.assign(low.style, { position: 'absolute', left: 0, right: 0, top: '50%', height: '50%', transformOrigin: '50% 0', transformStyle: 'preserve-3d' });
  const face = make('face'), a = snap(name), b = snap(name), paper = make('bk'); fx.append(w); w.append(top, low); low.append(face, paper);
  a.put(top); b.put(face); for (const [c, y] of [[a, 0], [b, -R.h / 2]]) Object.assign(c.style, { left: 0, top: y + 'px' });
  v.style.visibility = 'hidden';
  const small = `translate(${from.x - R.x}px,${from.y - R.y}px) scale(${from.w / R.w},${from.h / (R.h / 2)})`, near = `translate(0px,${R.h * .2}px) scale(.94,.94)`;
  const flight = [{ transform: small, opacity: 0 }, { transform: small, opacity: 1, offset: .09 }, { transform: near, offset: .55 }, { transform: 'none' }], fold = [{ transform: 'rotateX(179deg)' }, { transform: 'rotateX(179deg)', offset: .3 }, { transform: 'rotateX(0deg)' }];
  if (back) { const rev = (f) => f.map((k) => ({ ...k, offset: k.offset === undefined ? undefined : 1 - k.offset })).reverse(); await Promise.all([move(w, rev(flight), 520, 'io'), move(low, rev(fold), 520, 'io')]); }
  else await Promise.all([move(w, flight, 560, 'io'), move(low, fold, 560, 'io')]);
  w.remove(); v.style.visibility = '';
}
async function unfold(name, from) { const old = $('#' + cur); $('#' + name).hidden = false; ink(name); const o = old && old.id !== name && !old.hidden && !(wide() && old.id === 'write') ? move(old, [{ transform: 'none', opacity: 1 }, { transform: 'scale(.95)', opacity: .5 }], 560, 'io') : 0; await Promise.all([sheet(name, from), o]); show(name); }
async function foldTo(name, to) { const old = cur; $('#' + name).hidden = false; ink(name); const p = sheet(old, to(), true); move($('#' + name), [{ transform: 'scale(.95)', opacity: .5 }, { transform: 'none', opacity: 1 }], 520, 'io'); await p; show(name); }
async function flip(name, dir = 1) {
  const old = $('#' + cur), nw = $('#' + name), R = rel((old.hidden || (wide() && cur === 'write') ? nw : old).getBoundingClientRect()); nw.hidden = false; const RR = R.w ? R : rel(nw.getBoundingClientRect());
  const d = draws[name]?.(); if (name === 'back') d?.(0); else d?.(1);
  const w = make(''), card = make(''); place(w, RR); w.style.perspective = '1700px'; Object.assign(card.style, { position: 'absolute', inset: 0, transformStyle: 'preserve-3d' });
  const f = make('face'), b = make('face'); b.style.transform = 'rotateY(180deg)'; fx.append(w); w.append(card); card.append(f, b);
  const s1 = snap(cur).put(f), s2 = snap(name).put(b); for (const s of [s1, s2]) Object.assign(s.style, { left: 0, top: 0 });
  old.style.visibility = nw.style.visibility = 'hidden'; if (wide()) $('#write').style.visibility = '';
  /* Each side is there for its own half of the turn, keys and all. */
  const half = (e, a, z) => move(e, [{ opacity: a, offset: 0 }, { opacity: a, offset: .5 }, { opacity: z, offset: .5 }, { opacity: z, offset: 1 }], 640, 'io'); half(f, 1, 0); half(b, 0, 1);
  await move(card, [{ transform: 'none' }, { transform: `scale(.86) rotateY(${-90 * dir}deg)` }, { transform: `rotateY(${-180 * dir}deg)` }], 640, 'io');
  show(name); w.remove(); if (name === 'back') { solve(); run(d, 520); }
}
/* A story lifts out of its place on the page */
async function openStory(id, from) {
  const old = $('#' + cur); S.from = cur; drawStory(id); const v = $('#story'), src = from && $('.H,.rest', from) || from, a = src && rel(src.getBoundingClientRect()), r = from && rel(from.getBoundingClientRect()), fs = src && parseFloat(getComputedStyle(src).fontSize);
  v.hidden = false; if (!r) return show('story'); const R = rel(v.getBoundingClientRect()), h = $('.H,.long', v), b = rel(h.getBoundingClientRect()), k = fs / parseFloat(getComputedStyle(h).fontSize);
  move(old, [{ transform: 'none', opacity: 1 }, { transform: 'scale(.94)', opacity: .35 }], 420, 'io'); $$('.top,.wire,.by', v).forEach((e) => move(e, [{ opacity: 0 }, { opacity: 1 }], 200, 'out', 240));
  $$('.facts div', v).forEach((e, i) => move(e, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], 260, 'out', 230 + i * 45));
  h.style.transformOrigin = '0 0'; move(h, [{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${k})` }, { transform: 'none' }], 420, 'io');
  await move(v, [{ clipPath: `inset(${r.y - R.y - 6}px ${R.x + R.w - r.x - r.w - 8}px ${R.y + R.h - r.y - r.h - 6}px ${r.x - R.x - 8}px round 6px)` }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], 420, 'io');
  show('story');
}
async function closeStory() {
  const v = $('#story'), name = S.from; if (name === 'paper') { const y = $('#paper .scroll').scrollTop; drawPaper(); $('#paper').hidden = false; $('#paper .scroll').scrollTop = y; } else $('#' + name).hidden = false; ink(name);
  const t = $(`#${name} [data-story="${S.story}"]`), r = t && rel(t.getBoundingClientRect()), R = rel(v.getBoundingClientRect());
  if (r) { const h = $('.H,.long', v), src = $('.H,.rest', t) || t, a = rel(src.getBoundingClientRect()), b = rel(h.getBoundingClientRect()), k = parseFloat(getComputedStyle(src).fontSize) / parseFloat(getComputedStyle(h).fontSize); h.style.transformOrigin = '0 0'; move($('#' + name), [{ transform: 'scale(.94)', opacity: .35 }, { transform: 'none', opacity: 1 }], 340, 'io'); $$('.top,.wire,.by,.facts', v).concat($('#sbar')).forEach((e) => move(e, [{ opacity: 1 }, { opacity: 0 }], 110, 'out')); move(h, [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: .8 }, { transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${k})`, opacity: 0 }], 340, 'io'); await move(v, [{ clipPath: 'inset(0px 0px 0px 0px round 0px)' }, { clipPath: `inset(${r.y - R.y - 4}px ${R.x + R.w - r.x - r.w - 6}px ${R.y + R.h - r.y - r.h - 4}px ${r.x - R.x - 6}px round 6px)` }], 340, 'io'); }
  show(name);
}
/* The paper under this one comes up from where it was showing */
async function under(day, from) {
  const old = snap('paper'), v = $('#paper'), R = rel(v.getBoundingClientRect()), y = from ? rel(from.getBoundingClientRect()).y - R.y : R.h;
  drawPaper(day); $('.scroll', v).scrollTop = 0; const d = draws.paper(); d(0); run(d, 420, 200);
  old.put(app); const at0 = $('.scroll', old).scrollTop; app.insertBefore(old, v); $('.scroll', old).scrollTop = at0;
  move(old, [{ transform: 'none' }, { transform: 'translateY(-26%) scale(.95)' }], 480, 'io');
  await move(v, [{ transform: `translateY(${y}px)`, clipPath: 'inset(0px 12px 0px 12px round 12px)' }, { transform: 'none', clipPath: 'inset(0px 0px 0px 0px round 0px)' }], 480, 'io'); old.remove();
}
/* A blank sheet comes up over whatever is there */
async function fresh() { const v = $('#write'); if (wide()) { $('#ta').focus(); return show(['paper', 'stand', 'back'].includes(cur) ? cur : 'paper'); } v.hidden = false; v.style.zIndex = 8; const old = $('#' + cur); $('#ta').focus({ preventScroll: true }); if (old !== v) move(old, [{ transform: 'none' }, { transform: 'scale(.95) translateY(-10px)' }], 380, 'io'); await move(v, [{ transform: 'translateY(102%)' }, { transform: 'none' }], 380, 'out'); v.style.zIndex = ''; show('write'); }

/* ---- ink ---- */
/* The page's own shape in blind type: pressed into the paper, with no ink on it */
function blind(v) {
  const sc = $('.scroll', v), b = $('.body', v), o = sc.getBoundingClientRect(), out = make('blind'), bars = []; out.style.height = b.offsetHeight + 'px';
  const bar = (r, thin) => { if (r.width < 3 || r.top - o.top > o.height + 40) return; const h = thin ? r.height * .56 : r.height; bars.push(`<i style="left:${(r.left - o.left).toFixed(1)}px;top:${(r.top - o.top + sc.scrollTop + (r.height - h) / 2).toFixed(1)}px;width:${r.width.toFixed(1)}px;height:${h.toFixed(1)}px"></i>`); };
  $$('canvas,.empty,.find,.tile', b).forEach((e) => bar(e.getBoundingClientRect()));
  const walk = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), g = document.createRange();
  while (walk.nextNode()) { const n = walk.currentNode; if (!n.data.trim() || n.parentElement.closest('.tile,.find,.sr,.boxes,.under')) continue; g.selectNodeContents(n); [...g.getClientRects()].forEach((r) => bar(r, 1)); }
  $$('.boxes i', b).forEach((e) => bar(e.getBoundingClientRect())); out.innerHTML = bars.join(''); return out;
}
/* While `ready` is awaited a dry roller goes up and down over the blind type. The moment it is there the
   roller goes back to the top, takes ink, and prints: a line can be read as soon as the roller has left it. */
async function press(name, ready) {
  const v = $('#' + name), sc = $('.scroll', v), b = $('.body', v), H = sc.clientHeight + 4, full = b.offsetHeight, bl = blind(v), d = draws[name]?.(), pic = $('.pic,#cw', v), ro = roller(!!ready), up = 'translateY(-34px)', dn = `translateY(${H}px)`;
  d?.(0); sc.append(bl); b.style.clipPath = `inset(0px 0px ${full + 40}px 0px)`; v.append(ro);
  if (ready) {
    const a = still.matches ? 0 : ro.animate([{ transform: up }, { transform: dn }], { duration: 850 * SP, iterations: Infinity, direction: 'alternate', easing: 'cubic-bezier(.45,0,.55,1)' });
    await ready; if (a) { const y = new DOMMatrix(getComputedStyle(ro).transform).f; a.cancel(); await move(ro, [{ transform: `translateY(${y}px)` }, { transform: up }], 90 + 80 * y / H, 'out'); } ro.classList.remove('dry');
  }
  const T = 480, py = pic ? Math.max(0, pic.getBoundingClientRect().top - sc.getBoundingClientRect().top) / H : 0; if (d) run(d, name === 'back' ? 560 : 300, T * py * .9);
  move(bl, [{ clipPath: 'inset(-18px 0px 0px 0px)' }, { clipPath: `inset(${H + 16}px 0px 0px 0px)` }], T, 'lin');
  move(b, [{ clipPath: `inset(0px 0px ${full + 18}px 0px)` }, { clipPath: `inset(0px 0px ${full - H - 16}px 0px)` }], T, 'lin').then(() => (b.style.clipPath = ''));
  await move(ro, [{ transform: up }, { transform: dn }], T, 'lin'); b.style.clipPath = ''; bl.remove(); ro.remove(); d?.(1);
}
/* Small type */
function typeset(e, text) { if (e.textContent === text) return; e.innerHTML = [...text].map((c) => `<span style="display:inline-block;white-space:pre">${esc(c)}</span>`).join(''); $$('span', e).forEach((s, i) => move(s, [{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], 90, 'out', i * 9)); }
function roll(e, to) { const was = e.textContent.trim(); if (was === String(to)) return; e.innerHTML = `<span>${to}</span><span>${was}</span>`; $$('span', e).forEach((s) => move(s, [{ transform: 'translateY(-1.4em)' }, { transform: 'none' }], 300, 'snap')); setTimeout(() => (e.innerHTML = `<span>${to}</span>`), 320 * SP); }
const meta = () => typeset($('#quiet'), S.online ? `${clock(23, S.min)}, at home, full moon` : `${clock(23, S.min)}, at home, full moon`);
const count = () => roll($('#cnt'), on(TODAY).length);
/* The double rule is the wire: a pulse of ink runs along it for each thought sent */
async function wire(n = 1) { const w = $(`#${cur} .wire`) || $('#write .wire'), i = $('i', w); for (let k = 0; k < n; k++) await move(i, [{ transform: 'translateX(-120px)' }, { transform: `translateX(${w.clientWidth + 10}px)` }], 460, 'io'); }
/* What the app says by itself: a box over the keys on a phone, in the middle of the paper on a computer. It is the same in all
   of the owner's apps (the shared screens, approved on 27 December 2026). `more` is a line under it, `dot` its colour, `x` a way to put it away. */
let slipT, metaT; function slip(text, act, fn, keep = 6000, { more, dot, x } = {}) {
  $('.slip')?.remove(); const s = make('slip' + (dot ? ' ' + dot : ''), `<span>${text}${more ? `<small>${more}</small>` : ''}</span>${act ? `<button>${act}</button>` : ''}${x ? '<button class="away"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' : ''}`), off = () => { clearTimeout(slipT); return move(s, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(20px)', opacity: 0 }], 180, 'fall').then(() => s.remove()); };
  s.setAttribute('role', 'status'); app.append(s); move(s, [{ transform: 'translateY(36px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 380, 'rise'); if (act) $('button', s).onclick = () => { off(); fn?.(); }; clearTimeout(slipT); slipT = setTimeout(off, keep * SP); return s;
}
/* While there is no signal, the box folds up into a small sign. */
function noSignal(n) { $('.nosignal')?.remove(); const p = make('nosignal', `No signal${n ? `, ${n} waiting` : ''}`); app.append(p); $('#quiet').style.opacity = innerWidth < 900 ? 0 : ''; return p; }

/* ---- the moments ---- */
const ta = $('#ta');
function fit(jump) { const was = parseFloat(ta.style.fontSize) || 42, n = ta.value.length, f = n ? size(n) : 42; if (f === was) return; ta.style.fontSize = f + 'px'; if (!jump) move(ta, [{ transform: `scale(${was / f})` }, { transform: 'none' }], 200, 'out'); }
async function print() {
  const text = ta.value.trim(); if (!text) { ta.focus(); return void move($('.sheet'), [0, -7, 6, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })), 260, 'lin'); }
  const V = $('#write'), R = rel(V.getBoundingClientRect()), q = rel(ta.getBoundingClientRect()), side = wide() && cur === 'paper' && S.day === TODAY && $('#paper .lead'), icon = rel((side || $('#toPaper svg')).getBoundingClientRect()), f = make('fly d3'), fs = ta.style.fontSize || '42px', ro = roller(), H = q.h + 40, y0 = q.y - R.y - 24;
  /* The new blank sheet is already there, with the keyboard still up: the next thought never waits for this one. */
  const t = { id: 'n' + performance.now(), day: TODAY, h: 23, m: S.min++, place: 'Home', wx: 'clear', text, unsent: !S.online }; ALL.push(t); ta.value = ''; fit(true); ta.focus({ preventScroll: true });
  const p = (c) => `<p class="H" style="position:absolute;left:${q.x - R.x}px;top:24px;width:${q.w}px;margin:0;text-wrap:wrap;white-space:pre-wrap;overflow-wrap:break-word;font-size:${fs};line-height:1.14;color:${c}">${esc(text)}</p>`;
  f.innerHTML = p('color-mix(in srgb,var(--ink) 42%,var(--paper))') + `<div class="wet" style="position:absolute;inset:0">${p('var(--ink)')}</div>`; place(f, { x: R.x, y: R.y + y0, w: R.w, h: H }); fx.append(f); f.append(ro); f.style.boxShadow = 'none';
  move($('#print'), [{ transform: 'none' }, { transform: 'scale(.96)' }, { transform: 'none' }], 200); typeset($('#quiet'), S.online ? 'Printed. Page one.' : 'Printed, and kept here.');
  move($('.wet', f), [{ clipPath: `inset(0px 0px ${H + 16}px 0px)` }, { clipPath: 'inset(0px 0px 0px 0px)' }], 250, 'lin'); await move(ro, [{ transform: 'translateY(-34px)' }, { transform: `translateY(${H}px)` }], 250, 'lin'); ro.remove(); f.style.boxShadow = '';
  f.style.transformOrigin = '0 0'; const to = `translate(${icon.x - R.x}px,${icon.y - R.y - y0}px) scale(${(side ? icon.w : 22) / R.w},${(side ? icon.h : 22) / H})`;
  await move(f, [{ transform: 'none', borderRadius: '0px' }, { transform: `translate(${R.w * .06}px,${-H * .02}px) scale(.88) rotate(-1.5deg)`, borderRadius: '8px', offset: .32 }, { transform: to, borderRadius: '40px', opacity: 1, offset: .97 }, { transform: to, opacity: 0 }], 430, 'io'); f.remove();
  move($('#toPaper svg'), [{ transform: 'none' }, { transform: 'scale(1.35) rotate(-6deg)' }, { transform: 'none' }], 320, 'snap'); count(); if (S.online) wire(); else S.unsent++;
  if (wide() && cur !== 'write' && S.day === TODAY && cur === 'paper') { shuffle(() => drawPaper()); } clearTimeout(metaT); metaT = setTimeout(meta, 1500 * SP); return t;
}
/* Stories make room: each goes from where it was to where it is now, and what is new is printed */
async function shuffle(change) {
  const was = {}, led = $('#paper .lead')?.dataset.story; $$('#paper [data-story]').forEach((e) => (was[e.dataset.story] = rel(e.getBoundingClientRect()))); const parts = ['.name', '.dateline', '.pic', '.under'], stood = parts.map((q) => { const e = $('#paper ' + q); return e && rel(e.getBoundingClientRect()); }); change();
  parts.forEach((q, i) => { const e = $('#paper ' + q), a = stood[i], b = e && rel(e.getBoundingClientRect()); if (!a || !b || Math.abs(a.y - b.y) + Math.abs(a.h - b.h) < 1) return; if (q === '.name') { e.style.transformOrigin = '0 0'; move(e, [{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${a.h / b.h})` }, { transform: 'none' }], 460, 'io'); } else move(e, [{ transform: `translateY(${a.y - b.y}px)` }, { transform: 'none' }], 460, 'io'); }); const d = draws.paper?.(); if (d) $('#paper .lead')?.dataset.story === led ? d(1) : run(d, 420, 120);
  await Promise.all($$('#paper [data-story]').map((e, i) => { const a = was[e.dataset.story], b = rel(e.getBoundingClientRect()); if (!a) return move(e, [{ clipPath: 'inset(0px 0px 100% 0px)' }, { clipPath: 'inset(0px 0px 0px 0px)' }], 360, 'io', 260); if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 1) return; e.style.transformOrigin = '0 0'; return move(e, [{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${Math.min(1.6, a.w / b.w)})`, opacity: .9 }, { transform: 'none', opacity: 1 }], 460, 'io', i * 12); }));
}
/* Thrown away: the sheet tears down the middle and the page closes over the gap */
const EDGE = Array.from({ length: 15 }, (_, i) => [50 + (i % 2 ? 1 : -1) * (1.5 + (i * 7 % 5)), i / 14 * 100]);
const L = `polygon(0% 0%,${EDGE.map(([x, y]) => `${x}% ${y}%`).join(',')},0% 100%)`, Rr = `polygon(100% 0%,${EDGE.map(([x, y]) => `${x}% ${y}%`).join(',')},100% 100%)`;
async function tear(id = S.story) {
  const gone = ALL.find((t) => t.id === id), half = (path) => { const w = make('d3'), c = snap('story').put(fx); w.style.inset = 0; w.style.filter = 'drop-shadow(0 0 .8px #fff) drop-shadow(0 0 1px #fff) drop-shadow(0 5px 9px #2A1A2455)'; fx.append(w); w.append(c); c.style.clipPath = path; return w; }, a = half(L), b = half(Rr); a.style.transformOrigin = '0 100%'; b.style.transformOrigin = '100% 100%';
  drawPaper(gone.day); show('paper'); ink('paper'); const away = shuffle(() => { ALL = ALL.filter((t) => t !== gone); drawPaper(gone.day); });
  await Promise.all([move(a, [{ transform: 'none' }, { transform: 'translate(-9px,3px) rotate(-1.5deg)', offset: .3 }, { transform: 'translate(-70%,34%) rotate(-24deg)' }], 560, 'fall'), move(b, [{ transform: 'none' }, { transform: 'translate(9px,5px) rotate(1.5deg)', offset: .3 }, { transform: 'translate(70%,40%) rotate(26deg)' }], 560, 'fall')]); a.remove(); b.remove(); await away; count();
  slip('Thrown away.', 'Undo', () => shuffle(() => { ALL.push(gone); ALL.sort((x, y) => (x.day + String(x.h * 60 + x.m).padStart(4, '0') < y.day + String(y.h * 60 + y.m).padStart(4, '0') ? -1 : 1)); drawPaper(gone.day); count(); }));
}
/* Night spreads out from the moon */
async function night(to = !app.classList.contains('night')) {
  const v = cur, p = $('.pic', $('#' + v)), r = p && rel(p.getBoundingClientRect()), R = base(), x = r ? r.x + r.w * .73 : R.width * .8, y = r ? r.y + r.h * .39 : 60, far = Math.hypot(Math.max(x, R.width - x), Math.max(y, R.height - y));
  fx.classList.toggle('night', to); const w = make('d3'); Object.assign(w.style, { inset: 0, background: 'var(--desk)' }); fx.append(w);
  for (const n of wide() ? ['write', v] : [v]) { const c = snap(n).put(w); $$('canvas', c).forEach((e) => (e.id === 'cw' ? cross(e)(1) : picture(e, on(S.day).find((t) => t.lead) || on(S.day)[0])(1))); }
  await move(w, [{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${far}px at ${x}px ${y}px)` }], 620, 'io'); app.classList.toggle('night', to); $$('.ears p:last-child', $('#paper')).forEach((e) => { if (S.day === TODAY) e.innerHTML = (to ? 'Night' : 'Late') + '<br>edition'; }); ink(v); w.remove();
}
/* The first time on a device: the back issues come off a rotary press. Writing is open all the while. */
function drawFirst() {
  $('#first').innerHTML = `<div class="top"><p>Bringing your papers in</p></div><div class="wire" style="margin-top:6px"><i></i></div><div class="room"><div class="floor"></div></div><p class="num"><span id="got" style="display:inline-block"><span style="display:block">0</span></span> of ${ALL.length}</p><div class="meter"><i></i></div><p id="fsay" style="color:var(--soft);min-height:22px">Printing December</p><p class="say" style="margin-top:auto">You can write already. The rest comes in behind you.</p><button class="btn" data-go="write">${PEN}</button>`;
  const room = $('.room'), W = room.clientWidth || 390, k = Math.max(1, Math.min(1.5, W / 390)), ox = (W - 390 * k) / 2, el = (cls, css, html = '') => { const e = make(cls, html); Object.assign(e.style, css); room.append(e); return e; }, px = (n) => n * k + 'px', X = (n) => ox + n * k + 'px';
  const wheel = (x, y, r, c, spokes, sp = c) => el('cyl', { left: X(x - r), top: px(y - r), width: px(r * 2), height: px(r * 2) }, `<svg viewBox="-50 -50 100 100" style="display:block;overflow:visible"><circle r="50" style="fill:${c}"/>${spokes}</svg>`);
  const line = (x1, y1, x2, y2, printed) => { const d = Math.hypot(x2 - x1, y2 - y1), e = el('web', { left: X(x1), top: px(y1 - 4.5), width: px(d), transform: `rotate(${Math.atan2(y2 - y1, x2 - x1)}rad)` }); e.style.setProperty('--c', printed ? 'var(--ink)' : 'transparent'); return e; };
  room.style.setProperty('--sheet', app.classList.contains('night') ? 'var(--tint)' : 'var(--sq)');
  const post = (x, y, h, w = 10) => el('', { left: X(x - w / 2), top: px(y), width: px(w), height: px(h), background: 'var(--ink)' });
  post(62, 150, 110, 12); post(190, 62, 198, 16); post(268, 130, 130, 12); el('', { left: X(40), top: px(250), width: px(250), height: px(12), background: 'var(--ink)' });
  const webs = [line(62, 103, 124, 58), line(124, 58, 190, 128), line(190, 128, 268, 118, 1), line(268, 118, 288, 178, 1)];
  const spool = wheel(62, 150, 47, 'var(--sheet)', '<g style="fill:none;stroke:var(--ink);opacity:.35;stroke-width:1.500"><circle r="40"/><circle r="31"/><circle r="22"/></g><circle r="11" style="fill:var(--ink)"/><path d="M0-50V-14" style="stroke:var(--ink);stroke-width:2;opacity:.5"/>');
  const guide = wheel(124, 66, 11, 'var(--ink)', '<path d="M-34 0H34M0-34V34" style="stroke:var(--paper);stroke-width:7"/>');
  const cyl = (y, c) => wheel(190, y, 37, c, '<g style="stroke:var(--on);stroke-width:4;opacity:.55"><path d="M-40 0H40M0-40V40M-28-28L28 28M-28 28L28-28"/></g><circle r="13" style="fill:var(--ink)"/>');
  const c1 = cyl(90, 'var(--spot)'), c2 = cyl(166, 'color-mix(in srgb,var(--spot) 55%,var(--paper))'), g2 = wheel(268, 126, 12, 'var(--ink)', '<path d="M-34 0H34M0-34V34" style="stroke:var(--paper);stroke-width:7"/>');
  el('', { left: X(276), top: px(172), width: px(30), height: px(30), background: 'var(--ink)', clipPath: 'polygon(0 0,100% 0,72% 100%,28% 100%)' });
  return { room, k, X, px, el, turn: [[spool, 2600, 1], [guide, 500, 1], [c1, 1250, 1], [c2, 1250, -1], [g2, 540, 1]], webs, spool };
}
async function firstSync(total = 6200) {
  const m = drawFirst(), n = ALL.length, spins = still.matches ? [] : m.turn.map(([e, t, s]) => $('svg', e).animate([{ transform: 'none' }, { transform: `rotate(${360 * s}deg)` }], { duration: t * SP, iterations: Infinity }));
  if (!still.matches) spins.push(...m.webs.map((w) => w.animate([{ transform: 'translateX(-60px)' }, { transform: 'none' }], { duration: 260 * SP, iterations: Infinity, pseudoElement: '::before' })));
  move(m.spool, [{ transform: 'none' }, { transform: 'scale(.55)' }], total, 'lin'); move($('#first .meter i'), [{ transform: 'scaleX(0)' }, { transform: 'none' }], total, 'lin');
  const beats = 24, pile = []; for (let i = 1; i <= beats; i++) {
    const mo = 11 - Math.floor((i - 1) / beats * 12), got = Math.round(n * i / beats), y = 250 - pile.length * 8, p = m.el('fold d' + (i % 7), { left: m.X(316), top: m.px(y), width: m.px(58), height: m.px(9), background: 'var(--paper)', boxShadow: 'inset 0 -2px 0 color-mix(in srgb,#2A1A24 30%,transparent)' });
    pile.push(p); move(p, [{ transform: `translate(${-54 * m.k}px,${(196 - y) * m.k}px) scaleX(.5) rotate(8deg)` }, { transform: `translate(${-30 * m.k}px,${(204 - y) * m.k}px) scaleX(.8) rotate(-14deg)`, offset: .4 }, { transform: 'none' }], 300, 'io');
    if (pile.length > 11) { pile.shift().remove(); pile.forEach((q, j) => { q.style.top = m.px(250 - j * 8); if (j < pile.length - 1) move(q, [{ transform: `translateY(${-8 * m.k}px)` }, { transform: 'none' }], 180, 'out'); }); }
    if (!$('#got')) break; const g = $('#got'); g.innerHTML = `<span style="display:block">${got}</span>`; move(g.firstChild, [{ transform: 'translateY(-12px)' }, { transform: 'none' }], 120); if (i % 2) $('#fsay').textContent = 'Printing ' + MONTHS[mo]; await wait(total / beats);
  }
  spins.forEach((a) => a.cancel());
}

/* ---- getting about ---- */
async function go(name, how) {
  await settle(); if (busy > 1) return; busy++; try {
    if (name === cur && !(name === 'paper' && S.day !== TODAY)) { if (name === 'write') ta.focus(); return; }
    if (name === 'paper') { const same = cur === 'back' && S.day === TODAY; drawPaper(TODAY); $('#paper .scroll').scrollTop = 0; if (same || cur === 'back') await flip('paper', -1); else if (cur === 'stand') { if (on(TODAY).length) await unfold('paper', tileRect(TODAY)); else await cover('paper'); } else if (cur === 'paper') { show('paper'); await press('paper'); } else await unfold('paper', rel($('#toPaper svg').getBoundingClientRect())); }
    else if (name === 'write') { await fresh(); meta(); }
    else if (name === 'back') { drawBack(); unsolved(); await flip('back', 1); }
    else if (name === 'stand') { if (!$('#stand .tile')) drawStand(); else { const y = $('#stand .scroll').scrollTop; drawStand(); $('#stand .scroll').scrollTop = y; } if (cur === 'paper' && on(S.day).length) await foldTo('stand', () => tileRect(S.day)); else await cover('stand'); }
    else if (name === 'settings') { drawSettings(); await cover('settings'); }
  } finally { busy--; }
}
function tileRect(day) { const v = $('#stand'), hid = v.hidden; v.hidden = false; let t = $(`#stand [data-day="${day}"]`); if (!t) { drawStand(); t = $(`#stand [data-day="${day}"]`); } const sc = $('#stand .scroll'), a = t.getBoundingClientRect(), b = sc.getBoundingClientRect(); if (a.top < b.top + 60 || a.bottom > b.bottom - 120) sc.scrollTop += a.top - b.top - 220; const r = rel(t.getBoundingClientRect()); v.hidden = hid; return r; }
/* The next page comes from the left and covers the one that is there, which stays where it is and only draws back a
   little. On a computer it comes out from under the blank page. A finger brings a day from its own side. */
async function cover(name, change, side = -1, from = 0) {
  const same = name === cur, o = same ? snap(name) : $('#' + cur), v = $('#' + name); if (same) { o.put(app); app.insertBefore(o, v); }
  change?.(); v.hidden = false; ink(name); const R = rel(v.getBoundingClientRect()), far = side * (R.w + (wide() ? 22 : 30)), out = [];
  /* Its shadow is a thing of its own, so that it can fade as the page settles. */
  const shade = make('shade', '<i></i>'), way = [{ transform: `translateX(${from || far}px)` }, { transform: 'none' }]; place(shade, R); app.append(shade); out.push(shade);
  v.style.zIndex = 7; if (wide() && side < 0) { const s = make('margin'); app.append(s); out.push(s); $('#write').style.zIndex = 9; }
  await Promise.all([move(v, way, 520, 'cover'), move(shade, way, 520, 'cover'), move(shade.firstChild, [{ opacity: 1, offset: 0 }, { opacity: 1, offset: .55 }, { opacity: 0, offset: 1 }], 520, 'lin'), move(o, [{ transform: 'none', opacity: 1 }, { transform: 'scale(.965)', opacity: .45 }], 520, 'cover')]);
  out.forEach((e) => e.remove()); $('#write').style.zIndex = ''; v.style.zIndex = ''; if (same) o.remove(); show(name);
}
async function page(which) { drawPage(which); await cover('page'); }
async function openDay(day, from) { await settle(); busy++; try { drawPaper(day); $('#paper .scroll').scrollTop = 0; await unfold('paper', from); } finally { busy--; } }
async function correct() { const t = ALL.find((x) => x.id === S.story), e = $('#ed'), text = e.value.trim(); if (text && text !== t.text) { t.text = text; t.fixed = clock(23, S.min); } const k = e.getBoundingClientRect(); drawStory(); if (t.fixed) { const h = $('#story .H'), n = $('#story .fixed'); move(h, [{ clipPath: 'inset(0px 0px 100% 0px)' }, { clipPath: 'inset(0px 0px 0px 0px)' }], 260, 'lin'); move(n, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 240, 'out', 240); wire(); } }

document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-go],[data-story],[data-day],[data-close],[data-key],[data-next],[data-edit],[data-save],[data-lead],[data-del],[data-page],[data-pk],[data-mint],[data-copy],#print,#toPaper,#cw,.sw'); if (!b || b.closest('#fx')) return; const d = b.dataset;
  if (d.go) return go(d.go); if (b.id === 'print') return print(); if (b.id === 'toPaper') return go('paper'); if (d.key) return key(d.key); if (d.pk) return pad(d.pk); if ('mint' in d) return minted($('#tn').value.trim() || undefined); if ('copy' in d) return typeset(b, 'Copied');
  if (d.page) { await settle(); return void page(d.page); } if ('next' in d) return next();
  if (d.story) { await settle(); busy++; await openStory(d.story, b); return void busy--; } if ('close' in d) { await settle(); busy++; await closeStory(); return void busy--; }
  if (d.day) { if (b.classList.contains('under')) { await settle(); return under(d.day, b); } return openDay(d.day, rel(b.getBoundingClientRect())); }
  if ('edit' in d) { const t = ALL.find((x) => x.id === S.story), h = $('#story .H,#story .long'), e = document.createElement('textarea'); e.id = 'ed'; e.value = t.text; e.style.fontSize = getComputedStyle(h).fontSize; e.style.height = Math.max(h.offsetHeight + 60, 160) + 'px'; $('#story .long')?.remove(); ($('#story .H') || h).replaceWith(e); e.focus(); $('#sbar').innerHTML = '<button class="btn" data-save style="display:flex">Print the correction</button>'; return; }
  if ('save' in d) return correct(); if ('lead' in d) { const t = ALL.find((x) => x.id === S.story); on(t.day).forEach((x) => (x.lead = false)); t.lead = true; return closeStory(); } if ('del' in d) return tear();
  if (b.id === 'cw') { const r = b.getBoundingClientRect(), c = r.width / 21, x = Math.floor((ev.clientX - r.left) / c), y = Math.floor((ev.clientY - r.top) / c), day = YEAR[y * 21 + x]; if (!day) return; if (on(day).length) { const a = rel(r); return openDay(day, { x: a.x + x * c, y: a.y + y * c, w: c, h: c }); } return typeset($('#where'), `${long(day)}. Nothing printed.`); }
  if (b.id === 'sNight') night(b.checked); if (b.id === 'sSig') signal(b.checked);
});
ta.addEventListener('input', () => fit()); ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) print(); });
document.addEventListener('keydown', (e) => { if (cur !== 'page' || !$('#pslots')) return; if (/^\d$/.test(e.key)) pad(e.key); else if (e.key === 'Backspace') pad('del'); });
document.addEventListener('input', (e) => { if (e.target.id === 'q') find(e.target.value); });
$('#write .sheet').addEventListener('click', () => ta.focus());
async function signal(to) { S.online = to; app.classList.toggle('off', !to); $('.nosignal')?.remove(); if (!to) return void slip('No signal.', '', null, 4000, { more: 'Your thoughts are kept here.', dot: 'lost' }); const n = S.unsent; S.unsent = 0; ALL.forEach((t) => (t.unsent = false)); $$('.dot').forEach((e, i) => move(e, [{ transform: 'none' }, { transform: 'scale(2)', opacity: 0 }], 260, 'out', i * 200).then(() => e.remove())); if (n) await wire(n); slip('Back online.', '', null, 4000, { more: n ? `${n} sent.` : '', dot: 'good' }); }
/* Something has changed in its place: a line of light around it, for a moment. */
async function glow(e) { const g = document.createElement('i'); g.className = 'glow'; e.append(g); await move(g, [{ opacity: 0, transform: 'scale(1.05)' }, { opacity: 1, transform: 'none', offset: .18 }, { opacity: 1, transform: 'none', offset: .6 }, { opacity: 0, transform: 'none' }], 1900, 'out'); g.remove(); }
function reset() { document.getAnimations().forEach((a) => a.cancel()); busy = 0; fx.innerHTML = ''; $('.slip')?.remove(); $$('.roller,.blind').forEach((e) => e.remove()); $$('#app > .view').forEach((v) => { if (v !== $('#' + v.id)) v.remove(); v.style.zIndex = ''; }); $$('.body').forEach((b) => (b.style.clipPath = '')); ALL = RAW.map(([day, h, m, place, wx, text], i) => ({ id: 't' + i, day, h, m, place, wx, text })); Object.assign(S, { day: TODAY, min: 2, online: true, unsent: 0, open: [true, true, false] }); app.classList.remove('off', 'night'); fx.classList.remove('night'); ta.value = ''; ta.style.fontSize = ''; step = 0; $('#cnt').innerHTML = '<span>5</span>'; $('#quiet').textContent = '11:02 pm, at home, full moon'; show('write'); }

/* ---- one motion at a time: #m-print and so on, played in the real app ---- */
const type = async (text) => { clearTimeout(metaT); meta(); for (let i = 0; i < text.length; i += 2) { ta.value = text.slice(0, i + 2); fit(); await wait(26); } };
const start = { paper() { drawPaper(TODAY); show('paper'); ink('paper'); }, stand() { drawStand(); show('stand'); }, back() { drawBack(); show('back'); ink('back'); }, story() { start.paper(); S.from = 'paper'; drawStory(on(TODAY)[1].id); show('story'); } };
const PLAY = {
  print: ['Print it', async () => { await type('Every song sounds better when you’re the one who found it.'); await wait(500); await print(); await wait(1500); }],
  grow: ['The headline fits itself', async () => { await type('Snow.'); await wait(500); await type('Snow. It makes the whole street hold its breath.'); await wait(500); await type('Snow. It makes the whole street hold its breath, and then somebody’s dog comes out and has the best four minutes of the year.'); await wait(1200); }],
  unfold: ['Write to today’s paper', async () => { await wait(600); await go('paper'); await wait(1300); await go('write'); await wait(700); }],
  story: ['A story opens and closes', async () => { start.paper(); await wait(700); await openStory(on(TODAY)[1].id, $('#paper .item')); await wait(1200); await closeStory(); await wait(700); }],
  turn: ['Front page to back page', async () => { start.paper(); await wait(700); await go('back'); await wait(1500); await go('paper'); await wait(700); }],
  fold: ['The paper goes on the pile', async () => { start.stand(); start.paper(); await wait(700); await go('stand'); await wait(1000); await openDay('2026-12-21', tileRect('2026-12-21')); await wait(1100); }],
  under: ['Yesterday’s paper', async () => { start.paper(); const s = $('#paper .scroll'); await wait(500); s.scrollTo({ top: 9999, behavior: 'smooth' }); await wait(800); await under('2026-12-22', $('#paper .under')); await wait(1300); }],
  clue: ['The clues are solved', async () => { start.back(); unsolved(); await wait(600); await solve(); await wait(1400); }],
  tear: ['Thrown away, and back', async () => { start.story(); await wait(800); await tear(); await wait(1000); $('.slip button').click(); await wait(1500); }],
  edit: ['A correction', async () => { start.story(); await wait(600); $('[data-edit]').click(); await wait(400); $('#ed').value = 'Overheard on the platform: “I’m not late, I’m very early for the next one.”'; await wait(700); await correct(); await wait(1600); }],
  night: ['Night spreads from the moon', async () => { start.paper(); await wait(800); await night(true); await wait(1300); await night(false); await wait(700); }],
  load: ['While a paper is read', async () => { drawPaper(TODAY); show('paper'); await press('paper', wait(3300)); await wait(1500); }],
  loadstand: ['While the papers are read', async () => { drawStand(); show('stand'); await press('stand', wait(2500)); await wait(1300); }],
  loadback: ['While the back page is worked out', async () => { drawBack(); unsolved(); show('back'); await press('back', wait(2500)); await solve(); await wait(1500); }],
  first: ['The first time on a device', async () => { show('first'); await firstSync(); await wait(250); drawPaper(TODAY); await unfold('paper', rel($('.room').lastElementChild.getBoundingClientRect())); await wait(1400); }],
  empty: ['An empty page, then the first thought', async () => { STILL.none(); $('#cnt').innerHTML = '<span>0</span>'; await wait(3600); await go('write'); await type('Somebody’s cat has a job at the newsstand.'); await wait(350); await print(); await wait(500); await go('paper'); await wait(1800); }],
  offline: ['No signal, then signal', async () => { await signal(false); await wait(900); await type('Somebody taped a mitten to a lamp post.'); await wait(300); await print(); await wait(900); await type('It is still there.'); await wait(200); await print(); await wait(900); await signal(true); await wait(1800); }],
  arrive: ['More arrives while you read', async () => { start.paper(); await wait(800); slip('Two more from your computer', 'Show', () => shuffle(() => { ALL.push({ id: 'a1', day: TODAY, h: 22, m: 58, place: 'Home', wx: 'clear', text: 'The tea went cold while I looked for the mug.' }, { id: 'a2', day: TODAY, h: 23, m: 1, place: 'Home', wx: 'clear', text: 'A good chair is mostly about the lamp next to it.' }); drawPaper(); })); await wait(1300); $('.slip button').click(); await wait(2100); }],
  search: ['Finding a story', async () => { drawStand(); show('stand'); await wait(500); for (const q of ['m', 'mo', 'moo', 'moon']) { $('#q').value = q; find(q); await wait(300); } await wait(1700); }],
  unlock: ['The passcode', async () => { drawLock(); show('lock'); await wait(500); for (let i = 0; i < 6; i++) { key('0'); await wait(110); } await wait(1100); for (const k of '290143') { key(k); await wait(110); } await wait(1900); }],
  cover: ['A page covers another', async () => { start.back(); await wait(800); await go('stand'); await wait(800); await go('settings'); await wait(800); await page('devices'); await wait(900); await go('settings'); await wait(700); await go('stand'); await wait(700); await go('back'); await wait(900); }],
  fills: ['The paper fills up', async () => { ALL = ALL.filter((t) => t.day !== TODAY); start.paper(); await wait(900); for (const [i, text] of FILL.entries()) { await shuffle(() => { ALL.push({ id: 'f' + i, day: TODAY, h: 9 + Math.floor(i * .6), m: (i * 17) % 60, place: ['Home', 'Out', 'Train', 'Work'][i % 4], wx: 'clear', text }); drawPaper(); }); await wait(i < 6 ? 420 : 220); } await wait(2400); }],
  slip: ['A slip beside the keys', async () => { start.story(); await wait(900); await tear(); await wait(2600); $('.slip button')?.click(); await wait(1600); }],
  devices: ['The devices arrive', async () => { drawSettings(); show('settings'); await wait(700); drawPage('devices'); const p = cover('page'); await Promise.all([p, comes('devices', wait(1500))]); await wait(1600); }],
  tokens: ['A token is made', async () => { drawPage('tokens'); show('page'); await wait(700); minted(); await wait(2600); }],
  pad: ['The passcode is changed', async () => { drawPage('passcode'); show('page'); await wait(700); await page('pad'); await wait(500); for (const code of ['290143', '557210', '557210']) { for (const k of code) { pad(k); await wait(130); } await wait(1100); } await wait(2200); }],
  setup: ['Setting up', async () => { step = 0; drawSetup(); show('setup'); await wait(800); await next(); await wait(500); await next(); await wait(1100); }]
};
const FILL = ['The kettle and the radiator are having a conversation.', 'Overheard: “I’m not lost, I’m early for somewhere else.”', 'Somebody has put a scarf on the lion outside the library.', 'A good chair is mostly about the lamp next to it.', 'The bus driver waved at the other bus driver. They always do. I think it is the best part of the route.', 'Salt is just very small ice that never melts.', 'Every kitchen has one drawer that gave up.', 'Idea: a museum of things people meant to post.', 'Someone is practising the trumpet and getting better.', 'Snow makes the whole street hold its breath.', 'Three people laughed at the same time in three different windows.', 'The word “plinth” is doing all the work it can.', 'Bought stamps. Felt like a person in a book.', 'The moon was there at lunch and nobody said anything.'];
/* Stills for the board: #s-paper and so on */
const STILL = {
  fill(n) { ALL = ALL.filter((t) => t.day !== TODAY); for (let i = 0; i < n; i++) ALL.push({ id: 'f' + i, day: TODAY, h: 9 + Math.floor(i * .45), m: (i * 17) % 60, place: ['Home', 'Out', 'Train', 'Work'][i % 4], wx: 'clear', text: FILL[i % FILL.length] }); start.paper(); $('#cnt').innerHTML = `<span>${n}</span>`; }, p3() { STILL.fill(3); }, p7() { STILL.fill(7); }, p14() { STILL.fill(14); }, p30() { STILL.fill(30); }, devices() { drawPage('devices'); show('page'); }, tokens() { drawPage('tokens'); show('page'); }, minted() { drawPage('tokens'); show('page'); minted(); }, wrong() { trouble('lost'); show('page'); }, broke() { trouble('broke'); show('page'); }, ask() { drawPage('devices'); show('page'); asks('Sign out Chrome on MacBook?', 'It has to sign in again to come back.', 'Sign out'); }, passcode() { drawPage('passcode'); show('page'); }, pad() { drawPage('pad'); show('page'); },
  write() {}, typed() { ta.value = 'Every song sounds better when you’re the one who found it.'; fit(true); }, paper: start.paper, stand: start.stand, back: start.back, story: start.story,
  one() { ALL = ALL.filter((t) => t.day !== TODAY || t.h === 22); start.paper(); }, none() { ALL = ALL.filter((t) => t.day !== TODAY); start.paper(); }, nopapers() { ALL = []; start.stand(); }, nomatch() { start.stand(); $('#q').value = 'giraffe'; find('giraffe'); }, noclues() { ALL = ALL.slice(-4); start.back(); },
  many() { ['Someone is practising the trumpet and getting better.', 'Every kitchen has one drawer that gave up.', 'The bus driver waved at the other bus driver.', 'Salt is just very small ice that never melts.'].forEach((text, i) => ALL.push({ id: 'x' + i, day: TODAY, h: 9 + i, m: 14, place: 'Out', wx: 'clear', text })); start.paper(); },
  search() { start.stand(); $('#q').value = 'moon'; find('moon'); }, settings() { drawSettings(); show('settings'); }, lock() { drawLock(); show('lock'); }, setup() { drawSetup(); show('setup'); },
  offline() { S.online = false; app.classList.add('off'); noSignal(2); }, lost() { S.online = false; app.classList.add('off'); slip('No signal.', '', null, 1e6, { more: 'Your thoughts are kept here.', dot: 'lost' }); }, slip() { start.paper(); slip('Two more from another device.', 'Show', null, 1e6, { x: 1 }); }
};
let runN = 0;
async function route() {
  let h = location.hash.slice(1); const me = ++runN; reset(); $('#ctl').hidden = true; const all = h === 'm-all'; $('#pick').hidden = !all; document.body.classList.toggle('all', all); if (all) { h = 'm-' + chosen; $$('#pick button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.play === chosen)); }
  if (h.startsWith('m-') && PLAY[h.slice(2)]) {
    const [cap, f] = PLAY[h.slice(2)]; $('#ctl').hidden = false; $('#cap').textContent = cap; document.body.dataset.part = '1'; await document.fonts.ready;
    do { while (document.hidden || !seen) { await new Promise((r) => setTimeout(r, 300)); if (me !== runN) return; } reset(); try { await f(); } catch (e) { if (me === runN) console.error(e); } await wait(500); } while (me === runN && !still.matches);
  } else { const s = h.startsWith('s-') && h.slice(2).replace(/-night$/, ''); await document.fonts.ready; if (h.endsWith('-night')) { app.classList.add('night'); fx.classList.add('night'); } if (STILL[s]) { STILL[s](); $('#cnt').innerHTML = `<span>${on(TODAY).length}</span>`; } else if (wide()) start.paper(); else if (matchMedia('(prefers-color-scheme: dark)').matches && !h) { app.classList.add('night'); fx.classList.add('night'); } if (wide()) { $('#write').hidden = ['lock', 'setup', 'first'].includes(cur); if (cur === 'write') start.paper(); } }
}
let chosen = 'print'; { const G = [['Writing', ['print', 'grow', 'edit', 'tear']], ['Getting about', ['unfold', 'story', 'turn', 'fold', 'under', 'night']], ['While something is read', ['load', 'loadstand', 'loadback', 'first', 'search']], ['New here', ['cover', 'fills', 'slip', 'devices', 'tokens', 'pad']], ['Things that happen', ['empty', 'offline', 'arrive', 'clue', 'unlock', 'setup']]]; $('#pick').innerHTML = G.map(([t, l]) => `<h2>${t}</h2>` + l.map((k) => `<button data-play="${k}">${PLAY[k][0]}</button>`).join('')).join(''); $('#pick').onclick = (e) => { const b = e.target.closest('button'); if (b) { chosen = b.dataset.play; route(); } }; }
let slowly = false; let seen = true; new IntersectionObserver((e) => (seen = e[0].isIntersecting)).observe(app);
$('#again').onclick = () => route(); $('#slow').onclick = (e) => { const on = SP === 1; speed(on ? 5 : 1); e.currentTarget.setAttribute('aria-pressed', on); route(); };
addEventListener('hashchange', route); route();
