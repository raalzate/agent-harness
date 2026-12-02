#!/usr/bin/env node
/**
 * Lint de convenciones del repo — sin dependencias, agnóstico de lenguaje.
 *
 * No reemplaza al linter de tu stack (ESLint, ruff, golangci-lint): verifica las reglas
 * del PROYECTO que ninguna config estándar cubre, y las verifica con UN COMANDO QUE FALLA.
 * Una regla en markdown sin esto es una sugerencia.
 *
 *   node scripts/repo-lint.mjs                          # todo el repo (señal del gate)
 *   node scripts/repo-lint.mjs --file <ruta>            # sólo ese archivo (hook PostToolUse)
 *   node scripts/repo-lint.mjs --file <ruta> --stdin    # contenido por stdin; la ruta sólo elige reglas
 *   node scripts/repo-lint.mjs --rules                  # qué reglas están activas y de dónde salen
 *
 * TODAS las reglas salen de `.claude/harness.config.json`. Agregar una regla al proyecto
 * es editar JSON; agregar una CLASE de regla nueva es tocar este archivo (y su caso en el
 * self-test, o el freno es decorativo).
 *
 * Clases de regla:
 *   PUREZA       una capa no importa lo que no le corresponde       config → purity[]
 *   DEPS         dependencias que el proyecto decidió no tener      config → forbiddenDeps
 *   ONLY         un `.only(` olvidado apaga la suite en silencio    config → tests
 *   FUENTEUNICA  un registro es la única fuente de esos literales   config → singleSource[]
 *   INVARIANTE   un archivo conserva/prohíbe líneas concretas       config → invariants[]
 *   PATRON       texto prohibido en un ámbito, con su motivo        config → patterns[]
 *   INCIDENTE    todo gotcha declara su MECANISMO                   config → incidents
 *   PERFIL       un perfil de stack no lleva reglas de otro repo    config → profiles
 *   COHERENCIA   lo que una guía recomienda, ningún freno lo veda  config → coherence
 *   PORTABLE     toda ruta se puede clonar en Windows/macOS/Linux   config → portablePaths
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
// La lista de extensiones «esto es código» es UNA y vive con los hooks: tener una copia acá
// es tener dos verdades, y ya divergieron (un `.pyi` ensuciaba el gate y el barrido no lo leía).
// `firstMatch` es el MISMO evaluador que usa `bash-guard`: COHERENCIA pregunta «¿lo bloquearía
// el hook?», y contestarlo con otra implementación es la divergencia que la regla quiere evitar.
import { codeExtensions, depsMatcher, importSyntax, firstMatch } from "../.claude/hooks/harness.mjs";

const REPO_ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

// `--config <ruta>`: probar una variante del config sin escribir en el árbol de fuentes (P7).
// Lo usa el self-test para los cebos que no se pueden derivar del config real (un directorio
// de perfiles vacío, una clave obligatoria ausente).
const configFlagIndex = process.argv.indexOf("--config");
const CONFIG_PATH =
  configFlagIndex !== -1 && process.argv[configFlagIndex + 1]
    ? path.resolve(process.argv[configFlagIndex + 1])
    : path.join(REPO_ROOT, ".claude", "harness.config.json");

let config;
try {
  config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
} catch (e) {
  console.error(`repo-lint: no pude leer ${path.relative(REPO_ROOT, CONFIG_PATH)} — ${e.message}`);
  process.exit(1);
}

const problems = [];
const fail = (file, line, rule, message) => problems.push({ file, line, rule, message });

const rel = (abs) => path.relative(REPO_ROOT, abs).split(path.sep).join("/");
const read = (relPath) => fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
const lineOf = (content, index) => content.slice(0, index).split("\n").length;

/**
 * Qué archivos barre el lint. Sale de `lint.sourceExtensions`, y si no está, del MISMO
 * superconjunto agnóstico que usa `post-edit-check` para decidir qué ensucia el gate.
 *
 * Son dos preguntas distintas —qué ensucia el gate vs. qué archivos llevan reglas— y por eso
 * son dos claves; lo que no puede haber es dos DEFAULTS, que es cómo se produjo la divergencia.
 */
const SOURCE_EXTENSIONS = codeExtensions(config.lint?.sourceExtensions);
const esFuente = (nombre) => SOURCE_EXTENSIONS.some((ext) => nombre.toLowerCase().endsWith(ext.toLowerCase()));

/** Compila un regex del config sin reventar el turno del agente si está mal escrito. */
function re(pattern, flags = "") {
  try {
    return new RegExp(pattern, flags);
  } catch (e) {
    fail(".claude/harness.config.json", 0, "CONFIG", `regex inválido \`${pattern}\`: ${e.message}`);
    return null;
  }
}

/** Archivos fuente versionables del repo (sin derivados ni dependencias). */
function sourceFiles() {
  const skip = new Set([...(config.docs?.ignore ?? []), "node_modules", ".git"]);
  const out = [];
  // Una carpeta con su propio `.git` (archivo en un worktree, carpeta en un clon) es OTRO checkout: no
  // es fuente de este repo. Que git la ignore no la esconde de este barrido, que es por disco.
  const esOtroCheckout = (dir) => fs.existsSync(path.join(dir, ".git"));
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!esOtroCheckout(abs)) walk(abs);
      } else if (esFuente(entry.name)) out.push(rel(abs));
    }
  };
  walk(REPO_ROOT);
  return out;
}

const underDir = (relPath, dir) => relPath === dir || relPath.startsWith(dir.endsWith("/") ? dir : `${dir}/`);

// ── Reglas por archivo ───────────────────────────────────────────────────────

/**
 * PUREZA — una capa no importa lo que no le corresponde.
 *
 * Es la regla de mayor retorno del arnés: mantiene una capa de lógica pura,
 * testeable y estable mientras el resto del proyecto cambia de framework.
 */
function checkPurity(relPath, content) {
  for (const layer of config.purity ?? []) {
    if (!layer.dir || !underDir(relPath, layer.dir)) continue;
    if ((layer.except ?? []).includes(relPath)) continue;
    const sintaxis = importSyntax(layer.importSyntax ?? config.purityImportSyntax);
    for (const mod of layer.forbiddenImports ?? []) {
      const pattern = new RegExp(
        sintaxis.map((t) => `(?:${t.split("{mod}").join(escape(mod))})`).join("|"),
        "m",
      );
      const hit = pattern.exec(content);
      if (hit) {
        fail(
          relPath,
          lineOf(content, hit.index),
          "PUREZA",
          `\`${layer.dir}\` no importa \`${mod}\`. ${layer.reason ?? ""}`.trim(),
        );
      }
    }
  }
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** ONLY — un `.only(` olvidado apaga la suite entera y el gate sale verde. */
function checkOnly(relPath, content) {
  const t = config.tests;
  if (!t?.onlyPattern || !t?.filePattern) return;
  const isTest = re(t.filePattern);
  if (!isTest || !isTest.test(relPath)) return;
  const only = re(t.onlyPattern, "g");
  if (!only) return;
  for (const hit of content.matchAll(only)) {
    fail(
      relPath,
      lineOf(content, hit.index),
      "ONLY",
      "`.only(` apaga el resto de la suite en silencio y el gate sale verde igual. Borralo antes de commitear.",
    );
  }
}

/** FUENTEUNICA — un registro es la única fuente de verdad de esos literales. */
function checkSingleSource(relPath, content) {
  for (const rule of config.singleSource ?? []) {
    const scope = re(rule.appliesTo ?? "");
    if (!scope || !scope.test(relPath)) continue;
    if (relPath === rule.source) continue;
    if ((rule.allow ?? []).includes(relPath)) continue;

    const literals = rule.literals ?? literalsFromSource(rule);
    for (const literal of literals) {
      const hit = new RegExp(`['"\`]${escape(literal)}['"\`]`).exec(content);
      if (hit) {
        fail(
          relPath,
          lineOf(content, hit.index),
          rule.id ?? "FUENTEUNICA",
          `el literal \`${literal}\` sale de \`${rule.source}\`, no se cablea acá. ${rule.reason ?? ""}`.trim(),
        );
        break; // un hallazgo por archivo y por regla: el mensaje ya dice qué hacer
      }
    }
  }
}

/** Literales extraídos del archivo fuente con `extract` (grupo 1 del regex). */
function literalsFromSource(rule) {
  if (!rule.extract || !rule.source) return [];
  try {
    const src = read(rule.source);
    const pattern = re(rule.extract, "g");
    if (!pattern) return [];
    return [...new Set([...src.matchAll(pattern)].map((m) => m[1] ?? m[0]))];
  } catch {
    fail(".claude/harness.config.json", 0, "CONFIG", `singleSource.source no existe: \`${rule.source}\``);
    return [];
  }
}

/** PATRON — texto prohibido en un ámbito, con su motivo. La clase más usada al portar. */
function checkPatterns(relPath, content) {
  for (const rule of config.patterns ?? []) {
    const scope = re(rule.appliesTo ?? "");
    if (!scope || !scope.test(relPath)) continue;
    if ((rule.allow ?? []).includes(relPath)) continue;
    const pattern = re(rule.pattern, "g");
    if (!pattern) continue;
    for (const hit of content.matchAll(pattern)) {
      fail(relPath, lineOf(content, hit.index), rule.id ?? "PATRON", rule.message ?? `patrón prohibido: ${rule.pattern}`);
    }
  }
}

function checkFile(relPath, contenidoDado = null) {
  let content = contenidoDado;
  if (content === null) {
    try {
      content = read(relPath);
    } catch {
      return; // el archivo desapareció entre el listado y la lectura: no es un hallazgo
    }
  }
  checkPurity(relPath, content);
  checkOnly(relPath, content);
  checkSingleSource(relPath, content);
  checkPatterns(relPath, content);
}

// ── Reglas globales ──────────────────────────────────────────────────────────

/**
 * DEPS — dependencias que el proyecto decidió no tener (con su motivo).
 *
 * `forbiddenDeps.matcher` es una plantilla con `{pkg}`: el default (en `harness.mjs`, con los
 * otros defaults agnósticos) sólo entiende manifiestos clave-valor, así que un `.csproj`
 * (`<PackageReference Include="X"/>`), un `pom.xml` o un `build.gradle` necesitan el suyo.
 * Sin `matcher`, la regla salía verde con la dependencia prohibida presente.
 */

function checkDeps(contenidoDado = null) {
  const spec = config.forbiddenDeps;
  if (!spec?.manifest || !(spec.packages ?? []).length) return;
  let manifest = contenidoDado;
  if (manifest === null) {
    try {
      manifest = read(spec.manifest);
    } catch {
      return; // sin manifiesto (proyecto de otro stack): la regla no aplica
    }
  }
  const matcher = depsMatcher(spec.matcher);
  for (const pkg of spec.packages) {
    const hit = new RegExp(matcher.split("{pkg}").join(escape(pkg)), "m").exec(manifest);
    if (hit) {
      fail(
        spec.manifest,
        lineOf(manifest, hit.index),
        "DEPS",
        `\`${pkg}\` está prohibida en este proyecto. ${spec.reason ?? ""}`.trim(),
      );
    }
  }
}

/** INVARIANTE — un archivo conserva las líneas que lo hacen funcionar y no las que lo rompen. */
function checkInvariants() {
  for (const inv of config.invariants ?? []) {
    let content;
    try {
      content = read(inv.file);
    } catch {
      fail(inv.file, 0, "INVARIANTE", `el archivo del invariante no existe. ${inv.reason ?? ""}`.trim());
      continue;
    }
    for (const needle of inv.required ?? []) {
      if (!content.includes(needle)) {
        fail(inv.file, 0, "INVARIANTE", `falta \`${needle}\`. ${inv.reason ?? ""}`.trim());
      }
    }
    for (const needle of inv.forbidden ?? []) {
      const i = content.indexOf(needle);
      if (i !== -1) {
        fail(inv.file, lineOf(content, i), "INVARIANTE", `\`${needle}\` no puede estar acá. ${inv.reason ?? ""}`.trim());
      }
    }
  }
}

/**
 * PORTABLE — every tracked path can be checked out on Windows, macOS and Linux.
 *
 * A file named `CON.md`, `aux`, `nota?.md` or `a.` is legal on Linux and macOS and makes the
 * checkout FAIL on Windows; a path past MAX_PATH (260, counting the clone folder) fails there too;
 * two paths that differ only in case collide on the default macOS and Windows filesystems, and one
 * of them silently disappears. None of that shows on the machine that created the file. Generic:
 * these are filesystem facts, not a stack's. `portablePaths.maxLength` leaves room for the clone
 * folder (default 200).
 */
const RESERVADO_WINDOWS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.[^/]*)?$/i;
const CARACTER_INVALIDO = /[<>:"|?*\u0000-\u001f\\]/;
function checkPortablePath(relPath) {
  const spec = config.portablePaths;
  if (!spec) return;
  const max = Number.isInteger(spec.maxLength) ? spec.maxLength : 200;
  for (const seg of relPath.split("/")) {
    if (RESERVADO_WINDOWS.test(seg)) fail(relPath, 0, "PORTABLE", `«${seg}» es un nombre reservado de Windows: el checkout falla ahí. Renombralo.`);
    else if (CARACTER_INVALIDO.test(seg)) fail(relPath, 0, "PORTABLE", `«${seg}» tiene un carácter que Windows no admite en un nombre (< > : " | ? * \\ o de control).`);
    else if (/[. ]$/.test(seg)) fail(relPath, 0, "PORTABLE", `«${seg}» termina en punto o espacio: Windows lo recorta y el archivo no se puede abrir.`);
  }
  if (relPath.length > max) fail(relPath, 0, "PORTABLE", `ruta de ${relPath.length} caracteres (máximo ${max}, \`portablePaths.maxLength\`): con la carpeta del clon pasa MAX_PATH (260) en Windows.`);
}
function checkPortablePaths() {
  if (!config.portablePaths) return;
  const r = spawnSync("git", ["ls-files", "-z"], { cwd: REPO_ROOT, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return; // without git there is no list of tracked paths: nothing to measure
  const rutas = r.stdout.split("\0").filter(Boolean);
  const vistas = new Map();
  for (const p of rutas) {
    checkPortablePath(p);
    const clave = p.toLowerCase();
    if (vistas.has(clave)) fail(p, 0, "PORTABLE", `choca con «${vistas.get(clave)}»: sólo difieren en mayúsculas, y en macOS y Windows uno pisa al otro.`);
    else vistas.set(clave, p);
  }
}

/**
 * INCIDENTE — todo gotcha declara su MECANISMO.
 *
 * Lo que una máquina puede verificar del principio «cada incidente deja infraestructura»
 * es que el registro no se degrade a anécdota: qué se vio, por qué pasó, qué regla queda
 * y —lo que importa— qué comando falla si alguien lo repite. Un gotcha sin `Mecanismo:`
 * es prosa que se va a volver a pagar.
 */
function checkIncidents(contenidoDado = null) {
  const spec = config.incidents;
  if (!spec?.file) return;
  let content = contenidoDado;
  if (content === null) {
    try {
      content = read(spec.file);
    } catch {
      fail(spec.file, 0, "INCIDENTE", "falta el registro de incidentes que declara el config.");
      return;
    }
  }
  const heading = spec.heading ?? "### GOTCHA";
  const lines = content.split("\n");
  const starts = [];
  lines.forEach((l, i) => l.startsWith(heading) && starts.push(i));
  if (!starts.length) return;

  starts.forEach((start, idx) => {
    const end = idx + 1 < starts.length ? starts[idx + 1] : lines.length;
    const block = lines.slice(start, end).join("\n");
    const title = lines[start].slice(heading.length).replace(/^[:\s]+/, "").trim() || "(sin título)";
    for (const required of spec.requiredLines ?? []) {
      if (!block.includes(required)) {
        fail(
          spec.file,
          start + 1,
          "INCIDENTE",
          `el gotcha «${title}» no declara \`${required}\`. Formato fijo: ${(spec.requiredLines ?? []).join(" · ")}.`,
        );
      }
    }
  });
}

/**
 * PERFIL — un perfil de stack lleva HECHOS del lenguaje, nunca reglas de un equipo.
 *
 * Es el freno que mantiene honesto el portado. Un perfil describe la FORMA de un stack
 * (qué extensión es código, cómo se escribe un import, dónde vive el manifiesto); las
 * reglas concretas describen los incidentes de UN repo y en otro son ruido bien
 * intencionado que gasta contexto del agente (P14). Sin esta regla, el primer apuro mete
 * `patterns` y `gate.signals` adentro del perfil y el arnés empieza a viajar con las
 * cicatrices de otro.
 */
const atPath = (obj, ruta) => ruta.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);

function checkProfiles(relPathDado = null, contenidoDado = null) {
  const spec = config.profiles;
  if (!spec?.dir) return;

  let archivos;
  if (relPathDado) archivos = [relPathDado];
  else {
    try {
      archivos = fs
        .readdirSync(path.join(REPO_ROOT, spec.dir))
        .filter((f) => f.endsWith(".json"))
        .map((f) => `${spec.dir}/${f}`);
    } catch {
      fail(spec.dir, 0, "PERFIL", "el directorio de perfiles que declara el config no existe.");
      return;
    }
    if (!archivos.length) fail(spec.dir, 0, "PERFIL", "no hay ningún perfil de stack: `profiles.dir` está vacío.");
  }

  for (const relPath of archivos) {
    let perfil;
    const raw = relPath === relPathDado && contenidoDado !== null ? contenidoDado : null;
    try {
      perfil = JSON.parse(raw ?? read(relPath));
    } catch (e) {
      fail(relPath, 0, "PERFIL", `no es JSON válido: ${e.message}`);
      continue;
    }
    for (const clave of spec.forbiddenKeys ?? []) {
      const valor = atPath(perfil, clave);
      if (valor !== undefined && !(Array.isArray(valor) && !valor.length)) {
        fail(relPath, 0, "PERFIL", `un perfil de stack no lleva \`${clave}\`. ${spec.reason ?? ""}`.trim());
      }
    }
    for (const clave of spec.requiredKeys ?? []) {
      const valor = atPath(perfil, clave);
      if (valor === undefined || (Array.isArray(valor) && !valor.length)) {
        fail(relPath, 0, "PERFIL", `falta \`${clave}\`: un perfil sin eso no aporta nada al instalador.`);
      }
    }
  }
}

/**
 * COHERENCIA — lo que una guía le recomienda al agente, ningún freno se lo prohíbe.
 *
 * Una guía (`CLAUDE.md`, un comando, un `reason`) y un freno (`bash.deny`) se escriben en
 * momentos distintos y nadie los mira juntos. Cuando chocan, el agente queda en un bucle:
 * hace lo que le dijeron, el hook lo frena, reintenta. Es la pregunta abierta del marco de
 * guías y sensores —¿cómo se mantienen coherentes cuando el sistema crece?— contestada con
 * un comando.
 *
 * Qué cuenta como «recomendado», sin adivinar intención:
 *   - en los archivos de `coherence.guides`, cada línea de un bloque de shell (```bash);
 *   - en el config, cada comando citado entre backticks en `reason`/`message`. Un comando
 *     que la PROPIA regla de `bash.deny` caza es la ofensa que ese motivo describe, no una
 *     recomendación; cualquier otro es la salida que se le ofrece al agente, y tiene que pasar.
 * `commandPattern` decide qué forma tiene un comando en ESTE repo: sin él, la regla no corre.
 */
const COHERENCIA = config.coherence ?? null;
const reComando = COHERENCIA?.commandPattern ? re(COHERENCIA.commandPattern) : null;
const esGuia = (relPath) =>
  relPath.endsWith(".md") && (COHERENCIA?.guides ?? []).some((g) => underDir(relPath, g.replace(/\/$/, "")));

function denegar(relPath, line, comando) {
  const hit = firstMatch(config.bash?.deny, comando);
  if (!hit) return;
  fail(
    relPath,
    line,
    "COHERENCIA",
    `se le recomienda al agente \`${comando}\` y \`bash.deny\` lo bloquea (${hit.reason ?? hit.pattern}). ` +
      `${COHERENCIA.reason ?? ""} Corregí la guía o la regla: las dos no pueden tener razón.`.trim(),
  );
}

function checkCoherenceGuide(relPath, content) {
  if (!reComando || !esGuia(relPath)) return;
  const shells = COHERENCIA.shellFences ?? ["bash", "sh", "shell", "console"];
  let enBloque = false;
  content.split("\n").forEach((linea, i) => {
    const valla = /^\s*```\s*([\w-]*)/.exec(linea);
    if (valla) {
      enBloque = !enBloque && shells.includes(valla[1].toLowerCase());
      return;
    }
    if (!enBloque) return;
    // `$ ` de prompt al principio y el comentario de cola no son parte del comando.
    const comando = linea.replace(/^\s*\$\s+/, "").replace(/\s+#\s.*$/, "").trim();
    if (comando && !comando.startsWith("#") && reComando.test(comando)) denegar(relPath, i + 1, comando);
  });
}

function checkCoherenceConfig(contenidoDado = null) {
  if (!reComando) return;
  const raw = contenidoDado ?? fs.readFileSync(CONFIG_PATH, "utf8");
  let cfg;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return; // un config que no parsea ya lo reporta el self-test; acá no se inventa otro hallazgo
  }
  const claves = new Set(COHERENCIA.configKeys ?? ["reason", "message"]);
  const origen = contenidoDado === null ? rel(CONFIG_PATH) : ".claude/harness.config.json";
  const visitar = (nodo) => {
    if (Array.isArray(nodo)) return nodo.forEach(visitar);
    if (!nodo || typeof nodo !== "object") return;
    for (const [k, v] of Object.entries(nodo)) {
      if (claves.has(k) && typeof v === "string") {
        for (const [, comando] of v.matchAll(/`([^`]+)`/g)) {
          if (!reComando.test(comando)) continue;
          if (nodo.pattern && firstMatch([nodo], comando)) continue; // la ofensa citada por su propia regla
          const i = raw.indexOf(comando);
          denegar(origen, i === -1 ? 0 : lineOf(raw, i), comando);
        }
      } else visitar(v);
    }
  };
  visitar(cfg);
}

/** Los archivos de guía, para el barrido del repo entero. */
function guideFiles() {
  const out = [];
  const walk = (relPath) => {
    const abs = path.join(REPO_ROOT, relPath);
    let st;
    try {
      st = fs.statSync(abs);
    } catch {
      fail(".claude/harness.config.json", 0, "COHERENCIA", `\`coherence.guides\` apunta a \`${relPath}\`, que no existe.`);
      return;
    }
    if (st.isDirectory()) for (const e of fs.readdirSync(abs)) walk(`${relPath}/${e}`);
    else if (relPath.endsWith(".md")) out.push(relPath);
  };
  for (const g of COHERENCIA?.guides ?? []) walk(g.replace(/\/$/, ""));
  return out;
}

// ── Ejecución ────────────────────────────────────────────────────────────────

if (process.argv.includes("--rules")) {
  const filas = [
    ["PUREZA", `${(config.purity ?? []).length} capa(s)`, (config.purity ?? []).map((p) => p.dir).join(", ")],
    ["DEPS", `${(config.forbiddenDeps?.packages ?? []).length} paquete(s)`, config.forbiddenDeps?.manifest ?? "—"],
    ["ONLY", config.tests?.onlyPattern ? "activa" : "inactiva", config.tests?.filePattern ?? "—"],
    ["FUENTEUNICA", `${(config.singleSource ?? []).length} registro(s)`, (config.singleSource ?? []).map((r) => r.source).join(", ")],
    ["INVARIANTE", `${(config.invariants ?? []).length} archivo(s)`, (config.invariants ?? []).map((r) => r.file).join(", ")],
    ["PATRON", `${(config.patterns ?? []).length} patrón(es)`, (config.patterns ?? []).map((r) => r.id).join(", ")],
    ["INCIDENTE", config.incidents?.file ? "activa" : "inactiva", config.incidents?.file ?? "—"],
    ["PERFIL", config.profiles?.dir ? "activa" : "inactiva", config.profiles?.dir ?? "—"],
    ["PORTABLE", config.portablePaths ? "activa" : "inactiva", config.portablePaths ? `nombres reservados · caracteres · ≤ ${config.portablePaths.maxLength ?? 200} · mayúsculas` : "—"],
    ["COHERENCIA", reComando ? `${(COHERENCIA.guides ?? []).length} guía(s)` : "inactiva", reComando ? `${(COHERENCIA.guides ?? []).join(", ")} + reason/message del config` : "—"],
  ];
  console.log("Reglas activas (todas salen de .claude/harness.config.json):\n");
  for (const [regla, estado, detalle] of filas) console.log(`  ${regla.padEnd(12)} ${estado.padEnd(16)} ${detalle}`);
  process.exit(0);
}

const fileFlagIndex = process.argv.indexOf("--file");
const single = fileFlagIndex !== -1 ? process.argv[fileFlagIndex + 1] : null;

// `--stdin`: el contenido llega por la entrada estándar y la ruta sólo elige las reglas.
// Así el self-test prueba los frenos SIN escribir archivos temporales dentro del árbol
// de fuentes (un watcher vivo los ve aparecer y desaparecer, y el build muere con ENOENT).
const desdeStdin = process.argv.includes("--stdin");
const contenidoStdin = desdeStdin ? fs.readFileSync(0, "utf8") : null;

if (single) {
  const relPath = single.split(path.sep).join("/");
  const enPerfiles = config.profiles?.dir && underDir(relPath, config.profiles.dir) && relPath.endsWith(".json");
  if (relPath === config.incidents?.file) checkIncidents(contenidoStdin);
  else if (relPath === config.forbiddenDeps?.manifest) checkDeps(contenidoStdin);
  else if (enPerfiles) checkProfiles(relPath, contenidoStdin);
  else if (relPath === ".claude/harness.config.json" || relPath === rel(CONFIG_PATH)) checkCoherenceConfig(contenidoStdin);
  else checkFile(relPath, contenidoStdin);
  checkPortablePath(relPath);
  if (esGuia(relPath)) checkCoherenceGuide(relPath, contenidoStdin ?? (fs.existsSync(path.join(REPO_ROOT, relPath)) ? read(relPath) : ""));
} else {
  for (const f of sourceFiles()) checkFile(f);
  checkDeps();
  checkInvariants();
  checkIncidents();
  checkProfiles();
  checkPortablePaths();
  for (const g of guideFiles()) checkCoherenceGuide(g, read(g));
  checkCoherenceConfig();
}

if (problems.length) {
  console.error(`\nrepo-lint: ${problems.length} problema(s)\n`);
  for (const p of problems) console.error(`  ${p.file}:${p.line}  [${p.rule}]  ${p.message}`);
  console.error("\nCada regla vive en `.claude/harness.config.json`. Si la regla está mal, se discute y se cambia ahí — no se ignora.");
  process.exit(1);
}

console.log(single ? `repo-lint: ${single} OK` : "repo-lint: OK");
