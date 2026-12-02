/**
 * La pestaña «Incremento» del panel: cómo avanzó el código, por días y por horas.
 *
 * Recibe lo que dejó `leerIncremento` (la capa en vivo) y emite el HTML con los commits embebidos
 * y la MISMA `agregar` del lector como texto, para que los filtros de la página calculen igual que
 * las pruebas. Las gráficas son SVG a mano (el panel no carga nada de afuera) y se dibujan cuando
 * la pestaña se muestra: oculta, no tiene ancho.
 *
 * Colores: los categóricos por repo van en orden fijo por repo (nunca por rango, así un filtro no
 * los repinta); +/− es polaridad azul/rojo; la grilla es una sola rampa azul. El modo oscuro tiene
 * sus propios pasos, no una inversión.
 */
import { agregar } from "./leer-incremento.mjs";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const CSS_INCREMENTO = `
.inc{--s1:#257de0;--s2:#f47230;--s3:#00b894;--s4:#f2a600;--s5:#ee7fac;--s6:#008a17;--s7:#6a4ce2;--mas:#257de0;--menos:#ec4647;--sube:#006c10;--baja:#c0392b;--grid:#e7e7e7;--eje:#c2c2c2;
--q0:#eef2f7;--q1:#cce3fd;--q2:#9dc8f7;--q3:#6aabf1;--q4:#338ced;--q5:#2370cd;--q6:#1757ac;--q7:#0e3d7e}
@media (prefers-color-scheme:dark){.inc{--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--s5:#e24d8b;--s6:#0aac23;--s7:#9887ef;--mas:#338ced;--menos:#eb6263;--sube:#53c556;--baja:#eb6263;--grid:#303030;--eje:#474747;
--q0:#232a33;--q1:#0e3d7e;--q2:#0f4a96;--q3:#1757ac;--q4:#2370cd;--q5:#338ced;--q6:#6aabf1;--q7:#b6d5f8}}
.inc .inc-filtros{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;margin:4px 0 16px}
.inc .inc-grupo{display:inline-flex;gap:2px;background:var(--papel);border:1px solid var(--borde);border-radius:8px;padding:2px}
.inc .inc-grupo button{border:0;background:transparent;color:var(--tenue);font:inherit;font-size:13px;padding:4px 10px;border-radius:6px;cursor:pointer}
.inc .inc-grupo button[aria-pressed="true"]{background:var(--fondo);color:var(--tinta);font-weight:600;box-shadow:0 0 0 1px var(--borde)}
.inc select{font:inherit;font-size:13px;color:var(--tinta);background:var(--papel);border:1px solid var(--borde);border-radius:8px;padding:4px 8px}
.inc .inc-etq{color:var(--tenue);font-size:12px;margin-right:6px}
.inc .inc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:16px}
.inc .inc-kpi{background:var(--papel);border:1px solid var(--borde);border-radius:10px;padding:12px 14px}
.inc .inc-kpi .n{font-size:24px;font-weight:600;margin:2px 0}.inc .inc-kpi .t,.inc .inc-kpi .d{color:var(--tenue);font-size:12px}
.inc .up{color:var(--sube)}.inc .down{color:var(--baja)}
.inc .inc-card{background:var(--papel);border:1px solid var(--borde);border-radius:10px;padding:14px 16px;margin-bottom:16px;min-width:0}
.inc .inc-card h3{margin:0 0 2px;font-size:15px}.inc .inc-sub{color:var(--tenue);font-size:13px;margin:0 0 10px}
.inc .inc-fila{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;margin-bottom:16px}.inc .inc-fila .inc-card{margin-bottom:0}
@media (max-width:860px){.inc .inc-fila{grid-template-columns:minmax(0,1fr)}}
.inc svg{display:block;width:100%;overflow:visible}.inc svg text{fill:var(--tenue);font-size:11px;font-variant-numeric:tabular-nums}
.inc .inc-ley{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--tenue);margin:6px 0 4px}.inc .inc-ley i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.inc table{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums}.inc th,.inc td{text-align:right;padding:5px 8px;border-bottom:1px solid var(--grid)}
.inc th:first-child,.inc td:first-child{text-align:left}.inc th{color:var(--tenue);font-weight:500}.inc .inc-scroll{overflow-x:auto}
.inc details summary{cursor:pointer;color:var(--tenue);font-size:13px}
.inc-tip{position:fixed;pointer-events:none;background:var(--papel);color:var(--tinta);border:1px solid var(--borde);box-shadow:0 4px 14px rgba(0,0,0,.18);border-radius:8px;padding:7px 10px;font-size:12px;white-space:pre;display:none;z-index:20}
.inc .inc-aviso{border-left:3px solid var(--ambar)}
`;

// El cuerpo corre dentro de una función que recibe `agregar`: nada queda en el ámbito global del panel.
const JS = String.raw`
var raiz = document.getElementById('inc'); if (!raiz) return;
var M = JSON.parse(document.getElementById('inc-modelo').textContent);
var REPOS = M.repos.map(function(r){ return r.repo; });
var COLOR = {}; REPOS.forEach(function(r, i){ COLOR[r] = 'var(--s' + (i % 7 + 1) + ')'; });
var hayEquipo = M.commits.some(function(c){ return c.n === 1; });
var est = { dias: 14, soloNuestros: hayEquipo, repo: '' };
try { var g = JSON.parse(localStorage.getItem('panel.incremento') || '{}'); if (g.dias) est.dias = g.dias; if (g.repo !== undefined) est.repo = g.repo; if (g.soloNuestros !== undefined) est.soloNuestros = g.soloNuestros; } catch (e) {}
function $(s){ return raiz.querySelector(s); }
var nf = function(n){ return n.toLocaleString(undefined); };
// El prefijo que comparten TODOS los repos (un workspace de clones suele nombrarlos igual) no
// distingue a ninguno: se quita en las etiquetas, cortado en un separador para no partir palabras.
var PREFIJO = (function(){ if (REPOS.length < 2) return ''; var p = REPOS.reduce(function(a, r){ var i = 0; while (i < a.length && a[i] === r[i]) i++; return a.slice(0, i); }); var m = p.match(/^.*[-_./]/); return m ? m[0] : ''; })();
var corto = function(r){ return PREFIJO && r.length > PREFIJO.length ? r.slice(PREFIJO.length) : r; };
var NS = 'http://www.w3.org/2000/svg';
function el(tag, at, padre){ var e = document.createElementNS(NS, tag); for (var k in at) e.setAttribute(k, at[k]); if (padre) padre.appendChild(e); return e; }
function svgEn(cont, alto){ cont.innerHTML = ''; var w = Math.max(280, cont.clientWidth || 900); var s = el('svg', { viewBox: '0 0 ' + w + ' ' + alto, height: alto }, cont); return [s, w]; }
var fechaCorta = function(d){ return d.slice(8, 10) + '/' + d.slice(5, 7); };
var diaSemana = function(d){ return ['dom','lun','mar','mié','jue','vie','sáb'][new Date(d + 'T12:00:00Z').getUTCDay()]; };
var dosDig = function(h){ return String(h).padStart(2, '0'); };
function ticks(max, n){ if (max <= 0) return [0, 1]; var p0 = max / n, p = Math.pow(10, Math.floor(Math.log10(p0))); var paso = [1,2,5,10].map(function(m){ return m * p; }).find(function(x){ return x >= p0; }); var t = []; for (var v = 0; v <= max + 1e-9; v += paso) t.push(v); if (t[t.length-1] < max) t.push(t[t.length-1] + paso); return t; }
var abrev = function(v){ return Math.abs(v) >= 1000 ? (v / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' k' : nf(v); };
var signo = function(v){ return (v >= 0 ? '+' : '') + nf(v); };

// barra con el extremo de datos redondeado (4px) y la base recta sobre la línea base
function barra(svg, x, y0, y1, w, color){
  var h = Math.abs(y1 - y0); if (h < 0.5) return; var r = Math.min(4, w / 2, h); var top = Math.min(y0, y1), bot = top + h, d;
  if (y1 < y0) d = 'M'+x+','+bot+'V'+(top+r)+'Q'+x+','+top+' '+(x+r)+','+top+'H'+(x+w-r)+'Q'+(x+w)+','+top+' '+(x+w)+','+(top+r)+'V'+bot+'Z';
  else d = 'M'+x+','+top+'V'+(bot-r)+'Q'+x+','+bot+' '+(x+r)+','+bot+'H'+(x+w-r)+'Q'+(x+w)+','+bot+' '+(x+w)+','+(bot-r)+'V'+top+'Z';
  el('path', { d: d, fill: color }, svg);
}
function zonaTip(svg, x, y, w, h, tip){ var r = el('rect', { x: x, y: y, width: Math.max(1, w), height: Math.max(1, h), fill: 'transparent' }, svg); r.setAttribute('data-inc-tip', tip); }
function ejeY(svg, w, pad, y, vals){ vals.forEach(function(v){ var yy = y(v); el('line', { x1: pad.l, x2: w - pad.r, y1: yy, y2: yy, stroke: v === 0 ? 'var(--eje)' : 'var(--grid)' }, svg); el('text', { x: pad.l - 6, y: yy + 4, 'text-anchor': 'end' }, svg).textContent = abrev(v); }); }
function ejeX(svg, porDia, xc, yBase){ var cada = Math.ceil(porDia.length / 12); porDia.forEach(function(f, i){ if (i % cada) return; el('text', { x: xc(i), y: yBase + 16, 'text-anchor': 'middle' }, svg).textContent = fechaCorta(f.dia); }); }

function kpis(ag){
  var a = ag.actual, b = ag.anterior;
  function delta(x, y){ if (y === 0) return x ? 'sin actividad en la ventana anterior' : 'igual que la ventana anterior'; var p = Math.round((x - y) / Math.abs(y) * 100); return '<span class="' + (p > 0 ? 'up' : p < 0 ? 'down' : '') + '">' + (p > 0 ? '▲ +' : p < 0 ? '▼ ' : '') + p + ' %</span> vs. ' + nf(y) + ' antes'; }
  var t = [
    ['Commits', nf(a.commits), delta(a.commits, b.commits)],
    ['Incremento neto (líneas)', signo(a.neto), delta(a.neto, b.neto)],
    ['Líneas agregadas', '+' + nf(a.mas), delta(a.mas, b.mas)],
    ['Líneas quitadas', '−' + nf(a.menos), 'archivos tocados: ' + nf(a.archivos)],
    ['Ítems de trabajo citados', nf(a.workItems), delta(a.workItems, b.workItems)],
    ['Días · horas con commits', a.diasActivos + ' · ' + a.horasActivas, delta(a.horasActivas, b.horasActivas)]
  ];
  $('#inc-kpis').innerHTML = t.map(function(k){ return '<div class="inc-kpi"><div class="t">' + k[0] + '</div><div class="n">' + k[1] + '</div><div class="d">' + k[2] + '</div></div>'; }).join('');
}

function acumulado(ag){
  var h = 220, pad = { l: 48, r: 14, t: 18, b: 26 }; var sw = svgEn($('#inc-acum'), h), svg = sw[0], w = sw[1];
  var vals = ag.porDia.map(function(f){ return f.acumulado; }); var max = Math.max.apply(null, [0].concat(vals)), min = Math.min.apply(null, [0].concat(vals));
  var tk = ticks(Math.max(max, -min) || 1, 4), paso = tk[1]; var top = Math.ceil(max / paso) * paso, bot = Math.ceil(-min / paso) * paso;
  var n = ag.porDia.length; var x = function(i){ return pad.l + (n === 1 ? 0 : i * (w - pad.l - pad.r) / (n - 1)); }; var y = function(v){ return pad.t + (top - v) * (h - pad.t - pad.b) / ((top + bot) || 1); };
  var marcas = []; for (var v = -bot; v <= top + 1e-9; v += paso) marcas.push(v); ejeY(svg, w, pad, y, marcas); ejeX(svg, ag.porDia, x, h - pad.b);
  el('path', { d: ag.porDia.map(function(f, i){ return (i ? 'L' : 'M') + x(i) + ',' + y(f.acumulado); }).join(''), fill: 'none', stroke: 'var(--s1)', 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
  var u = ag.porDia[n - 1]; el('circle', { cx: x(n - 1), cy: y(u.acumulado), r: 4, fill: 'var(--s1)', stroke: 'var(--papel)', 'stroke-width': 2 }, svg);
  el('text', { x: x(n - 1) - 6, y: y(u.acumulado) - 10, 'text-anchor': 'end', style: 'fill:var(--tinta);font-weight:600' }, svg).textContent = signo(u.acumulado);
  var paso2 = (w - pad.l - pad.r) / Math.max(1, n - 1);
  ag.porDia.forEach(function(f, i){ zonaTip(svg, x(i) - paso2 / 2, pad.t, paso2, h - pad.t - pad.b, diaSemana(f.dia) + ' ' + f.dia + '\nneto del día: ' + signo(f.mas - f.menos) + '\nacumulado: ' + signo(f.acumulado)); });
}

function lineas(ag){
  var h = 220, pad = { l: 48, r: 12, t: 10, b: 26 }; var sw = svgEn($('#inc-lineas'), h), svg = sw[0], w = sw[1];
  var mx = Math.max.apply(null, [1].concat(ag.porDia.map(function(f){ return f.mas; }))), mn = Math.max.apply(null, [0].concat(ag.porDia.map(function(f){ return f.menos; })));
  var paso = ticks(Math.max(mx, mn), 3)[1]; var top = Math.ceil(mx / paso) * paso, bot = Math.ceil(mn / paso) * paso;
  var y = function(v){ return pad.t + (top - v) * (h - pad.t - pad.b) / (top + bot); };
  var n = ag.porDia.length, slot = (w - pad.l - pad.r) / n, bw = Math.max(2, Math.min(18, slot - 2)); var x = function(i){ return pad.l + i * slot + (slot - bw) / 2; };
  var marcas = []; for (var v = -bot; v <= top + 1e-9; v += paso) marcas.push(v); ejeY(svg, w, pad, y, marcas); ejeX(svg, ag.porDia, function(i){ return x(i) + bw / 2; }, h - pad.b);
  ag.porDia.forEach(function(f, i){ barra(svg, x(i), y(0), y(f.mas), bw, 'var(--mas)'); barra(svg, x(i), y(0), y(-f.menos), bw, 'var(--menos)'); zonaTip(svg, pad.l + i * slot, pad.t, slot, h - pad.t - pad.b, diaSemana(f.dia) + ' ' + f.dia + '\n+' + nf(f.mas) + ' agregadas\n−' + nf(f.menos) + ' quitadas\n' + f.commits + ' commits'); });
}

function porRepo(ag){
  var h = 200, pad = { l: 36, r: 12, t: 10, b: 26 }; var sw = svgEn($('#inc-repos'), h), svg = sw[0], w = sw[1];
  var tk = ticks(Math.max.apply(null, [1].concat(ag.porDia.map(function(f){ return f.commits; }))), 3), top = tk[tk.length - 1];
  var y = function(v){ return pad.t + (top - v) * (h - pad.t - pad.b) / top; };
  var n = ag.porDia.length, slot = (w - pad.l - pad.r) / n, bw = Math.max(2, Math.min(18, slot - 2)); var x = function(i){ return pad.l + i * slot + (slot - bw) / 2; };
  ejeY(svg, w, pad, y, tk); ejeX(svg, ag.porDia, function(i){ return x(i) + bw / 2; }, h - pad.b);
  ag.porDia.forEach(function(f, i){
    var acc = 0; var presentes = REPOS.filter(function(r){ return f.porRepo[r]; });
    presentes.forEach(function(r, k){ var v = f.porRepo[r], y0 = y(acc), y1 = y(acc + v); acc += v;
      if (k === presentes.length - 1) barra(svg, x(i), y0 - (k ? 1 : 0), y1, bw, COLOR[r]); else el('rect', { x: x(i), y: y1 + 1, width: bw, height: Math.max(0, y0 - y1 - (k ? 2 : 1)), fill: COLOR[r] }, svg); });
    if (f.commits) zonaTip(svg, pad.l + i * slot, pad.t, slot, h - pad.t - pad.b, diaSemana(f.dia) + ' ' + f.dia + '\n' + presentes.map(function(r){ return corto(r) + ': ' + f.porRepo[r]; }).join('\n') + '\ntotal: ' + f.commits);
  });
  $('#inc-ley-repos').innerHTML = REPOS.filter(function(r){ return ag.porRepo.some(function(p){ return p.repo === r; }); }).map(function(r){ return '<span><i style="background:' + COLOR[r] + '"></i>' + corto(r) + '</span>'; }).join('');
}

function grilla(ag){
  var n = ag.porDia.length, celda = n > 45 ? 8 : n > 21 ? 12 : 18, pad = { l: 78, r: 12, t: 20 }, altoB = 40;
  var h = pad.t + n * celda + 8 + altoB + 24; var sw = svgEn($('#inc-grilla'), h), svg = sw[0], w = sw[1]; var cw = (w - pad.l - pad.r) / 24;
  var max = Math.max.apply(null, [1].concat([].concat.apply([], ag.grilla)));
  var nivel = function(v){ return v === 0 ? 'var(--q0)' : 'var(--q' + Math.min(7, 1 + Math.floor(v / max * 6.999)) + ')'; };
  for (var hh = 0; hh < 24; hh += (cw < 22 ? 3 : 1)) el('text', { x: pad.l + hh * cw + cw / 2, y: pad.t - 6, 'text-anchor': 'middle' }, svg).textContent = dosDig(hh);
  var cadaFila = celda < 12 ? 7 : 1;
  ag.porDia.forEach(function(f, i){
    var yy = pad.t + i * celda;
    if (i % cadaFila === 0 || i === n - 1) el('text', { x: pad.l - 6, y: yy + celda / 2 + 4, 'text-anchor': 'end' }, svg).textContent = diaSemana(f.dia) + ' ' + fechaCorta(f.dia);
    ag.grilla[i].forEach(function(v, h2){ var r = el('rect', { x: pad.l + h2 * cw + 1, y: yy + 1, width: Math.max(1, cw - 2), height: Math.max(1, celda - 2), rx: 2, fill: nivel(v) }, svg); r.setAttribute('data-inc-tip', diaSemana(f.dia) + ' ' + f.dia + ' · ' + dosDig(h2) + ':00–' + dosDig(h2) + ':59\n' + v + ' commit' + (v === 1 ? '' : 's')); });
  });
  var y0 = pad.t + n * celda + 8 + altoB, mh = Math.max.apply(null, [1].concat(ag.porHora));
  el('line', { x1: pad.l, x2: w - pad.r, y1: y0, y2: y0, stroke: 'var(--eje)' }, svg);
  ag.porHora.forEach(function(v, h2){ barra(svg, pad.l + h2 * cw + 2, y0, y0 - v / mh * altoB, Math.max(1, cw - 4), 'var(--s1)'); zonaTip(svg, pad.l + h2 * cw, y0 - altoB, cw, altoB, dosDig(h2) + ':00 · ' + v + ' commits en la ventana'); });
  el('text', { x: pad.l - 6, y: y0 - 4, 'text-anchor': 'end' }, svg).textContent = 'por hora';
  $('#inc-pie-grilla').textContent = ag.actual.commits ? 'Hora pico: ' + dosDig(ag.porHora.indexOf(mh)) + ':00 (' + mh + ' commits). Más oscuro = más commits en esa hora (máx. ' + max + ').' : '';
}

function tablas(ag){
  var f = function(t){ return t ? new Date(t * 1000).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : '—'; };
  $('#inc-t-repos').innerHTML = '<tr><th>Repo</th><th>Commits</th><th>+</th><th>−</th><th>Neto</th><th>Último commit</th></tr>' + (ag.porRepo.map(function(r){ return '<tr><td><i style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:' + COLOR[r.repo] + '"></i>' + corto(r.repo) + '</td><td>' + nf(r.commits) + '</td><td>+' + nf(r.mas) + '</td><td>−' + nf(r.menos) + '</td><td>' + signo(r.mas - r.menos) + '</td><td>' + f(r.ultimo) + '</td></tr>'; }).join('') || '<tr><td colspan="6">Sin commits en la ventana</td></tr>');
  $('#inc-t-wi').innerHTML = '<tr><th>Ítem de trabajo</th><th>Commits</th><th>Neto</th><th>Último commit</th></tr>' + (ag.workItems.slice(0, 15).map(function(x){ return '<tr><td>' + String(x.id).replace(/[&<>]/g, '') + '</td><td>' + x.commits + '</td><td>' + signo(x.neto) + '</td><td>' + f(x.ultimo) + '</td></tr>'; }).join('') || '<tr><td colspan="4">Ningún commit cita ítems de trabajo</td></tr>');
  $('#inc-t-dias').innerHTML = '<tr><th>Día</th><th>Commits</th><th>+</th><th>−</th><th>Neto acumulado</th></tr>' + ag.porDia.slice().reverse().map(function(d){ return '<tr><td>' + diaSemana(d.dia) + ' ' + d.dia + '</td><td>' + d.commits + '</td><td>+' + nf(d.mas) + '</td><td>−' + nf(d.menos) + '</td><td>' + signo(d.acumulado) + '</td></tr>'; }).join('');
}

function pintar(){
  try { localStorage.setItem('panel.incremento', JSON.stringify(est)); } catch (e) {}
  raiz.querySelectorAll('[data-inc-dias]').forEach(function(b){ b.setAttribute('aria-pressed', String(Number(b.getAttribute('data-inc-dias')) === est.dias)); });
  raiz.querySelectorAll('[data-inc-quien]').forEach(function(b){ b.setAttribute('aria-pressed', String((b.getAttribute('data-inc-quien') === 'n') === est.soloNuestros)); });
  $('#inc-repo').value = est.repo;
  $('#inc-aviso').hidden = !(est.soloNuestros && !hayEquipo);
  var ag = agregar(M.commits, { hasta: M.generado, dias: est.dias, soloNuestros: est.soloNuestros, repo: est.repo || null, tzMin: M.tzMin });
  $('#inc-rango').textContent = ag.desde + ' → ' + ag.hasta + ' · ' + (est.soloNuestros ? 'el equipo' : 'todos los autores') + ' · ' + (est.repo ? corto(est.repo) : 'todos los repos');
  kpis(ag); acumulado(ag); lineas(ag); porRepo(ag); grilla(ag); tablas(ag);
}

$('#inc-repo').innerHTML = '<option value="">Todos los repos</option>' + REPOS.map(function(r){ return '<option value="' + r + '">' + corto(r) + '</option>'; }).join('');
if (est.repo && REPOS.indexOf(est.repo) < 0) est.repo = '';
raiz.addEventListener('click', function(e){ var b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-inc-dias')) est.dias = Number(b.getAttribute('data-inc-dias')); else if (b.hasAttribute('data-inc-quien')) est.soloNuestros = b.getAttribute('data-inc-quien') === 'n'; else return; pintar(); });
$('#inc-repo').addEventListener('change', function(e){ est.repo = e.target.value; pintar(); });
var tip = document.createElement('div'); tip.className = 'inc-tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip);
raiz.addEventListener('mousemove', function(e){ var t = e.target.closest && e.target.closest('[data-inc-tip]'); if (!t) { tip.style.display = 'none'; return; } tip.textContent = t.getAttribute('data-inc-tip'); tip.style.display = 'block'; var r = tip.getBoundingClientRect(), x = e.clientX + 14, y = e.clientY + 14; if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14; tip.style.left = x + 'px'; tip.style.top = y + 'px'; });
raiz.addEventListener('mouseleave', function(){ tip.style.display = 'none'; });
// oculta no tiene ancho: se dibuja al mostrarse la pestaña y al cambiar el tamaño de la ventana
var panel = raiz.closest('.pestana'); var dibujado = 0;
function siVisible(){ if (raiz.offsetParent !== null && raiz.clientWidth !== dibujado) { dibujado = raiz.clientWidth; pintar(); } }
if (panel && window.MutationObserver) new MutationObserver(siVisible).observe(panel, { attributes: true, attributeFilter: ['class'] });
var rz; addEventListener('resize', function(){ clearTimeout(rz); rz = setTimeout(function(){ dibujado = 0; siVisible(); }, 120); });
siVisible();
`;

const escaparJson = (o) => JSON.stringify(o).replace(/</g, "\\u003c");

/** El HTML de la pestaña. `inc` es lo de `leerIncremento`; sin datos, dice por qué y con qué comando. */
export function pestanaIncremento(inc) {
  if (!inc) return '<p class="vacio">El repo no declara de dónde leer el incremento (<code>panel.increment</code>).</p>';
  if (!inc.ok) return `<p class="vacio">${esc(inc.error)}</p>`;
  const generado = new Date(inc.generado * 1000).toISOString().replace("T", " ").slice(0, 16);
  const modelo = { generado: inc.generado, tzMin: inc.tzMin, repos: inc.repos, commits: inc.commits };
  return `<div class="inc" id="inc">
<p class="inc-sub">Commits de los repos de <code>panel.increment.repos</code> (sin merges, importaciones, gemelos de un rebase ni lo que excluye <code>panel.increment.exclude</code>) · leídos ${esc(generado)} UTC · <span id="inc-rango"></span>${inc.comando ? ` · refrescar: <code>${esc(inc.comando.join(" "))}</code>` : ""}</p>
<div class="inc-filtros" role="toolbar" aria-label="Filtros del incremento">
  <div><span class="inc-etq">Ventana</span><span class="inc-grupo">${[7, 14, 30, 90].map((d) => `<button type="button" data-inc-dias="${d}">${d} días</button>`).join("")}</span></div>
  <div><span class="inc-etq">Quién</span><span class="inc-grupo"><button type="button" data-inc-quien="n">El equipo</button><button type="button" data-inc-quien="t">Todos</button></span></div>
  <div><span class="inc-etq">Repo</span><select id="inc-repo" aria-label="Repo"></select></div>
</div>
<p id="inc-aviso" class="inc-card inc-aviso" hidden>Ningún commit se reconoce como del equipo: declará con qué correos o dominios commitea el equipo en <code>panel.increment.authors</code> o mirá «Todos».</p>
<section id="inc-kpis" class="inc-kpis" aria-label="Indicadores del incremento"></section>
<div class="inc-fila">
  <section class="inc-card"><h3>Incremento neto acumulado</h3><p class="inc-sub">Líneas agregadas menos quitadas, sumadas desde el inicio de la ventana</p><div id="inc-acum"></div></section>
  <section class="inc-card"><h3>Líneas por día</h3><div class="inc-ley"><span><i style="background:var(--mas)"></i>agregadas</span><span><i style="background:var(--menos)"></i>quitadas</span></div><div id="inc-lineas"></div></section>
</div>
<section class="inc-card"><h3>Commits por día y repo</h3><div id="inc-ley-repos" class="inc-ley"></div><div id="inc-repos"></div></section>
<section class="inc-card"><h3>Día × hora</h3><p class="inc-sub">Cada celda es una hora de un día (hora local de esta máquina)</p><div id="inc-grilla"></div><p class="inc-sub" id="inc-pie-grilla"></p></section>
<div class="inc-fila">
  <section class="inc-card"><h3>Por repo</h3><div class="inc-scroll"><table id="inc-t-repos"></table></div></section>
  <section class="inc-card"><h3>Ítems de trabajo con más commits</h3><div class="inc-scroll"><table id="inc-t-wi"></table></div></section>
</div>
<section class="inc-card"><details><summary>Tabla por día</summary><div class="inc-scroll"><table id="inc-t-dias"></table></div></details></section>
<script type="application/json" id="inc-modelo">${escaparJson(modelo)}</script>
<script>(function(agregar){${JS}})(${agregar.toString().replace(/^export\s+/, "")});</script>
</div>`;
}
