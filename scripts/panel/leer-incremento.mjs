/**
 * El INCREMENTO del código para el panel: cómo avanzó, por días y por horas.
 *
 * El panel no sabe qué repos son el producto ni quién es «el equipo»: lo declara el repo en
 * `panel.increment` y lo lee `scripts/increment.mjs`, que deja un caché JSON en `panel.increment.file`
 * con esta forma, un registro mínimo por commit:
 *
 *   { generado: <epoch s>, tzMin: <desfase local en minutos>, repos: [{ repo, commits }],
 *     commits: [{ h, r: repo, t: <epoch s>, n: 1 si es del equipo, a: +líneas, d: −líneas,
 *                 f: archivos, w: [referencias a ítems de trabajo, como las escribe el gestor] }] }
 *
 * Igual que la bandeja: leer la historia tarda, así que el panel muestra el caché que hay con su hora
 * y, si envejeció más de `maxAgeMinutes`, lanza el comando DESPRENDIDO. El panel nunca espera.
 *
 * Nació en un repo portado (un workspace con varios clones de un cliente), donde «¿cuánto avanzó el
 * producto esta semana, y cuándo trabajamos?» no tenía dónde contestarse: el gate dice si está sano,
 * el gestor si se cerró, y ninguno de los dos muestra el incremento en el código.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { refrescarDesprendido } from "./leer-resumen.mjs";

/**
 * Dónde vive un archivo declarado como `.git/<algo>` desde `raiz`: en un worktree, `.git` es un
 * ARCHIVO con `gitdir: <ruta>`. Es la misma regla que `rutaDeEstado` de los hooks, pero relativa a
 * la raíz que recibe el panel (que no siempre es la del repo que lo trae: el self-test usa otra).
 */
export function rutaEnRaiz(raiz, rel) {
  const norm = String(rel).split("\\").join("/");
  const abs = path.resolve(raiz, rel);
  if (!norm.startsWith(".git/")) return abs;
  try {
    const punto = path.join(raiz, ".git");
    if (!statSync(punto).isFile()) return abs;
    const gitdir = readFileSync(punto, "utf8").match(/^gitdir:\s*(.+)$/m)?.[1]?.trim();
    return gitdir ? path.join(path.resolve(raiz, gitdir), norm.slice(".git/".length)) : abs;
  } catch {
    return abs;
  }
}

export function leerIncremento(raiz, spec, ahora = new Date(), lanzar = refrescarDesprendido) {
  if (!spec) return null;
  const ruta = rutaEnRaiz(raiz, spec.file);
  let datos = null;
  try {
    datos = JSON.parse(readFileSync(ruta, "utf8"));
  } catch {
    datos = null;
  }
  const edadMin = existsSync(ruta) ? (ahora.getTime() - statSync(ruta).mtimeMs) / 60000 : Infinity;
  if (spec.command && edadMin > spec.maxAgeMinutes) lanzar(raiz, spec.command);
  if (!datos || !Array.isArray(datos.commits)) {
    return { ok: false, error: existsSync(ruta) ? `${spec.file} no tiene la forma esperada` : `todavía no hay datos: se está leyendo la historia (\`${(spec.command ?? []).join(" ")}\`)` };
  }
  return { ok: true, generado: datos.generado ?? Math.floor(ahora.getTime() / 1000), tzMin: datos.tzMin ?? 0, repos: datos.repos ?? [], commits: datos.commits, comando: spec.command };
}

/**
 * LA agregación: la misma función corre en node (resumen de consola y self-test) y en la página
 * (filtros de la pestaña). Por eso no cierra sobre nada del módulo: todo entra por parámetro, y la
 * página la recibe con `Function.prototype.toString`.
 *
 * `opciones`: `hasta` (epoch s, por defecto ahora), `dias` (largo de la ventana), `soloNuestros`,
 * `repo` (null = todos), `tzMin` (desfase en minutos respecto de UTC; Bogotá = -300).
 * Devuelve indicadores, series por día, la grilla día × hora, el corte por repo, los ítems de trabajo
 * y los mismos indicadores para la ventana anterior del mismo largo (para el delta).
 */
export function agregar(commits, opciones) {
  const o = opciones || {};
  const DIA = 86400;
  const tz = (o.tzMin || 0) * 60;
  const ahora = o.hasta || Math.floor(Date.now() / 1000);
  const diaLocal = (t) => Math.floor((t + tz) / DIA);
  const fin = diaLocal(ahora - 1) + 1; // día local siguiente al último incluido
  const dias = Math.max(1, o.dias || 30);
  const ini = fin - dias;
  const iso = (d) => new Date(d * DIA * 1000).toISOString().slice(0, 10);
  const pasa = (c) => (!o.soloNuestros || c.n === 1) && (!o.repo || c.r === o.repo);
  const filtrados = commits.filter(pasa);

  function indicadores(desde, hasta) {
    const k = { commits: 0, mas: 0, menos: 0, neto: 0, archivos: 0, workItems: 0, diasActivos: 0, horasActivas: 0 };
    const wi = new Set();
    const ds = new Set();
    const hs = new Set();
    for (const c of filtrados) {
      const d = diaLocal(c.t);
      if (d < desde || d >= hasta) continue;
      k.commits += 1;
      k.mas += c.a;
      k.menos += c.d;
      k.archivos += c.f;
      for (const w of c.w) wi.add(w);
      ds.add(d);
      hs.add(Math.floor((c.t + tz) / 3600));
    }
    k.neto = k.mas - k.menos;
    k.workItems = wi.size;
    k.diasActivos = ds.size;
    k.horasActivas = hs.size;
    return k;
  }

  const porDia = [];
  const grilla = [];
  for (let d = ini; d < fin; d += 1) {
    porDia.push({ dia: iso(d), commits: 0, mas: 0, menos: 0, porRepo: {} });
    grilla.push(new Array(24).fill(0));
  }
  const porRepo = {};
  const porWi = {};
  for (const c of filtrados) {
    const d = diaLocal(c.t);
    if (d < ini || d >= fin) continue;
    const fila = porDia[d - ini];
    fila.commits += 1;
    fila.mas += c.a;
    fila.menos += c.d;
    fila.porRepo[c.r] = (fila.porRepo[c.r] || 0) + 1;
    const hora = Math.floor((((c.t + tz) % DIA) + DIA) % DIA / 3600);
    grilla[d - ini][hora] += 1;
    const pr = porRepo[c.r] || (porRepo[c.r] = { repo: c.r, commits: 0, mas: 0, menos: 0, ultimo: 0 });
    pr.commits += 1;
    pr.mas += c.a;
    pr.menos += c.d;
    if (c.t > pr.ultimo) pr.ultimo = c.t;
    for (const w of c.w) {
      const x = porWi[w] || (porWi[w] = { id: w, commits: 0, neto: 0, ultimo: 0 });
      x.commits += 1;
      x.neto += c.a - c.d;
      if (c.t > x.ultimo) x.ultimo = c.t;
    }
  }
  let acumulado = 0;
  for (const f of porDia) {
    acumulado += f.mas - f.menos;
    f.acumulado = acumulado;
  }
  const porHora = new Array(24).fill(0);
  for (const fila of grilla) fila.forEach((v, h) => (porHora[h] += v));
  return {
    desde: iso(ini),
    hasta: iso(fin - 1),
    actual: indicadores(ini, fin),
    anterior: indicadores(ini - dias, ini),
    porDia,
    grilla,
    porHora,
    porRepo: Object.values(porRepo).sort((a, b) => b.commits - a.commits),
    workItems: Object.values(porWi).sort((a, b) => b.commits - a.commits || b.ultimo - a.ultimo),
  };
}
