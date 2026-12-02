#!/usr/bin/env node
/**
 * EL INCREMENTO EN EL CÓDIGO, POR DÍAS Y POR HORAS.
 *
 * Lee la historia de git de los repos que declara `panel.increment.repos` y deja el caché que dibuja
 * la pestaña «Incremento» del panel (`panel.increment.file`; la forma la define
 * `scripts/panel/leer-incremento.mjs`). El panel lo relanza solo, desprendido, cuando el caché
 * envejece; a mano:
 *
 *   node scripts/increment.mjs                 refresca el caché e imprime el resumen de 7 días
 *   node scripts/increment.mjs --days 30       ventana de historia a leer (por defecto `days` o 120)
 *   node scripts/increment.mjs --json          sólo el resumen en JSON por stdout (no escribe)
 *
 * QUÉ REPOS. `repos` es una lista de rutas relativas a la raíz: `.` es este repo y `<dir>/*` es cada
 * subcarpeta de `<dir>` con su propio `.git` (un workspace de clones). Sin la clave, sólo `.`.
 *
 * QUÉ ES «DEL EQUIPO». En un repo compartido commitea gente de otros equipos, y el asunto no
 * distingue a nadie. Se decide por AUTOR sin versionar correos de nadie: es del equipo lo que casa
 * con `authors` (correos exactos o dominios que empiezan con `@`), la identidad git de cada repo en
 * ESTA máquina (`git config user.email`) y lo que agregue `HARNESS_INCREMENT_AUTHORS` (separado por
 * comas). La página deja ver además a todos, para comparar.
 *
 * QUÉ NO SALE DEL REPO. Por commit se guarda sólo repo, instante, si es del equipo, líneas, archivos
 * y las referencias a ítems de trabajo (`tracker.issuePattern`): ni correos ni asuntos. No cuentan
 * los merges, los commits raíz (importaciones), los gemelos de un rebase, los asuntos que casan con
 * `skipSubjects` (el squash de un PR que repite la rama) ni los archivos que casan con `exclude`
 * (lockfiles, compilado, terceros), que inflan el conteo sin ser incremento.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agregar } from "./panel/leer-incremento.mjs";
import { rutaDeEstado } from "../.claude/hooks/harness.mjs";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Archivos cuyas líneas no son incremento, en cualquier stack. Un repo agrega los suyos en `exclude`. */
export const EXCLUIDOS_POR_DEFECTO = [
  "(^|/)(package-lock\\.json|yarn\\.lock|pnpm-lock\\.yaml|packages\\.lock\\.json|Cargo\\.lock|poetry\\.lock|go\\.sum|composer\\.lock|Gemfile\\.lock)$",
  "(^|/)(dist|build|out|node_modules|bin|obj|target|coverage|vendor|third[_-]?party)/",
  "\\.min\\.(js|css)$",
  "\\.(map|snap)$",
];

/** El commit con que la forja completa un PR repitiendo los de la rama. Azure: `Merged PR <n>: …`. */
export const ASUNTOS_OMITIDOS_POR_DEFECTO = ["^Merged PR \\d+"];

const SEP_REG = "\x1e";
const SEP_CAMPO = "\x1f";
export const FORMATO_LOG = `${SEP_REG}%H${SEP_CAMPO}%P${SEP_CAMPO}%at${SEP_CAMPO}%ae${SEP_CAMPO}%s`;

/** `numstat` escribe los renombres como `a/{x => y}/b` o `x => y`: se cuenta el destino. */
function rutaDestino(ruta) {
  return ruta.replace(/\{[^{}]*? => ([^{}]*?)\}/g, "$1").replace(/^.* => /, "").replace(/\/\//g, "/");
}

/** Un regex del config que no compila no casa con nada: el panel no se cae por una clave mal escrita. */
function compilar(fuentes, flags = "") {
  return (fuentes ?? []).flatMap((f) => {
    try {
      return [new RegExp(f, flags)];
    } catch {
      return [];
    }
  });
}

/** ¿El correo es de alguien de los `propios` (correos exactos o dominios que empiezan con `@`)? */
export function esNuestro(correo, propios) {
  const c = String(correo || "").trim().toLowerCase();
  if (!c) return false;
  return propios.some((p) => {
    const q = String(p).trim().toLowerCase();
    if (!q) return false;
    return q.startsWith("@") ? c.endsWith(q) : c === q;
  });
}

/**
 * Las referencias a ítems de trabajo de un asunto, con el patrón del gestor (`tracker.issuePattern`).
 * El patrón suele abrir con un separador (`(^|[^A-Za-z0-9_])#[0-9]+`): se recorta, la referencia queda
 * como la escribe el equipo (`#12`, `AB#123`, `PROJ-7`).
 */
export function referenciasDe(asunto, patron) {
  if (!patron) return [];
  let re;
  try {
    re = new RegExp(patron, "g");
  } catch {
    return [];
  }
  const refs = new Set();
  for (const m of String(asunto).matchAll(re)) {
    const ref = m[0].replace(/^[^A-Za-z0-9#]+/, "").trim();
    if (ref) refs.add(ref);
  }
  return [...refs].sort();
}

/**
 * Convierte la salida de `git log --no-merges --numstat --format=FORMATO_LOG` en registros mínimos.
 * `opciones`: `propios` (quién es del equipo), `patron` (ítems de trabajo), `excluir` y `omitir`
 * (regex compilados). El correo NO se conserva.
 */
export function parsearLog(texto, repo, opciones = {}) {
  const { propios = [], patron = null, excluir = compilar(EXCLUIDOS_POR_DEFECTO), omitir = compilar(ASUNTOS_OMITIDOS_POR_DEFECTO) } = opciones;
  const commits = [];
  const vistos = new Set();
  for (const bloque of String(texto).split(SEP_REG)) {
    if (!bloque.trim()) continue;
    const [cabecera, ...lineas] = bloque.split("\n");
    const [hash, padres = "", at, correo, asunto = ""] = cabecera.split(SEP_CAMPO);
    if (!hash || !/^\d+$/.test(at || "") || omitir.some((re) => re.test(asunto))) continue;
    // un commit sin padre es una importación del repo entero, no trabajo
    if (!padres.trim()) continue;
    let mas = 0;
    let menos = 0;
    let archivos = 0;
    for (const l of lineas) {
      const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(l);
      if (!m || excluir.some((re) => re.test(rutaDestino(m[3])))) continue;
      archivos += 1;
      if (m[1] !== "-") mas += Number(m[1]);
      if (m[2] !== "-") menos += Number(m[2]);
    }
    // un rebase o un cherry-pick a otra rama cambia el hash pero conserva el instante de autor y el
    // diff: con `--all` saldría dos veces el mismo trabajo
    const gemelo = `${at}|${mas}|${menos}|${archivos}`;
    if (vistos.has(gemelo)) continue;
    vistos.add(gemelo);
    commits.push({ h: hash.slice(0, 10), r: repo, t: Number(at), n: esNuestro(correo, propios) ? 1 : 0, a: mas, d: menos, f: archivos, w: referenciasDe(asunto, patron) });
  }
  return commits;
}

/** `repos` del config → `[{ nombre, dir }]`. `.` es la raíz; `<dir>/*`, cada subcarpeta con `.git`. */
export function resolverRepos(raiz, declarados) {
  const lista = Array.isArray(declarados) && declarados.length ? declarados : ["."];
  const out = [];
  for (const d of lista) {
    const rel = String(d).replace(/\\/g, "/").replace(/\/+$/, "");
    if (rel.endsWith("/*")) {
      const base = path.join(raiz, rel.slice(0, -2));
      let hijos = [];
      try {
        hijos = fs.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
      } catch {
        /* la carpeta no está en esta máquina: no hay repos que leer */
      }
      for (const h of hijos) if (fs.existsSync(path.join(base, h, ".git"))) out.push({ nombre: h, dir: path.join(base, h) });
    } else {
      const dir = path.resolve(raiz, rel);
      if (fs.existsSync(path.join(dir, ".git"))) out.push({ nombre: rel === "." ? path.basename(raiz) : path.basename(dir), dir });
    }
  }
  return out;
}

function git(dir, args) {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 512 << 20, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
}

export function leerRepos(raiz, config, { dias = 120 } = {}) {
  const spec = config?.panel?.increment ?? {};
  const extra = (process.env.HARNESS_INCREMENT_AUTHORS ?? "").split(",");
  const opciones = {
    patron: config?.tracker?.issuePattern ?? null,
    excluir: compilar([...EXCLUIDOS_POR_DEFECTO, ...(spec.exclude ?? [])]),
    omitir: compilar(spec.skipSubjects ?? ASUNTOS_OMITIDOS_POR_DEFECTO),
  };
  const repos = [];
  const commits = [];
  for (const { nombre, dir } of resolverRepos(raiz, spec.repos)) {
    let propio = "";
    try {
      propio = git(dir, ["config", "user.email"]).trim();
    } catch {
      /* sin identidad local: quedan `authors` y la variable */
    }
    let log = "";
    try {
      log = git(dir, ["log", "--all", "--no-merges", `--since=${dias} days ago`, "--numstat", `--format=${FORMATO_LOG}`]);
    } catch {
      continue; // un repo ilegible no tumba a los demás; sale sin commits
    }
    const delRepo = parsearLog(log, nombre, { ...opciones, propios: [...(spec.authors ?? []), propio, ...extra].filter(Boolean) });
    commits.push(...delRepo);
    repos.push({ repo: nombre, commits: delRepo.length });
  }
  commits.sort((a, b) => a.t - b.t);
  return { repos, commits };
}

export function resumenTexto(ag, etiqueta) {
  const fmt = (n) => n.toLocaleString();
  const a = ag.actual;
  const b = ag.anterior;
  const delta = (x, y) => (y === 0 ? (x ? "nuevo" : "=") : `${x >= y ? "+" : ""}${Math.round(((x - y) / y) * 100)} %`);
  return [
    `Incremento · ${etiqueta} · ${ag.desde} → ${ag.hasta}`,
    `  commits ${fmt(a.commits)} (${delta(a.commits, b.commits)} vs. ventana anterior) · días activos ${a.diasActivos} · horas activas ${a.horasActivas}`,
    `  líneas +${fmt(a.mas)} −${fmt(a.menos)} · neto ${a.neto >= 0 ? "+" : ""}${fmt(a.neto)} · ítems de trabajo ${a.workItems}`,
    ...ag.porRepo.map((r) => `    ${r.repo.padEnd(38)} ${String(r.commits).padStart(4)} commits  +${fmt(r.mas)} −${fmt(r.menos)}`),
  ].join("\n");
}

function argumento(nombre) {
  const i = process.argv.indexOf(nombre);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

function main() {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(path.join(RAIZ, ".claude", "harness.config.json"), "utf8"));
  } catch (e) {
    console.error(`increment: no pude leer .claude/harness.config.json (${e.message})`);
    process.exit(1);
  }
  const spec = config.panel?.increment;
  const dias = Number(argumento("--days") ?? spec?.days ?? 120);
  const { repos, commits } = leerRepos(RAIZ, config, { dias });
  const tzMin = -new Date().getTimezoneOffset();
  const generado = Math.floor(Date.now() / 1000);
  const hayEquipo = commits.some((c) => c.n === 1);
  const semana = agregar(commits, { hasta: generado, dias: 7, soloNuestros: hayEquipo, tzMin });
  if (process.argv.includes("--json")) {
    process.stdout.write(`${JSON.stringify(semana, null, 2)}\n`);
    return;
  }
  if (!spec?.file) {
    console.error("increment: el config no declara `panel.increment.file`: no hay dónde dejar el caché del panel (docs/panel.md).");
    process.exit(1);
  }
  // A un temporal y se renombra: el panel, que puede estar leyendo, nunca ve medio archivo.
  const destino = rutaDeEstado(spec.file);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const temporal = `${destino}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify({ generado, tzMin, ventanaDias: dias, repos, commits }));
  fs.renameSync(temporal, destino);
  console.log(resumenTexto(semana, `${hayEquipo ? "el equipo" : "todos los autores"}, últimos 7 días`));
  console.log(`\n  ${commits.length} commits leídos de ${repos.length} repo(s) (${dias} días)`);
  if (commits.length && !hayEquipo) {
    console.log("  ⚠ ningún commit se reconoce como del equipo: declará sus correos o dominios en `panel.increment.authors`,");
    console.log("    en `HARNESS_INCREMENT_AUTHORS`, o configurá `git config user.email` en cada repo.");
  }
  console.log(`  caché: ${spec.file} → pestaña «Incremento» del panel`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
