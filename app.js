(() => {
'use strict';

/* ---------- dados ---------- */
const DB = {}, BYKEY = {};
for (const [c, s] of Object.entries(WORDS)) {
  DB[c] = s.split(';').map(p => {
    const [pt, en] = p.split('=');
    const w = { pt, en: en.split('|'), c, k: c + '|' + pt };
    BYKEY[w.k] = w;
    return w;
  });
}
const COLORS = ['#e8352c', '#2b6cff', '#0c9a5b', '#ff8a00'];
const SPEEDS = [['Tranquilo', 12], ['Normal', 8], ['Rápido', 5]];
const PREFIX = 'speedenglish-v1-';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const col = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#888888';
const fold = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};

let cfg = { name: '', names: ['Jogador 1', 'Jogador 2'], cats: ['Adjetivos', 'Verbos', 'Objetos'], speed: 8, lives: 3, sound: true };
const saved = store.get('speedenglish', null);
if (saved && typeof saved === 'object') cfg = { ...cfg, ...saved };
cfg.cats = cfg.cats.filter(c => DB[c]);
const save = () => store.set('speedenglish', cfg);
let gloss = store.get('speedenglish-gloss', {});
if (!gloss || typeof gloss !== 'object') gloss = {};

/* ---------- telas ---------- */
const SCREENS = ['home', 'setup', 'lobby', 'game', 'end', 'gloss'];
function show(id) {
  for (const s of SCREENS) $(s).hidden = s !== id;
  if (id !== 'game') $('rnd').hidden = true;
  window.scrollTo(0, 0);
}
let toastT;
function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => el.hidden = true, 3200); }

/* ---------- som ---------- */
let ac, noiseBuf;
function actx() {
  if (!cfg.sound) return null;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    return ac;
  } catch (e) { return null; }
}
function tone(f, d, type = 'sine', v = .15, when = 0) {
  const a = actx(); if (!a) return;
  const t = a.currentTime + when, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + .02);
}
// clique de tecla: estalo curto de ruído filtrado + uma batidinha grave
function keyClick(soft) {
  const a = actx(); if (!a) return;
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, Math.floor(a.sampleRate * .045), a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 5);
  }
  const t = a.currentTime;
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = 2000 + Math.random() * 1500; f.Q.value = 1.4;
  g.gain.value = soft ? .1 : .32;
  s.connect(f).connect(g).connect(a.destination); s.start(t);
  const o = a.createOscillator(), og = a.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(190 + Math.random() * 50, t); o.frequency.exponentialRampToValueAtTime(70, t + .05);
  og.gain.setValueAtTime(soft ? .04 : .16, t); og.gain.exponentialRampToValueAtTime(.001, t + .06);
  o.connect(og).connect(a.destination); o.start(t); o.stop(t + .07);
}
const sfx = {
  ok() { [523, 659, 784, 1047].forEach((f, i) => tone(f, .2, 'triangle', .11, i * .06)); },
  bad() { tone(160, .25, 'square', .06); },
  lose() { tone(300, .2, 'sawtooth', .08); tone(200, .35, 'sawtooth', .08, .18); },
  join() { tone(660, .1, 'triangle', .1); tone(880, .14, 'triangle', .1, .09); },
  go() { tone(392, .08, 'triangle', .08); tone(784, .12, 'triangle', .08, .08); }
};

/* ---------- respostas ---------- */
const norm = s => fold(s).replace(/[^a-z ]/g, ' ').replace(/^\s*(to|a|an|the)\s+/, '').replace(/\s+/g, '');
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function check(txt, w) {
  const t = norm(txt); if (!t) return 0;
  for (const e of w.en) if (norm(e) === t) return 2;
  for (const e of w.en) { const n = norm(e); if (n.length >= 6 && lev(n, t) === 1) return 1; }
  return 0;
}

/* ---------- motor da partida (roda no aparelho que manda no jogo) ---------- */
let G = null, Gt = null;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const catWords = () => cfg.cats.flatMap(c => DB[c]);
const alive = () => G.ps.filter(p => !p.out);
const roundNo = () => Math.floor(G.turns / Math.max(1, alive().length));
const roundTime = () => Math.max(G.speed * .5, G.speed - roundNo() * .4);

function newGame(mode, players, src) {
  clearTimeout(Gt);
  G = {
    mode, src, deck: [], speed: cfg.speed, lives: cfg.lives,
    ps: players.map((p, i) => ({ id: p.id, n: p.n, col: COLORS[i % 4], lives: cfg.lives, pts: 0, streak: 0, hits: 0, out: false })),
    cur: -1, turns: 0, tn: 0, missed: [], phase: 'flash', flash: null, msg: null, typed: '', fx: { n: 0 }, word: null, t0: 0, total: 0, result: null
  };
  nextTurn();
}
function fx(k, extra) { G.fx = { n: G.fx.n + 1, k, ...extra }; }
function nextTurn() {
  clearTimeout(Gt);
  if (!G) return;
  if (alive().length < (G.mode === 'solo' ? 1 : 2)) return finish();
  do G.cur = (G.cur + 1) % G.ps.length; while (G.ps[G.cur].out);
  if (!G.deck.length) G.deck = shuffle(G.src.slice());
  G.word = G.deck.pop(); G.typed = ''; G.msg = null; G.tn++;
  const p = G.ps[G.cur];
  let wait = 1100;
  if (G.mode === 'solo') { wait = G.turns ? 0 : 900; G.flash = G.turns ? null : { a: 'Prepare-se!', b: 'Digite a tradução em inglês.' }; }
  else G.flash = { a: 'Vez de ' + p.n, b: 'Prepare-se…' };
  G.phase = 'flash';
  sync();
  Gt = setTimeout(beginPlay, wait);
}
function beginPlay() {
  if (!G) return;
  G.phase = 'play'; G.flash = null; G.total = roundTime() * 1000; G.t0 = performance.now();
  fx('go'); sync();
  Gt = setTimeout(() => miss('Tempo esgotado!'), G.total);
}
function act(pid, a) {
  if (!G || G.phase !== 'play') return;
  const p = G.ps[G.cur]; if (!p || p.id !== pid) return;
  if (a.t === 'type') { G.typed = String(a.v ?? '').slice(0, 40); fx('key'); return sync(); }
  if (a.t === 'pass') return miss('Passou a vez.');
  if (a.t !== 'answer') return;
  const v = String(a.v ?? '').slice(0, 40); if (!v.trim()) return;
  const r = check(v, G.word);
  if (!r) { G.msg = { k: 'bad', s: `“${v.trim()}” não está certo, tente de novo!` }; G.typed = ''; fx('bad'); return sync(); }
  clearTimeout(Gt);
  const left = Math.max(0, G.total - (performance.now() - G.t0));
  p.streak++; p.hits++;
  let pts = 100 + Math.round(left / G.total * 100) + (p.streak >= 3 ? 50 : 0);
  if (r === 1) pts = Math.round(pts / 2);
  p.pts += pts; G.turns++; G.phase = 'reveal'; G.typed = v;
  G.msg = { k: 'ok', s: r === 2 ? `Isso! +${pts}${p.streak >= 3 ? ` (sequência de ${p.streak}!)` : ''}` : `Quase! Escreve-se “${G.word.en[0]}”. +${pts}` };
  fx('ok'); sync();
  Gt = setTimeout(nextTurn, r === 2 ? (G.mode === 'solo' ? 550 : 800) : 1800);
}
function miss(why) {
  clearTimeout(Gt);
  if (!G) return;
  const p = G.ps[G.cur];
  p.lives--; p.streak = 0; G.turns++;
  G.missed.push({ k: G.word.k, who: p.n });
  if (p.lives <= 0) p.out = true;
  G.phase = 'reveal';
  const solo = G.mode === 'solo';
  G.flash = { a: `${G.word.pt} = ${G.word.en.join(' / ')}`, b: `${why} ${solo ? 'Você perdeu' : p.n + ' perdeu'} uma vida${p.out ? (solo ? '. Fim do treino!' : ' e está fora!') : '.'}` };
  fx('lose', { pid: p.id, wk: G.word.k }); sync();
  Gt = setTimeout(nextTurn, 2300);
}
function finish() {
  clearTimeout(Gt);
  if (!G) return;
  G.phase = 'end'; G.flash = null;
  const r = [...G.ps].sort((a, b) => (b.out ? 0 : 1) - (a.out ? 0 : 1) || b.pts - a.pts);
  const al = alive();
  G.result = { rank: r.map(p => ({ n: p.n, pts: p.pts, hits: p.hits })), win: al.length === 1 ? al[0].n : r[0].n };
  sync();
}
function dropPlayer(pid) {
  if (!G || G.phase === 'end') return;
  const i = G.ps.findIndex(p => p.id === pid); if (i < 0) return;
  const p = G.ps[i]; if (p.out) return;
  p.out = true; p.lives = 0;
  if (alive().length < 2) return finish();
  if (i === G.cur) { clearTimeout(Gt); G.phase = 'reveal'; G.flash = { a: p.n + ' saiu da sala', b: '' }; sync(); Gt = setTimeout(nextTurn, 1300); }
  else sync();
}
function view() {
  return {
    mode: G.mode, phase: G.phase, cur: G.cur, tn: G.tn, lives: G.lives, round: roundNo() + 1,
    ps: G.ps.map(p => ({ id: p.id, n: p.n, col: p.col, lives: p.lives, pts: p.pts, hits: p.hits, out: p.out })),
    word: G.word ? { pt: G.word.pt, c: G.word.c } : null,
    flash: G.flash, msg: G.msg, typed: G.typed, fx: G.fx,
    remain: G.phase === 'play' ? Math.max(0, G.total - (performance.now() - G.t0)) : 0, total: G.total,
    missed: G.missed, result: G.result
  };
}
function sync() {
  if (!G) return;
  const s = view();
  if (role === 'host') broadcast({ t: 'state', s });
  render(s);
}

/* ---------- desenho da partida (todos os aparelhos) ---------- */
let S = null, role = null, myId = 'me', lastFx = 0, lastTn = -1, deadline = 0, tot = 1, raf, again = null;
const heart = on => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.2 0 3.6 1.2 5.3 3 1.7-1.8 3.1-3 5.3-3 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" fill="${on ? '#e8352c' : 'none'}" stroke="currentColor" stroke-width="2"/></svg>`;
const canAct = s => s && s.phase === 'play' && (role === 'local' || role === 'solo' || (s.ps[s.cur] && s.ps[s.cur].id === myId));

function render(s) {
  if (!s || !Array.isArray(s.ps)) return;
  S = s;
  if (s.phase === 'end') { handleFx(s); return renderEnd(s); }
  if ($('game').hidden) show('game');
  const p = s.ps[s.cur] || s.ps[0], mine = canAct(s), online = role === 'host' || role === 'client';
  const inp = $('inp');
  if (s.tn !== lastTn) { lastTn = s.tn; inp.value = ''; }
  $('rnd').hidden = false;
  $('rnd').textContent = s.mode === 'solo' ? `${Number(p.hits)} acertos` : `Rodada ${Number(s.round)}`;
  $('turn').innerHTML = `<i style="background:${col(p.col)}"></i>` + (s.mode === 'solo' ? 'Treino livre' : online && p.id === myId ? 'Sua vez!' : 'Vez de ' + esc(p.n));
  $('stage').style.setProperty('--pc', col(p.col));
  $('gcat').textContent = s.word ? s.word.c : '';
  $('word').textContent = s.word && s.phase !== 'flash' ? s.word.pt : '';
  inp.readOnly = !mine;
  if (!mine) inp.value = s.typed || '';
  inp.placeholder = mine ? 'Escreva em inglês…' : s.phase === 'play' ? `${p.n} está digitando…` : '';
  $('okb').disabled = !mine; $('pass').disabled = !mine;
  $('quit').textContent = role === 'client' ? 'Sair da sala' : s.mode === 'solo' ? 'Encerrar treino' : 'Encerrar partida';
  const m = $('msg'); m.textContent = s.msg ? s.msg.s : ''; m.className = 'msg' + (s.msg ? ' ' + (s.msg.k === 'ok' ? 'ok' : 'bad') : '');
  const f = $('flash');
  if (s.flash) { f.innerHTML = `${esc(s.flash.a)}${s.flash.b ? `<small>${esc(s.flash.b)}</small>` : ''}`; f.hidden = false; } else f.hidden = true;
  if (s.phase === 'play') { deadline = performance.now() + Number(s.remain); tot = Math.max(1, Number(s.total)); loop(); }
  else if (s.phase === 'flash') { cancelAnimationFrame(raf); $('bar').style.transform = 'scaleX(1)'; $('fuse').className = 'fuse'; }
  else cancelAnimationFrame(raf);
  $('board').innerHTML = s.ps.map((q, i) => `<div class="pl${i === s.cur ? ' now' : ''}${q.out ? ' out' : ''}" style="--pc:${col(q.col)}"><b><i></i><span>${esc(q.n)}${online && q.id === myId ? ' (você)' : ''}${q.out ? ' · fora' : ''}</span></b><div class="hearts" aria-label="${Number(q.lives)} vidas">${Array.from({ length: Math.min(5, Number(s.lives)) }, (_, k) => heart(k < q.lives)).join('')}</div><div class="pts">${Number(q.pts)}</div></div>`).join('');
  handleFx(s);
}
function loop() {
  cancelAnimationFrame(raf);
  const k = Math.max(0, (deadline - performance.now()) / tot);
  $('bar').style.transform = `scaleX(${k})`;
  $('fuse').classList.toggle('hot', k < .3);
  if (k > 0 && S && S.phase === 'play') raf = requestAnimationFrame(loop);
}
function bump(cls) { const st = $('stage'); st.classList.remove('shake', 'pop'); void st.offsetWidth; st.classList.add(cls); }
function handleFx(s) {
  const e = s.fx; if (!e || e.n === lastFx) return;
  lastFx = e.n;
  const mine = canAct(s);
  if (e.k === 'key') { if (!mine) keyClick(true); }
  else if (e.k === 'go') { if (s.mode !== 'solo') sfx.go(); if (mine) setTimeout(() => $('inp').focus(), 0); }
  else if (e.k === 'ok') { sfx.ok(); bump('pop'); }
  else if (e.k === 'bad') { sfx.bad(); bump('shake'); if (mine) { $('inp').value = ''; $('inp').focus(); } }
  else if (e.k === 'lose') {
    sfx.lose();
    if (role === 'local' || role === 'solo' || e.pid === myId) addGloss(e.wk);
  }
}
function renderEnd(s) {
  cancelAnimationFrame(raf);
  show('end');
  const r = s.result || { rank: [], win: '' };
  if (s.mode === 'solo') {
    const me = r.rank[0] || { pts: 0, hits: 0 };
    const best = Number(store.get('speedenglish-best', 0)) || 0;
    const rec = me.pts > best;
    if (rec) store.set('speedenglish-best', me.pts);
    $('etitle').textContent = 'Treino encerrado';
    $('wname').textContent = `${Number(me.pts)} pontos`;
    $('rank').innerHTML = `<li><span>Acertos</span><span>${Number(me.hits)}</span></li><li><span>${rec ? 'Novo recorde!' : 'Seu recorde'}</span><span>${Math.max(best, me.pts)} pts</span></li>`;
  } else {
    $('etitle').textContent = 'Fim de jogo';
    $('wname').textContent = `${r.win} venceu!`;
    $('rank').innerHTML = r.rank.map((p, i) => `<li><span>${i + 1}. ${esc(p.n)} <small style="opacity:.7">· ${Number(p.hits)} acertos</small></span><span>${Number(p.pts)} pts</span></li>`).join('');
  }
  const ms = (s.missed || []).filter(m => BYKEY[m.k]);
  $('studyw').hidden = !ms.length;
  $('study').innerHTML = ms.map(m => { const w = BYKEY[m.k]; return `<tr><td>${esc(w.pt)}</td><td><b>${esc(w.en.join(' / '))}</b></td><td>${esc(m.who)}</td></tr>`; }).join('');
  $('again').hidden = role === 'client';
  $('again').textContent = role === 'host' ? 'Voltar para a sala' : 'Jogar de novo';
}

/* entrada do jogador da vez */
function send(a) {
  if (!S) return;
  if (role === 'client') { if (conn && conn.open) conn.send({ t: 'act', a }); return; }
  const pid = role === 'local' ? S.ps[S.cur].id : myId;
  act(pid, a);
}
$('inp').addEventListener('input', () => { if (!canAct(S)) return; keyClick(false); send({ t: 'type', v: $('inp').value }); });
$('form').addEventListener('submit', e => { e.preventDefault(); if (canAct(S)) send({ t: 'answer', v: $('inp').value }); });
$('pass').onclick = () => { if (canAct(S)) send({ t: 'pass' }); };
$('quit').onclick = () => { if (role === 'client') { leaveNet(); goHome(); } else if (G) finish(); };

/* ---------- glossário ---------- */
function addGloss(k) {
  if (!BYKEY[k]) return;
  const g = gloss[k] || { n: 0 }; g.n++; g.t = Date.now(); gloss[k] = g;
  store.set('speedenglish-gloss', gloss);
}
const glossItems = () => Object.entries(gloss).filter(([k]) => BYKEY[k]).sort((a, b) => (b[1].t || 0) - (a[1].t || 0)).map(([k, g]) => ({ w: BYKEY[k], g }));
function renderGloss() {
  const q = fold($('gsearch').value.trim());
  const all = glossItems();
  const items = all.filter(x => !q || fold(x.w.pt).includes(q) || x.w.en.some(e => fold(e).includes(q)));
  $('gtrain').disabled = !all.length;
  if (!all.length) { $('glist').innerHTML = '<p class="hint" style="margin:0">Nenhuma palavra ainda. Quando você errar ou deixar o tempo acabar, a palavra aparece aqui com a tradução e uma explicação.</p>'; return; }
  if (!items.length) { $('glist').innerHTML = '<p class="hint" style="margin:0">Nada encontrado para essa busca.</p>'; return; }
  $('glist').innerHTML = items.map(({ w, g }) => `<article class="gi" data-k="${esc(w.k)}">
    <h3>${esc(w.pt)} <em>${esc(w.en.join(' / '))}</em></h3>
    <div class="meta">${esc(w.c)} · errou ${Number(g.n)} ${g.n > 1 ? 'vezes' : 'vez'} · ${new Date(g.t || Date.now()).toLocaleDateString('pt-BR')}</div>
    ${NOTES[w.pt] ? `<p>${esc(NOTES[w.pt])}</p>` : ''}
    <div class="acts"><button class="btn sm" data-a="say">Ouvir</button><button class="btn sm" data-a="dict">Dicionário</button><button class="btn sm" data-a="del">Já aprendi</button></div>
    <div class="dict" hidden></div></article>`).join('');
}
const POS = { noun: 'substantivo', verb: 'verbo', adjective: 'adjetivo', adverb: 'advérbio', interjection: 'interjeição', preposition: 'preposição', pronoun: 'pronome' };
const dictCache = {};
async function showDict(box, word) {
  if (!box.hidden) { box.hidden = true; return; }
  box.hidden = false;
  if (dictCache[word]) { box.innerHTML = dictCache[word]; return; }
  box.textContent = 'Buscando no dicionário…';
  try {
    const r = await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(word));
    if (!r.ok) throw new Error(r.status);
    const data = await r.json();
    const e = data[0] || {};
    const ph = e.phonetic || (e.phonetics || []).map(p => p.text).find(Boolean) || '';
    const audio = (e.phonetics || []).map(p => p.audio).find(a => a && /^https:\/\//.test(a)) || '';
    const means = data.flatMap(d => d.meanings || []).slice(0, 3).map(m => {
      const d = (m.definitions || [])[0] || {};
      return `<p><b>${esc(POS[m.partOfSpeech] || m.partOfSpeech)}:</b> ${esc(d.definition)}${d.example ? `<br><i>“${esc(d.example)}”</i>` : ''}</p>`;
    }).join('');
    const html = `<p><b>${esc(e.word || word)}</b> ${ph ? esc(ph) : ''} ${audio ? `<button class="btn sm" data-audio="${esc(audio)}">Pronúncia</button>` : ''}</p>${means}<p class="hint" style="margin:6px 0 0">Definições em inglês do Free Dictionary API.</p>`;
    dictCache[word] = html; box.innerHTML = html;
  } catch (err) {
    box.textContent = 'Não encontrei essa palavra no dicionário online. Tente o botão Ouvir para a pronúncia.';
  }
}
function say(t) {
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = .9; speechSynthesis.speak(u); }
  catch (e) { toast('Seu navegador não tem leitura em voz alta.'); }
}
$('glist').addEventListener('click', e => {
  const au = e.target.closest('[data-audio]');
  if (au) { try { new Audio(au.dataset.audio).play(); } catch (x) {} return; }
  const b = e.target.closest('[data-a]'); if (!b) return;
  const card = b.closest('.gi'), w = BYKEY[card.dataset.k]; if (!w) return;
  if (b.dataset.a === 'say') say(w.en[0]);
  else if (b.dataset.a === 'dict') showDict(card.querySelector('.dict'), w.en[0]);
  else if (b.dataset.a === 'del') { delete gloss[w.k]; store.set('speedenglish-gloss', gloss); renderGloss(); toast(`“${w.pt}” saiu do glossário.`); }
});
$('gsearch').addEventListener('input', renderGloss);
$('gtrain').onclick = () => {
  const words = glossItems().map(x => x.w); if (!words.length) return;
  role = 'solo'; myId = 'me';
  again = () => newGame('solo', [{ id: 'me', n: cfg.name.trim() || 'Você' }], glossItems().map(x => x.w).length ? glossItems().map(x => x.w) : words);
  again();
};

/* ---------- configuração ---------- */
function drawCfg() {
  $('cats').innerHTML = Object.keys(DB).map(c => `<button class="chip" data-c="${esc(c)}" aria-pressed="${cfg.cats.includes(c)}">${esc(c)} <small>${DB[c].length}</small></button>`).join('');
  $('speed').innerHTML = SPEEDS.map(([l, s]) => `<button class="chip" data-s="${s}" aria-pressed="${cfg.speed === s}">${l} <small>${s}s</small></button>`).join('');
  $('lives').innerHTML = [1, 2, 3, 5].map(n => `<button class="chip" data-l="${n}" aria-pressed="${cfg.lives === n}">${n} ${n > 1 ? 'vidas' : 'vida'}</button>`).join('');
  $('snd').textContent = 'Som: ' + (cfg.sound ? 'ligado' : 'desligado'); $('snd').setAttribute('aria-pressed', cfg.sound);
}
function drawPlayers() {
  $('plist').innerHTML = cfg.names.map((n, i) => `<label class="pin"><i style="background:${COLORS[i]}"></i><input data-i="${i}" value="${esc(n)}" maxlength="16" aria-label="Nome do jogador ${i + 1}">${cfg.names.length > 2 ? `<button data-rm="${i}" aria-label="Remover jogador">×</button>` : ''}</label>`).join('');
  $('addp').hidden = cfg.names.length >= 4;
}
function cfgChanged() { save(); drawCfg(); if (role === 'host' && !G) pushLobby(); }
$('plist').addEventListener('input', e => { if (e.target.dataset.i) { cfg.names[+e.target.dataset.i] = e.target.value; save(); } });
$('plist').addEventListener('click', e => { const r = e.target.closest('[data-rm]'); if (r) { e.preventDefault(); cfg.names.splice(+r.dataset.rm, 1); save(); drawPlayers(); } });
$('addp').onclick = () => { if (cfg.names.length < 4) { cfg.names.push('Jogador ' + (cfg.names.length + 1)); save(); drawPlayers(); $('plist').querySelectorAll('input')[cfg.names.length - 1].select(); } };
$('cats').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; const c = b.dataset.c; cfg.cats = cfg.cats.includes(c) ? cfg.cats.filter(x => x !== c) : [...cfg.cats, c]; cfgChanged(); };
$('speed').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { cfg.speed = +b.dataset.s; cfgChanged(); } };
$('lives').onclick = e => { const b = e.target.closest('[data-l]'); if (b) { cfg.lives = +b.dataset.l; cfgChanged(); } };
$('snd').onclick = () => { cfg.sound = !cfg.sound; save(); drawCfg(); };

let setupMode = 'solo';
function openSetup(mode) {
  setupMode = mode;
  $('setup').insertBefore($('cfgbox'), $('setup').querySelector('.row'));
  $('plsec').hidden = mode !== 'local';
  $('start').textContent = mode === 'solo' ? 'Começar treino' : 'Começar partida';
  $('serr').textContent = '';
  if (mode === 'local' && cfg.name.trim() && /^Jogador 1$/.test(cfg.names[0])) { cfg.names[0] = cfg.name.trim(); save(); }
  drawPlayers(); drawCfg(); show('setup');
}
$('start').onclick = () => {
  if (!cfg.cats.length) { $('serr').textContent = 'Escolha pelo menos uma categoria.'; return; }
  if (setupMode === 'solo') {
    role = 'solo'; myId = 'me';
    again = () => newGame('solo', [{ id: 'me', n: cfg.name.trim() || 'Você' }], catWords());
  } else {
    role = 'local';
    again = () => newGame('local', cfg.names.map((n, i) => ({ id: 'p' + i, n: n.trim() || 'Jogador ' + (i + 1) })), catWords());
  }
  again();
};

/* ---------- online (PeerJS: os aparelhos conversam direto, o anfitrião comanda o jogo) ---------- */
let peer = null, conn = null, conns = new Map(), lobbyPlayers = [], roomCode = '';
function loadPeer() {
  if (window.Peer) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js';
    s.onload = res; s.onerror = () => rej(new Error('peerjs'));
    document.head.appendChild(s);
  });
}
const homeErr = t => { $('homeerr').textContent = t; };
function needName() {
  if (cfg.name.trim()) return true;
  homeErr('Digite seu nome antes de jogar online.'); $('myname').focus(); return false;
}
const genCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.random() * 32 | 0]).join('');
function broadcast(m) { for (const c of conns.values()) if (c.open) { try { c.send(m); } catch (e) {} } }
function leaveNet() {
  clearTimeout(Gt); cancelAnimationFrame(raf);
  const p = peer; peer = null;
  try { conn && conn.close(); } catch (e) {}
  for (const c of conns.values()) { try { c.close(); } catch (e) {} }
  try { p && p.destroy(); } catch (e) {}
  conn = null; conns.clear(); lobbyPlayers = []; role = null; G = null; S = null;
}
function netErr(err) {
  const t = err && err.type;
  if (t === 'peer-unavailable') return 'Sala não encontrada. Confira o código.';
  if (t === 'network' || t === 'server-error' || t === 'socket-error') return 'Sem conexão com o servidor do modo online. Tente de novo em instantes.';
  if (t === 'browser-incompatible') return 'Este navegador não suporta o modo online.';
  return 'Algo deu errado na conexão. Tente de novo.';
}

async function hostRoom() {
  if (!needName()) return;
  homeErr('Criando sala…');
  try { await loadPeer(); } catch (e) { return homeErr('Não consegui carregar o modo online. Verifique sua internet.'); }
  const open = tries => {
    roomCode = genCode();
    const p = new Peer(PREFIX + roomCode); peer = p;
    p.on('open', () => {
      role = 'host'; myId = 'host'; G = null;
      lobbyPlayers = [{ id: 'host', n: cfg.name.trim() }];
      homeErr(''); pushLobby();
    });
    p.on('connection', c => {
      c.on('data', d => hostData(c, d));
      c.on('close', () => hostLost(c.peer));
      c.on('error', () => hostLost(c.peer));
    });
    p.on('disconnected', () => { if (peer === p) { try { p.reconnect(); } catch (e) {} } });
    p.on('error', err => {
      if (peer !== p) return;
      if (err.type === 'unavailable-id' && tries < 3) { try { p.destroy(); } catch (e) {} return open(tries + 1); }
      if (err.type === 'peer-unavailable') return;
      if (role === 'host') toast(netErr(err)); else { leaveNet(); homeErr(netErr(err)); }
    });
  };
  open(0);
}
function hostData(c, d) {
  if (!d || typeof d !== 'object') return;
  if (d.t === 'hello') {
    if (conns.has(c.peer)) return;
    const no = why => { try { c.send({ t: 'reject', why }); } catch (e) {} setTimeout(() => { try { c.close(); } catch (e) {} }, 400); };
    if (G) return no('A partida já está rolando. Tente entrar de novo quando ela acabar.');
    if (lobbyPlayers.length >= 4) return no('A sala está cheia (4 jogadores).');
    let n = String(d.name ?? '').trim().slice(0, 16) || 'Jogador';
    if (lobbyPlayers.some(p => p.n.toLowerCase() === n.toLowerCase())) n = n.slice(0, 13) + ' ' + (lobbyPlayers.length + 1);
    conns.set(c.peer, c); lobbyPlayers.push({ id: c.peer, n });
    c.send({ t: 'welcome', id: c.peer, code: roomCode });
    sfx.join(); toast(n + ' entrou na sala.'); pushLobby();
    return;
  }
  if (d.t === 'act' && d.a && typeof d.a === 'object') act(c.peer, { t: String(d.a.t), v: d.a.v });
}
function hostLost(pid) {
  if (!conns.has(pid)) return;
  conns.delete(pid);
  const p = lobbyPlayers.find(x => x.id === pid);
  lobbyPlayers = lobbyPlayers.filter(x => x.id !== pid);
  if (p) toast(p.n + ' saiu da sala.');
  if (G) dropPlayer(pid); else pushLobby();
}
function pushLobby() {
  const L = { t: 'lobby', code: roomCode, players: lobbyPlayers, cfg: { cats: cfg.cats, speed: cfg.speed, lives: cfg.lives } };
  broadcast(L); renderLobby(L);
}
function renderLobby(L) {
  show('lobby');
  const ps = (Array.isArray(L.players) ? L.players : []).slice(0, 4);
  $('lcode').textContent = String(L.code || '').slice(0, 5);
  $('lcount').textContent = `(${ps.length}/4)`;
  $('lplayers').innerHTML = ps.map((p, i) => `<li><i style="background:${COLORS[i]}"></i>${esc(p.n)}<small>${p.id === 'host' ? 'anfitrião' : ''}${p.id === myId ? (p.id === 'host' ? ' · ' : '') + 'você' : ''}</small></li>`).join('')
    + Array.from({ length: 4 - ps.length }, () => '<li style="border-style:dashed;background:none;color:var(--mut)">Esperando jogador…</li>').join('');
  const host = role === 'host';
  $('lstart').hidden = !host; $('lstart').disabled = ps.length < 2;
  if (host) { $('lcfg').appendChild($('cfgbox')); drawCfg(); }
  const c = L.cfg || {}, cats = (Array.isArray(c.cats) ? c.cats : []).map(String);
  const sp = (SPEEDS.find(s => s[1] === Number(c.speed)) || ['Normal'])[0];
  $('lsum').textContent = host
    ? (ps.length < 2 ? 'Mande o código ou o link para pelo menos mais 1 pessoa.' : 'Tudo pronto. Comece quando quiser.')
    : `Categorias: ${cats.join(', ') || 'nenhuma'} · Velocidade: ${sp} · ${Number(c.lives) || 3} vidas. Aguardando o anfitrião começar…`;
  $('lstat').textContent = '';
}
$('lstart').onclick = () => {
  if (role !== 'host' || lobbyPlayers.length < 2) return;
  if (!cfg.cats.length) { toast('Escolha pelo menos uma categoria.'); return; }
  newGame('online', lobbyPlayers.slice(0, 4), catWords());
};
$('copylink').onclick = async () => {
  const url = location.origin + location.pathname + '?sala=' + encodeURIComponent($('lcode').textContent);
  try { await navigator.clipboard.writeText(url); $('lstat').textContent = 'Link copiado!'; }
  catch (e) { $('lstat').textContent = url; }
};
$('leave').onclick = () => { leaveNet(); goHome(); };

async function joinRoom(raw) {
  if (!needName()) return;
  const code = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 5) return homeErr('O código da sala tem 5 letras ou números.');
  homeErr('Entrando na sala…');
  try { await loadPeer(); } catch (e) { return homeErr('Não consegui carregar o modo online. Verifique sua internet.'); }
  const p = new Peer(); peer = p;
  let to;
  p.on('open', () => {
    const c = p.connect(PREFIX + code, { reliable: true }); conn = c;
    to = setTimeout(() => { if (role !== 'client' && peer === p) { leaveNet(); homeErr('Não consegui conectar à sala. Confira o código e tente de novo.'); } }, 12000);
    c.on('open', () => c.send({ t: 'hello', name: cfg.name.trim() }));
    c.on('data', d => {
      if (!d || typeof d !== 'object') return;
      if (d.t === 'welcome') { clearTimeout(to); role = 'client'; myId = String(d.id); roomCode = String(d.code || code).slice(0, 5); homeErr(''); sfx.join(); }
      else if (d.t === 'reject') { clearTimeout(to); leaveNet(); homeErr(String(d.why || 'Não foi possível entrar.').slice(0, 120)); }
      else if (role !== 'client') return;
      else if (d.t === 'lobby') { G = null; renderLobby(d); }
      else if (d.t === 'state') render(d.s);
    });
    c.on('close', () => { if (conn === c && role === 'client') { leaveNet(); goHome(); toast('A conexão com a sala caiu ou o anfitrião saiu.'); } });
  });
  p.on('error', err => { if (peer !== p) return; clearTimeout(to); leaveNet(); homeErr(netErr(err)); });
}

/* ---------- início e navegação ---------- */
function goHome() {
  if (role === 'solo' || role === 'local') { clearTimeout(Gt); G = null; S = null; role = null; }
  cancelAnimationFrame(raf);
  const n = glossItems().length;
  $('glcount').textContent = n ? `${n} ${n > 1 ? 'palavras' : 'palavra'} para revisar, com tradução e explicação.` : 'As palavras que você errar aparecem aqui, com tradução e explicação.';
  show('home');
}
function openGloss() { $('gsearch').value = ''; renderGloss(); show('gloss'); }
$('myname').value = cfg.name;
$('myname').addEventListener('input', () => { cfg.name = $('myname').value.slice(0, 16); save(); homeErr(''); });
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => {
  const g = b.dataset.go;
  if (g === 'solo' || g === 'local') openSetup(g);
  else if (g === 'host') hostRoom();
  else if (g === 'gloss') openGloss();
});
$('joinf').addEventListener('submit', e => { e.preventDefault(); joinRoom($('joincode').value); });
document.querySelectorAll('[data-back]').forEach(b => b.onclick = goHome);
$('logo').onclick = () => { if (role === 'host' || role === 'client') leaveNet(); goHome(); };
$('tohome').onclick = () => { if (role === 'host' || role === 'client') leaveNet(); goHome(); };
$('togl').onclick = () => { if (role === 'host' || role === 'client') leaveNet(); else { G = null; role = null; } openGloss(); };
$('again').onclick = () => {
  if (role === 'host') { clearTimeout(Gt); G = null; S = null; pushLobby(); }
  else if (again && (role === 'solo' || role === 'local')) again();
};

const inviteCode = new URLSearchParams(location.search).get('sala');
drawCfg(); goHome();
if (inviteCode) {
  $('joincode').value = inviteCode.toUpperCase().slice(0, 5);
  homeErr(cfg.name.trim() ? 'Você foi convidado para uma sala. Clique em Entrar.' : 'Você foi convidado para uma sala. Digite seu nome e clique em Entrar.');
  (cfg.name.trim() ? $('joincode') : $('myname')).focus();
}
})();
