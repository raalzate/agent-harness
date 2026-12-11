# Referencia de `.claude/harness.config.json`

El único archivo específico del repo. Los hooks y los scripts son genéricos: leen de acá.
**Portar el arnés = reescribir este archivo.**

Convención: cualquier clave que empiece con `$` (`$comment`, `$github`) es documentación para
quien lo lea y ninguna herramienta la interpreta. Usalas: un config sin comentarios se vuelve
folklore en tres meses.

Al final hay una [tabla de qué lee qué](#quién-lee-cada-clave): sirve para saber qué se rompe si
tocás una clave.

---

## `gate` — la definición de entregable

```json
"gate": {
  "command": "npm run gate",
  "fastCommand": "npm run gate:fast",
  "marker": ".git/gate-dirty",
  "codeGlobs": ["src/", "scripts/"],
  "signals": [
    { "name": "typecheck", "command": ["npx", "tsc", "--noEmit"],
      "why": "el runner de tests no type-checkea: un import inválido pasa la suite" },
    { "name": "build", "command": ["npm", "run", "build"], "fastSkip": true,
      "why": "dev y prod difieren: tree-shaking, resolución de módulos, empaquetado" },
    { "name": "e2e", "command": ["npm", "run", "e2e"], "skipIfMissing": "apps/web",
      "why": "el flujo completo que ningún test unitario cubre" }
  ]
}
```

| Clave | Qué hace |
|---|---|
| `command` / `fastCommand` | lo que el agente y los mensajes de error le dicen al humano que corra. **No** es lo que se ejecuta: eso son las `signals` |
| `marker` | archivo que marca "hay código editado sin gate verde". Lo escribe `post-edit-check`, lo borra `gate.mjs` al terminar verde, lo lee el hook `Stop` |
| `codeGlobs` | qué rutas cuentan como **código**. Editar un `.md` no ensucia el gate; editar `src/` sí |
| `codeExtensions` | qué **extensiones** cuentan como código. Vacío = el hook usa un superconjunto agnóstico (JS, .NET, JVM, Python, Go, Rust, C/C++). Estaba cableada en `post-edit-check.mjs`: por eso el freno de mayor retorno estaba muerto en todo repo que no fuera JS/TS |
| `installHooksCommand` | el comando que instala los hooks de git **en este repo**. Lo nombra `session-start` cuando `core.hooksPath` no está puesto: un aviso que cita un comando inexistente se ignora completo |
| `registry` | dónde escribe `gate.mjs` el resultado de cada corrida, por señal (último resultado y último verde). Default `.git/harness-gate.json`: es de **esta** máquina y no se versiona. Lo lee el panel para mostrar lo que corrió de verdad y no lo que dice la prosa |
| `signals[].name` | lo que se imprime |
| `signals[].command` | array argv. Sin shell y sin `eval`: ningún dato del config se interpola en una línea de comandos |
| `signals[].why` | por qué esta señal no la cubre otra. **Obligatorio** (el self-test lo exige): es lo único que va a defender a la señal cuando tarde y alguien la quiera sacar |
| `signals[].fastSkip` | `true` = se omite en modo `fast` |
| `signals[].skipIfMissing` | ruta que, si no existe, hace que la señal se reporte **OMITIDA** en vez de fallar. "Omitida" se imprime siempre: nunca se confunde con "pasó". Una ruta `.git/…` se resuelve al gitdir real en un worktree |
| `signals[].countsAttempts` | `false` = su rojo no cuenta para el ciclo acotado (`loop`). Para una señal cuyo rojo estable significa «todavía no terminé» y no «estoy trabado», como la de la tarea declarada |
| `signals[].skipExitCode` | entero > 1 (`1` es el fallo genérico: con él todo rojo saldría omitido): el código con el que la señal dice «en este checkout no hay nada que verificar». Se reporta **OMITIDA** y no cuenta como corrida. Es para lo que una sola ruta (`skipIfMissing`) no alcanza a decidir. Cualquier otro código distinto de 0 sigue siendo rojo; `0` es config inválido (rojo): convertiría un verde en omitida |
| `signals[].paths` | prefijos relativos a la raíz de los que la señal **depende**. Definen su alcance en el modo `changed` y sus entradas para la caché. Sin `paths` la señal corre siempre y no se cachea (fail-safe). Un `paths` mal formado es rojo antes de correr nada, no «nunca relevante». Una ruta `../…` (un árbol hermano) vuelve relevante a la señal siempre, y la caché decide por su HEAD |
| `signals[].cache` | `false` = nunca se cachea aunque declare `paths`: la señal lee estado de afuera (el reloj, la red, el gestor) |
| `signals[].lane` | carril. Las señales de un mismo carril corren **en serie** (comparten árbol o artefactos); carriles distintos corren **a la vez** hasta `lanes.max`. Sin `lane`: carril `principal` |
| `signals[].exclusive` | `true` = corre sola, después de todos los carriles. Para lo que mide la máquina (latencia) y no puede compartirla |
| `signals[].timeoutMinutes` | límite propio de la señal (0 = sin límite). Sin él rige `signalTimeoutMinutes` |
| `retryCommand` | cómo se invoca el modo `retry` (`node scripts/gate.mjs retry`): corre **sólo** las señales que la última corrida dejó rojas o abortadas; las demás conservan su resultado. Señal de desarrollo, no entregable. Si está declarado, el gate rojo lo sugiere al final |
| `changedCommand` | cómo se invoca el modo `changed` (`node scripts/gate.mjs changed`): corre sólo las señales cuyo alcance toca lo que cambió desde el último gate **completo**. `--plan` dice qué correría sin correrlo. Señal de desarrollo, no entregable. Lo nombran el gate rojo y `gate-stop` |
| `lanes.max` | cuántos carriles corren a la vez. `1` o sin la clave = todo en serie, en el orden declarado. Con más de uno, la salida de cada señal se imprime entera al terminar (no se mezclan líneas) y el carril más largo —según lo medido en la corrida anterior— arranca primero |
| `lock` | `{ file, waitMinutes, pollMs, adopt }` o `false`. Dos gates a la vez sobre el mismo árbol se pisan marcadores y artefactos y salen rojos sin defecto. El segundo espera (default 30 min, sondeando cada 10 s); un cerrojo cuyo dueño murió se descarta. Con `adopt` (default `true`), si el primero corrió **completo** sobre el mismo HEAD con el árbol limpio, el segundo adopta su veredicto en vez de repetirlo. Default del archivo: `.git/gate.lock` |
| `signalTimeoutMinutes` | cuánto puede tardar una señal antes de darla por **COLGADA**: se corta con todo su árbol de procesos y queda roja con ese motivo; las que esperaban en su carril siguen. Sin la clave, sin límite. Una señal que **sale** y deja vivo algo que heredó su salida no espera ese límite: pasados 10 s vale su código de salida, con un aviso |
| `finally` | argv de un comando que corre **una vez** al terminar las señales, con cualquier veredicto, y que no lo cambia (si falla, lo avisa). Cada señal y el cierre heredan `HARNESS_GATE_ID`, la identidad de la corrida: una señal que arma algo caro y compartido (un sandbox, un contenedor) puede dejarlo para las siguientes de la misma corrida y que el cierre lo desarme. Sin la clave, nada |
| `nestedRepos` | carpetas de la raíz cuyas subcarpetas son repos de git propios que la raíz **no versiona** (un workspace con clones adentro). Sin declararlas, `changed` y la caché no ven lo que cambia ahí. Default: ninguna |
| `inputsIgnore` | archivos **generados** (prefijos relativos a la raíz; con `/` final, carpeta) que no son entrada de ninguna señal: ni invalidan la caché ni vuelven relevante una señal en `changed`. Los verifica su propia señal sin `paths`, que corre siempre. Caso típico: el índice de la biblioteca, que se reescribe con cada cambio de documentación. Default: ninguno |
| `inputsIgnoreKeys` | claves **de datos** de la propia config (rutas con puntos, p. ej. `specs.excepcionesConocidas`) que no son reglas: la huella de la config se calcula sin ellas, así que tocar sólo esas no vuelve a correr las señales que leen la config. Cualquier otra clave sí. Default: ninguna |

**Estados de una señal en el registro:** `verde`, `rojo` (corrió y lo que mide falló), `omitida`
(no le tocaba correr) y `abortada` (no llegó a medir: no arrancó o la cortaron desde afuera). Una
abortada tiñe el veredicto —nada que no corrió es verde— pero no gasta el presupuesto de `loop`, y
`retry` la vuelve a correr. Toda señal que no queda verde lleva su `motivo`, y de una roja el
registro guarda las líneas de error de su salida: es la evidencia que muestra el panel.

**`--no-cache`** (`npm run gate -- --no-cache`) mide en frío: usalo cuando cambió algo que las
entradas no ven (el toolchain, una variable de entorno, un servicio). La tabla de qué gate corre
cuándo está en `docs/arnes.md` § «Qué gate corre cuándo».

**Orden de las señales:** de la más barata y más informativa a la más lenta. El self-test primero
(un freno roto invalida todas las demás señales), el build último.

---

## `protectedPaths` — lo que el agente no edita

```json
[{ "pattern": "^\\.env", "reason": ".env* es la llave del reino: lo edita el humano." }]
```

`pattern` es un regex contra la ruta **relativa a la raíz del repo, con `/`**. `reason` es lo que
el agente lee cuando lo bloqueás: escribí el porqué, no la prohibición.

Lo leen dos ejecutores distintos con una sola definición: el hook `protected-paths.mjs` (antes de
escribir) y `.githooks/pre-commit` (antes de commitear). Que el humano también quede frenado es
deliberado: si la ruta es sagrada, lo es para todos.

`"agentOnly": true` marca la excepción a eso: el archivo se protege de la **edición por el agente**,
pero commitearlo es normal. Es para documentos de gobernanza que se enmiendan a conciencia — sin la
marca, el pre-commit haría imposible crear el archivo la primera vez.

`"ask": true` no bloquea: le pasa la decisión al **humano** (el hook sale 0 con
`permissionDecision: "ask"`). Es para lo que el agente a veces sí tiene que tocar, pero nunca sin
que alguien lo vea — en la plantilla, el propio `harness.config.json`, que `/lesson` y la skill
`new-guardrail` editan para agregar una regla. Un bloqueo gana sobre una pregunta, la pregunta se
hace después de los frenos de la tarea declarada, y el pre-commit no la frena (el humano ya la
aprobó). En `claude -p` nadie contesta y la escritura no corre; lo que **tiene** que sostenerse
va sin `ask`.

Aparte de las reglas, `protected-paths.mjs` frena siempre una escritura (Write, Edit, MultiEdit)
que dejaría `harness.config.json` **sin parsear**: con el config ilegible todos los hooks fallan
abiertos (P5), así que es la forma más corta de apagar el arnés entero. Es un invariante del
código, no una clave.

La plantilla protege el cableado del arnés (`settings.json`, `settings.local.json`, `hooks/`,
`.githooks/`, los scripts del gate) y el instalador suma una capa nativa de Claude Code
(`plantillas/settings.permissions.json` → `permissions.deny` del `settings.json` instalado) que no
depende de este config. Por qué y qué cubre cada capa: [`seguridad.md`](seguridad.md).

---

## `writeTools` — las herramientas MCP que escriben (opcional)

```json
"writeTools": {
  "pattern": "^mcp__.+__(write|edit|create|replace|insert|rename|delete|safe_delete|move|update|apply|patch)",
  "broadPattern": "_in_files$",
  "pathFields": ["file_path", "notebook_path", "relative_path", "path", "source", "destination"],
  "contentFields": ["content", "new_string", "body", "repl", "new_source"]
}
```

Los frenos de escritura (`protected-paths`, `action-guard`, `reuse-guard`, `post-edit-check`)
nacieron mirando `Write`/`Edit`, y una herramienta de un servidor MCP que edita código pasaba de
largo: P8 tenía una puerta lateral. Ahora `settings.json` les manda **todas** las `mcp__*`, y esta
clave separa las que escriben:

- `pattern` decide por el **verbo** del nombre, no por servidor: una lista de servidores es la de
  un repo, y el siguiente que se instale nacería sin freno. Las de lectura (`find_symbol`,
  `read_file`) no casan y salen en la primera línea del hook. El proceso de node se lanza igual
  (el matcher de settings no sabe leer verbos): cada llamada MCP paga la latencia de los hooks de
  escritura. `hooks-timing` lo mide aparte (`vía mcp__.*`): en este repo, ~280 ms por llamada.
- `pathFields` son **todos** los campos que nombran un archivo del árbol, y se evalúan todos: un
  `move` trae `source` y `destination`, y mirar sólo el primero dejaba mover algo encima de
  `.env`. Un directorio se evalúa con su `/` final, como lo escriben las reglas.
- Un verbo de escritura cuenta sólo si trae un campo de ruta, o si `broadPattern` lo declara
  escritura sobre todo el proyecto. Con sólo `contentFields` escribe **fuera** del árbol (una
  página, un mensaje) y no es asunto de estos frenos. `contentFields` es lo que lee `reuse-guard`.

Límite conocido: una herramienta de un servidor remoto que trae `path` (crear un archivo en otro
repo de la forja) se evalúa como si fuera local. Si muerde de más, se angosta `pattern`.

Una escritura **sin archivo** (un reemplazo sobre todo el proyecto o un directorio) no se puede
evaluar por ruta de antemano: `action-guard` la trata como interna, `post-edit-check` marca el gate,
y las rutas protegidas las sostiene `.githooks/pre-commit`, que mira lo que de verdad cambió.

Omitir la clave = el default agnóstico de `.claude/hooks/harness.mjs` (`DEFAULT_WRITE_TOOLS`).

---

## `bash.deny` — comandos sin ctrl-Z

```json
"bash": { "deny": [{ "pattern": "terraform\\s+(apply|destroy)", "reason": "…" }] }
```

Regex contra la línea de comandos completa. La lista genérica ya viene; lo que hay que agregar es
lo irreversible **de tu stack** (ver [portar.md](portar.md) paso 2).

Ojo con el falso negativo obvio: el agente puede reformular. Esto no es un sandbox, es un
guardarraíl: sube el costo del error accidental, no detiene a un adversario (límite declarado
en [ADR 0018](decisions/0018-limites-por-diseno.md)). Este repo trae también los equivalentes de
PowerShell (`Remove-Item -Recurse`, `iex (iwr …)`, `Get-ChildItem … | Remove-Item`).

**`sample` (opcional, en cualquier regla con `pattern`).** Es el comando para el que existe la
regla, escrito por quien la escribió:

```json
{ "pattern": "\\bgit(?:\\s+…)*\\s+reset\\s+--hard", "reason": "…", "sample": "git -C . reset --hard HEAD" }
```

El self-test hace morder cada regla con una muestra. Por defecto la deriva del patrón, pero un
patrón con lookbehind, alternativas anidadas o comillas no se reduce a un ejemplo, y esa regla
quedaba **omitida para siempre**: un freno sin prueba de vida. Con `sample`, el caso usa la
muestra del autor. El self-test verifica aparte que cada `sample` declarado case con su propio
patrón: una muestra que no casa probaría un comando que la regla nunca ve, y eso es rojo.

**`flags` (opcional, en las reglas de `bash.deny`, `bash.ask` y `deploy.bash`/`deploy.mcp`).** Las
banderas con las que se compila el `pattern`. Sin la clave rige `"i"`, como siempre: no distingue
mayúsculas, y ningún repo ya portado cambia de comportamiento. Con `"flags": ""` la regla
distingue mayúsculas, que es lo que hace falta cuando la mayúscula ES la diferencia:

```json
{ "pattern": "git\\s+branch\\s+(-D|--delete\\s+--force)\\b", "flags": "", "reason": "…" }
```

Sin `flags`, esa regla escalaba también `git branch -d` (el borrado seguro) y no había forma de
escribir la diferencia. El `exempt` de una regla de `ask` hereda sus `flags`. El self-test
verifica que los `flags` declarados compilen (una bandera inválida deja la regla sin morder, en
silencio) y que el `sample` declarado case con ellos.

### `bash.ask` — que decida el humano (opcional)

```json
"bash": { "ask": [{ "pattern": "git\\s+branch\\s+-D\\b", "reason": "los commits que sólo viven ahí quedan huérfanos." }] }
```

Mismo formato que `deny`, otra decisión: el hook no bloquea, devuelve
`permissionDecision: "ask"` y Claude Code le muestra el `reason` al humano en el pedido de
permiso. Si dice que sí, el comando corre. Es el nivel de P9 (mostrar, esperar confirmación,
ejecutar): un `deny` cuyo motivo dice «pedí confirmación» no tiene salida, porque el sí del humano
no levanta un exit 2. `deny` gana: un comando que casa las dos listas se bloquea, y el self-test
reporta esa regla de `ask` como omitida.

Pasar una regla de `deny` a `ask` afloja un freno: lo decide el humano, en su propio commit.

**`exempt` + `exemptExample` (opcional):** la forma segura y verificable de un comando que en
general se pregunta. Si el comando **entero** casa `exempt`, pasa sin pedir el sí. Existe porque
una pregunta que sale veinte veces por día se contesta «sí» sin leer y deja de proteger justo el
caso raro. Se escribe anclado (`^…$`) para que un `&& otra-cosa` encadenado no herede la exención.
El self-test exige `exemptExample`: que case la regla, que pase sin preguntar, y que encadenado
con la muestra de la regla vuelva a preguntar. Ejemplo de este repo: `--force-with-lease` pasa sin
pregunta sólo con `--force-if-includes` y una rama de trabajo nombrada al final.

---

## `reuse` — boilerplate que ya tiene abstracción

```json
[{ "pattern": "new\\s+PrismaClient\\(", "appliesTo": "^src/(?!lib/db\\.ts)",
   "reason": "el cliente se instancia una vez en src/lib/db.ts: una instancia por módulo agota el pool.",
   "see": "src/lib/db.ts" }]
```

Evita el fallo más caro y más silencioso de un agente: reimplementar algo que el repo ya resuelve.
`appliesTo` acota el ámbito, `see` apunta a la abstracción y **tiene que existir** (el self-test lo
verifica).

Una entrada por abstracción que se reimplementó al menos una vez. No las escribas por adelantado.

---

## `lint` — cómo se invoca el lint del repo

```json
"lint": { "command": ["node", "scripts/repo-lint.mjs"], "fileFlag": "--file" }
```

Lo usa el hook `PostToolUse` para correr el lint **sobre el archivo que se acaba de tocar** y
devolver el error real (archivo, línea, mensaje) en el momento, en vez de que el agente se entere
diez ediciones después. Es el freno de mayor retorno del arnés.

`sourceExtensions` acota qué archivos BARRE el lint completo. Si `gate.codeExtensions` declara algo
que **no** está en el default (un `.csproj`, por ejemplo: es XML, no código), hay que declararlo
también acá — el self-test lo exige, en este repo, en cada perfil y en cada ejemplo publicado. Ausente = el mismo superconjunto
agnóstico que usa `gate.codeExtensions`. Son dos claves porque son dos preguntas —qué ensucia el
gate vs. qué archivos llevan reglas— pero comparten un solo default: cuando eran dos listas
cableadas divergieron, y un `.pyi` ensuciaba el gate mientras el barrido nunca lo leía (PATRON y
PUREZA ciegas ahí). El self-test verifica que todo lo de `gate.codeExtensions` lo barra el lint.

---

## `purity` — la capa que queda limpia

```json
[{ "dir": "src/lib",
   "forbiddenImports": ["react", "electron", "next/"],
   "except": ["src/lib/bootstrap.ts"],
   "reason": "lib es lógica pura y testeable: los componentes orquestan, lib decide." }]
```

Es un array: podés tener varias capas. `except` son rutas exactas y son **deuda declarada**.

**Sintaxis de import.** Cómo se escribe "importar X" depende del lenguaje, así que el default es un
superconjunto: `from "x"`, `require("x")`, `import x`, `from x import`, `using X;` (C#/F#),
`use x;` (Rust/PHP), `#include <x>` (C/C++). Se puede angostar por capa (`purity[].importSyntax`) o
por repo (`purityImportSyntax`), como plantillas con `{mod}`:

```json
{ "purityImportSyntax": ["^\\s*using\\s+(?:static\\s+)?{mod}\\b"] }
```

Ensancharla **no** se hace editando código: el default ya cubre las familias conocidas, y una
familia nueva es una plantilla más en el config (P4). Cada plantilla declarada queda cubierta por el
self-test, que deriva de ella una línea de ejemplo y exige que el lint la muerda.

---

## `forbiddenDeps` — dependencias vetadas

```json
{ "manifest": "package.json", "packages": ["moment", "request"],
  "matcher": "^\\s*[\"']?{pkg}[\"']?\\s*[:=]",
  "reason": "sin mantenimiento: migrar, no agregar." }
```

Con `packages` vacío la regla no corre. `matcher` es una plantilla con `{pkg}`: el default entiende
manifiestos **clave-valor** (`package.json`, `requirements.txt`, `Cargo.toml`, `go.mod`). Un
manifiesto con otra forma necesita el suyo, o la regla sale **verde con la dependencia prohibida
presente** — la peor variante de señal:

| Manifiesto | `matcher` |
|---|---|
| `.csproj` / `Directory.Packages.props` | `PackageReference\\s+Include\\s*=\\s*["']{pkg}["']` |
| `pom.xml` | `<artifactId>\\s*{pkg}\\s*</artifactId>` |
| `build.gradle(.kts)` | `["']{pkg}[:"']` (el `pkg` es `grupo:artefacto`) |
| `pyproject.toml` | `^\\s*["']?{pkg}["']?\\s*[=<>~]` |

Cada uno viene ya escrito en el perfil de stack correspondiente (`plantillas/perfiles/`). El
default vive en `.claude/hooks/harness.mjs` (`DEFAULT_DEPS_MATCHER`), con los otros dos defaults
agnósticos: tenerlo cableado en el lint obligaba a copiarlo para poder probarlo, y dos copias de
un default son dos verdades.

---

## `singleSource` — un registro, una verdad

```json
[{ "id": "ERRORES",
   "source": "src/errors.ts",
   "literals": ["NOT_FOUND", "FORBIDDEN"],
   "extract": "code:\\s*\"([A-Z_]+)\"",
   "appliesTo": "^src/(?!errors\\.ts)",
   "allow": ["src/legacy/handler.ts"],
   "reason": "los códigos de error salen del registro: duplicarlos hace que cambiar uno rompa la mitad." }]
```

`literals` es la lista explícita; `extract` es la alternativa dinámica — un regex con un grupo que
saca los literales **del propio archivo fuente**, así el registro crece sin tocar la config.

`allow` es deuda declarada. **Sólo puede achicarse**; que crezca es un hallazgo de review y se
justifica en `STATUS.md`.

---

## `invariants` — líneas que no se pierden

```json
[{ "file": "src/main.ts",
   "required": ["signal.NotifyContext", "defer cancel()"],
   "forbidden": ["log.Fatal(http.ListenAndServe"],
   "reason": "el apagado ordenado evita cortar peticiones en vuelo en cada deploy." }]
```

Para lo que se rompe **en silencio** cuando alguien "limpia" un archivo de arranque: flags del
runtime, orden de inicialización, apagado ordenado, backend del estado. `required` que no puede
desaparecer, `forbidden` que no puede aparecer.

---

## `patterns` — texto prohibido en un ámbito

```json
[{ "id": "SECRETO",
   "pattern": "process\\.env\\.[A-Z_]*(KEY|TOKEN|SECRET)",
   "appliesTo": "^src/components/",
   "allow": [],
   "message": "un secreto leído en el cliente termina en el bundle público. Leelo en el servidor." }]
```

La clase de regla más usada al portar. `id` aparece en la salida del lint y en el self-test, así
que ponele un nombre que se pueda buscar. `message` explica **por qué** y **qué hacer en su lugar**:
el agente lo lee cuando lo bloqueás.

`samples` y `nonSamples` (opcionales, listas de texto) son la prueba de vida de un patrón con
alternativas. El self-test deriva **una** muestra del patrón, y con `(A|B|C)` esa muestra es `A`:
B y C podían no morder nunca con el caso en verde. Cada texto de `samples` tiene que hacer fallar
el lint con este `id`, y ninguno de `nonSamples` (lo que la regla deja pasar a propósito: la misma
palabra en minúscula, un uso legítimo) puede hacerlo. Ejemplo: la regla `REFUERZO` de este repo.

---

## `tests` — el `.only(` olvidado

```json
{ "filePattern": "(^|/)__tests__/|\\.(test|spec)\\.[cm]?[jt]sx?$",
  "onlyPattern": "\\b(describe|it|test)\\.only\\(" }
```

El freno clásico: un `.only(` que quedó de una sesión de depuración apaga la suite entera **y el
gate sale verde igual**. Adaptá `onlyPattern` a tu runner (`@pytest.mark.only`, un `// only`).

---

## `incidents` — el formato del registro de gotchas

```json
{ "file": "docs/gotchas.md", "heading": "### GOTCHA",
  "requiredLines": ["Síntoma:", "Causa:", "Regla:", "Mecanismo:"] }
```

Hace verificable la única parte mecanizable de "cada incidente deja infraestructura": que el
registro no se degrade a anécdota. La línea que importa es `Mecanismo:` — el comando que ahora
falla si alguien repite el incidente. Si no hay ninguno, se escribe "ninguno ejecutable" con el
motivo: un hueco declarado se puede cerrar, uno tácito no.

---

## `docs` — alcance del link-check

```json
{ "ignore": ["node_modules", "dist"],
  "proseRoots": ["docs", "src", "scripts"],
  "ignoreFiles": ["docs/buenas-practicas.md"],
  "externalPaths": ["vendor/generado/"] }
```

| Clave | Para qué |
|---|---|
| `ignore` | directorios que el link-check no recorre |
| `mustLinkAll` | `[{ file, from, except }]`: un índice tiene que enlazar **todo** lo que hay bajo `from`. Lo que se deja afuera se escribe en `except`, no se olvida |
| `mentionSignals` | documentos que **enumeran** las señales del gate (la página, el doc del arnés). Si entra una señal y el documento no la nombra, es rojo. Verifica hacia un solo lado: que falte una señal es mentira, que sobre texto no |
| `proseRoots` | raíces del repo que se verifican cuando aparecen citadas en prosa. Una raíz que **no** está acá no se verifica: es lo que permite que una guía cite `src/lib/...` como ejemplo de otro repo sin que el gate mienta |
| `ignoreFiles` | documentos cuyas rutas son **ejemplos**, no punteros (una guía agnóstica, una plantilla) |
| `externalPaths` | rutas que genera una herramienta externa y **ninguna máquina puede verificar en el clon**. Declararlas es la forma honesta de decir "esto no se verifica" |

Las rutas se miden contra `git ls-files`, no contra el disco: medir contra el disco deja pasar
punteros a archivos gitignored — verde local, rojo en CI, la peor variante de señal.

---

## `status` — el archivo de estado verificado

```json
{ "file": "STATUS.md",
  "reminder": "Recordá: nada se entrega sin `npm run gate` verde · lecciones con `/lesson`." }
```

`reminder` es la última línea que el agente lee al abrir la sesión: nombrá el comando de gate **real**
de este repo. Vacío = el hook arma uno con `gate.command`.

Lo imprime el hook `SessionStart` (primeras 40 líneas). Sirve para no releer el repo entero para
contestar "¿esto anda?". Sólo lo verificado con un comando; lo que se supone va en deuda conocida.

### `status.events` — la bitácora (event sourcing)

```json
"events": {
  "journal": ".git/harness-status-journal.jsonl",
  "staleDays": 30,
  "heartbeatDays": 7
}
```

Con esta clave, `status.file` deja de editarse a mano. Es una **bitácora append-only**, una tabla
`# · Timestamp · Autor · Evento · Clave · Qué pasó · Evidencia`. El estado actual (fecha, rama,
veredicto, señales y deuda) es una **proyección** que `scripts/status.mjs` reproduce plegando los
eventos en orden. Lo de arriba de la proyección (título e introducción) es del humano y se conserva.

**Un solo archivo y ningún texto dos veces.** La proyección es un índice: la deuda primero, por
título, para que entre en las 40 líneas que lee el hook de sesión; después una línea por señal con
la palabra del veredicto, el `#` del evento y su fecha. El texto completo vive sólo en la fila de
su evento (`log --key "<clave>"` la muestra entera). Un `incident.recorded` lleva el título del
gotcha y el puntero `docs/gotchas.md:línea`, no una copia del síntoma.

| Clave | Qué hace |
|---|---|
| `journal` | dónde anota el gate un `gate.verdict` cuando **cambia** el veredicto. Va en `.git/` (P7): el gate nunca escribe `STATUS.md`. `status.mjs sync` (o cualquier `record`) lo pasa a la bitácora |
| `staleDays` | a partir de cuántos días una señal sin re-verificar o una deuda abierta salen como aviso de obsoleto. Default: `drift.statusMaxAgeDays` |
| `heartbeatDays` | aunque el veredicto no cambie, el gate anota uno si el último tiene más de estos días: sin eso, meses de verde quietos dejan la fecha atrás y `drift` la da por vencida |
| `labels` | (opcional) los títulos y columnas que se escriben, si el repo no es en español. Los campos de cabecera salen de `panel.status.fields` |

Eventos (vocabulario cerrado): `gate.verdict`, `signal.verified`, `signal.retired`, `debt.opened`,
`debt.closed`, `incident.recorded`, `incident.retired`, `note`. Un `*.retired` o
`debt.closed` sobre una clave que no está abierta se rechaza: la historia no puede cerrar lo que
nunca abrió.

```bash
node scripts/status.mjs record signal.verified "Self-test" "verde — 590 casos" --evidence "`node scripts/harness-selftest.mjs`"
node scripts/status.mjs log --event debt --since 2026-10-01   # consultar la historia
node scripts/status.mjs log --key "Self-test"                 # una sola coincidencia: la fila entera
node scripts/status.mjs check                                 # la señal del gate
node scripts/status.mjs migrate                               # STATUS.md en prosa → bitácora (dry-run)
```

La clave de un `gate.verdict` es una rama, no una ruta: el link-check no la lee como puntero
(una rama `docs/…` ya borrada quedaría roja para siempre en una bitácora que no se edita).

Sin `status.events` el script no hace nada y `STATUS.md` sigue siendo prosa: un repo portado no se
rompe por no tener la bitácora. La depuración guiada es `/bitacora`.

---

## `branches` — cómo entra el trabajo

```json
{ "protected": ["main", "master"], "reason": "el trabajo entra por pull request…" }
```

Lo lee `.githooks/pre-push`, que falla antes de la red si empujás directo a una de esas ramas y te
da el comando para mover los commits. Es el **complemento local** de la protección de rama de la
forja, no su reemplazo: el freno fuerte vive en el servidor. Sin esta clave, el hook no hace nada.

`serverProtection` verifica que el freno del servidor **exista**: `scripts/drift-check.mjs` corre
`command` por cada rama de `protected` (`{branch}` sustituido) y exige que el JSON de respuesta
tenga, en `requiredChecksPath`, cada uno de `requiredChecks` — los nombres de los jobs de tu CI.
Una salida que casa `notProtectedPattern` es DERIVA (se puede mergear en rojo); una que casa
`missingBranchPattern` es una rama que la forja no tiene y no cuenta; cualquier otro error (sin
CLI, sin credenciales) es un aviso OMITIDO, nunca verde. Necesita red y una cuenta con permiso de
leer la protección: por eso vive en el barrido programado y no en el gate.

---

## `workflow` — el modelo de ramas

```json
{
  "model": "trunk-based",
  "branchPattern": "^(feat|fix|chore)/[a-z0-9][a-z0-9._-]*$",
  "longLived": ["main"],
  "baseBranch": "main",
  "maxAgeDays": 5,
  "staleAction": "warn",
  "mergeInto": [{ "branch": ".*", "into": ["main"] }]
}
```

| Clave | Qué hace |
|---|---|
| `model` | informativo: `trunk-based`, `github-flow`, `git-flow`, `gitlab-flow`. Es lo que la ruta `cycle` del router le pone delante al agente antes de que abra una rama |
| `branchPattern` | qué nombre puede tener una rama de trabajo. Lo verifica `pre-push` → `node scripts/cycle-check.mjs --push` |
| `branchExamples` | ejemplos que acompañan al mensaje de bloqueo. Un freno que muestra el nombre correcto se obedece; uno que sólo muestra el regex, se saltea |
| `longLived` | las ramas del propio modelo (`main`, `develop`, `release`), **exentas** del patrón. Vacío = se usa `branches.protected` |
| `baseBranch` | de dónde sale la rama, y contra qué se mide su edad |
| `maxAgeDays` + `staleAction` | rama vieja = lote grande esperando. `warn` (default) avisa por stderr sin bloquear; `block` frena el push. Sin base local, la comprobación se **saltea**: no se inventa un veredicto |
| `mergeInto` | `[{ branch, into }]`: a qué rama vuelve cada familia. **Declarado, no verificado** — a qué rama entra el cambio lo decide el pull request, que el hook no ve |
| `reason`, `staleReason` | el porqué que se imprime al bloquear: es lo único que el agente lee cuando lo frenás |
| `sync` | **sincronía con la base**: el PR no es donde se descubre un conflicto. En el `pre-push` baja `<remote>/<baseBranch>` y simula el merge con `git merge-tree --write-tree` (no toca el árbol). Conflicto → `conflictAction` (`block` default, o `warn`); atraso sin choque de al menos `behindWarn` commits → `behindAction` (`warn` default, o `block`). `fetch: false` mide sin red (CI). `command` es lo que se sugiere para ponerse al día. A mano: `npm run sync` (`cycle-check --sync`). `session-start` avisa al abrir la sesión si la rama ya está atrás. Git < 2.38: avisa y no bloquea |

Sin `branchPattern`, `maxAgeDays` ni `sync.enabled`, el freno no corre. Criterio completo y los tres modelos en
config: [ciclo-desarrollo.md](ciclo-desarrollo.md).

---

## `xp` — las prácticas de XP con mecanismo

```json
{
  "testFirst": { "enabled": true, "testPattern": "…", "escapeLine": "no-test:", "reason": "…" },
  "smallBatch": { "enabled": true, "maxFiles": 15, "maxLines": 400, "escapeLine": "big-batch:" },
  "refactorSeparate": { "enabled": true, "subjectPattern": "^refactor(\\(|:)" },
  "pairing": { "enabled": false, "trailer": "Co-authored-by:", "escapeLine": "solo:" }
}
```

| Práctica | Qué verifica en el commit | Fuga declarada |
|---|---|---|
| `testFirst` | si el commit toca código (`codePattern`, o el de `commitMsg`) también toca un archivo de prueba (`testPattern`, o el de `tests.filePattern`). También alcanza con que la tarea activa (`task.file`) tenga pruebas congeladas por `lock` que ya estén en `HEAD`. `library.catalog` y `library.appendix` no cuentan como código | `no-test: <motivo>` |
| `smallBatch` | archivos y líneas bajo `maxFiles` / `maxLines`; `ignorePattern` saca del conteo lo que crece por naturaleza, y el índice regenerado de la biblioteca (`library.catalog`, `library.appendix`) nunca cuenta | `big-batch: <motivo>` |
| `refactorSeparate` | un commit cuyo asunto casa `subjectPattern` no toca pruebas | `mixed-refactor: <motivo>` |
| `pairing` | el mensaje trae `trailer` (`Co-authored-by:`) | `solo: <motivo>` |

Cada práctica se enciende **sola** (`enabled: true`): una regla instalada sin cicatriz detrás se
apaga en una semana y se lleva puestas a las que servían (P14). Toda fuga exige **motivo** — una
línea pelada sería la misma omisión con otro nombre. Las lee `.githooks/commit-msg` →
`node scripts/cycle-check.mjs --commit`.

Lo que estas cuatro **no** prueban (que la prueba se escribiera antes, que el lote tenga sentido
propio, que el refactor sea un refactor, que la sesión de a dos existiera) está escrito en
[ciclo-desarrollo.md](ciclo-desarrollo.md) y lo mira el subagente `reviewer`.

### `xp.testFirst.verifyRed` — la prueba falla sin el cambio

```json
"verifyRed": {
  "enabled": true,
  "command": ["node", "scripts/harness-selftest.mjs"],
  "timeoutMs": 600000,
  "runner": ".github/workflows/ci.yml",
  "escapeLine": "no-red:",
  "reason": "…"
}
```

La versión fuerte de `testFirst`: las pruebas de la rama tienen que **fallar sobre la base**, sin el
cambio de producción. `node scripts/cycle-check.mjs --verify-red <base>` arma un worktree temporal
fuera del repo (P7) en el merge-base, pone encima los archivos de prueba de HEAD y corre `command`
ahí; si pasa, la prueba es un espejo del código y el paso sale rojo. Es caro, así que va en CI sobre
el PR (`runner` lo declara, y el self-test verifica que ese pipeline lo invoque). Fuga:
`no-red: <motivo>` en cualquier commit de la rama.

`setupCommand` (opcional, argv) corre en el árbol de la base **antes** de medir. Un worktree no trae
nada ignorado —`node_modules/`, `.venv`, `target/`—, así que en un repo con dependencias hay que
declararlo (`["npm", "ci"]`, `["pip", "install", "-r", "requirements.txt"]`…): sin eso la suite falla
por falta de dependencias y el freno pasa siempre. Un comando que no llega a correr (binario
ausente, timeout) o un `setupCommand` que falla **invalidan** la medición (rojo): nunca cuentan como
prueba roja.

Lo que no prueba: que falle por la razón **correcta**. Donde "la prueba" es una suite enorme (en
este repo, el self-test entero), casi cualquier cambio suyo sale rojo sobre la base y la señal es
débil por construcción.

---

## `askFirst` — no actuar sobre una pregunta

```json
{ "marker": ".git/agent-answer-first",
  "questionPatterns": ["^\\s*¿", "\\?\\s*$"],
  "strongQuestionPatterns": ["^\\s*(qu[eé]|c[oó]mo|cu[aá]l(es)?)(?=\\s|$|[,:])"],
  "actionPatterns": ["\\b(arregl|aplic|agreg|cambi|implement)"],
  "pastPatterns": ["\\b\\w+(aste|iste)(?=\\s|$|[,.?!])"],
  "directRequestPatterns": ["\\b(pod[eé]s|por favor)\\b"],
  "message": "…" }
```

Lo leen `ask-first.mjs` (marca el turno cuando el pedido es informativo) y `action-guard.mjs`
(deniega toda edición dentro del repo mientras el marcador esté). El marcador lo limpia el
siguiente pedido del humano.

Los cuatro conjuntos de patrones son un **desempate**, y el orden importa:

| Clave | Para qué |
|---|---|
| `questionPatterns` | ¿tiene forma de pregunta o de reporte? |
| `informativePatterns` | ¿arranca con un imperativo informativo («contame», «explicame», «mostrame»)? Pide una respuesta igual que una pregunta, sin signo. No es pregunta fuerte: con un verbo de acción en el mismo pedido, gana la acción. Opcional |
| `actionPatterns` | ¿nombra un verbo de cambio? |
| `pastPatterns` | …¿pero **en pasado**? Entonces pregunta por lo hecho: sigue siendo consulta |
| `strongQuestionPatterns` | ¿**arranca** con interrogativo? Entonces el verbo es el tema, no la orden |
| `directRequestPatterns` | ¿hay pedido directo («¿podés…?», «por favor»)? Entonces sí es orden |

Escribir **fuera** del repo nunca se bloquea: un borrador en el scratchpad es parte de contestar.

---

## `task` — la tarea declarada (opcional)

```json
{ "file": ".git/harness-task.json",
  "log": ".git/harness-tasks.log",
  "criteriaCommand": ["gh", "issue", "view", "{issue}", "--json", "body", "-q", ".body"],
  "criterionPattern": "^\\s*[-*]\\s+\\[[ xX]\\]\\s+(.+)$",
  "trivialEvidence": ["^(true|:|exit 0|exit)$", "^(echo|printf)\\b"],
  "timeoutMs": 600000,
  "todoFile": "specs/{item}/tasks.md",
  "todoOpenPattern": "^\\s*[-*]\\s+\\[ \\]\\s+(.+)$",
  "lockTests": { "pattern": "" } }
```

Planificar antes de escribir, no salirse de lo planificado, y que «terminado» lo demuestre el
arnés (#52, #53). `scripts/task.mjs` escribe la tarea en `file`:

| Comando | Qué hace |
|---|---|
| `start <ítem> [--from-tracker]` | abre la tarea (el ítem va tal cual a `{issue}`: el número del issue, la clave del ticket); con `--from-tracker`, cada casilla del ítem (`criterionPattern` sobre la salida de `criteriaCommand`, con `{issue}` sustituido) es un criterio |
| `scope <ruta\|glob>… --why "…"` | declara o amplía el alcance; sin motivo se rechaza, y todo el repo (`**`, `*`, `.`) también. Prefijos (`scripts/`) o globs (`*` un segmento, `**` cualquiera) |
| `criterion "<texto>"` | agrega un criterio |
| `evidence <n> -- <argv…>` | el comando que FALLA si el criterio n no se cumple. Se rechaza si casa `trivialEvidence` o está en `bash.deny`/`bash.ask`: la verificación la corre el gate, y sin ese chequeo la evidencia era la forma de que el arnés ejecutara lo que `bash-guard` le frena al agente |
| `status` · `verify` · `done` · `abandon --why "…"` | qué falta · la señal del gate · cerrar (sólo en verde) · descartar con motivo |
| `lock` | congela (sha256) todos los archivos de prueba que hay en ese momento: los rojos nuevos y los viejos. Se corre **después** del commit rojo |
| `unlock <ruta>… --why "…"` | libera una prueba congelada; sin motivo se rechaza, y el motivo queda en `log` (`unlocks`) para el `reviewer` |

**La lista de tareas** (`todoFile`, opcional). La lista que el agente escribe **antes** de codificar
—el `tasks.md` del [agente `coder`](../.claude/agents/coder.md)—, con `{item}` sustituido por el ítem
en minúsculas y sin caracteres raros (`#12` → `12`). Va **versionada** en la rama: el plan viaja con el
PR y otro agente lo retoma. Siempre está dentro del alcance (se puede escribir antes de declararlo:
planificar es parte de la tarea), y `verify` es rojo si no existe o si alguna línea casa
`todoOpenPattern` (default: una casilla `- [ ]` sin marcar). Sin la clave, la lista no se exige.

**Pruebas inmutables** (`lockTests`, opcional). `pattern` dice qué es un archivo de prueba; vacío
usa `xp.testFirst.testPattern`, para que «este commit trae su prueba» y «esta prueba está congelada»
nunca discrepen. Con `lock` hecho, `protected-paths.mjs` deniega editar una prueba congelada y
`verify` las vuelve a hashear, así que una edición por Bash también es roja. Una prueba **nueva**
sigue libre: más pruebas nunca aflojan la definición de terminado. Un `lock` con forma rota se ignora
(P5). Con `lockTests` declarado, una tarea cuyo diff toca archivos de prueba y **nunca** hizo `lock` es
roja: una prueba aflojada antes de congelarla es invisible para el hash. Y `artifacts-check` acepta
la lista de tareas bajo `tracker.specsDir`: es el plan de trabajo del agente, no la spec del equipo.

---

## `worktrees` — worktrees fuera de la vista (opcional)

```json
{ "enabled": true }
```

Activa la señal «worktrees out of sight» (`scripts/worktree-check.mjs`): recorre `git worktree list`
y es **roja** por cada worktree bajo la raíz del repo que `.gitignore` no esconde —cada escaneo lo
leería como archivos propios ([gotcha](gotchas.md))—. Un worktree cuya rama ya está integrada en
`workflow.baseBranch` es un **aviso**, nunca rojo: se borra a mano y sin `--force`. Si usás `/code`
(subagentes con `isolation: worktree`, que Claude Code crea dentro de `.claude/`), esa carpeta va en
`.gitignore`. Ver [worktrees.md](worktrees.md).

---

## `coder` — un coder como sesión propia (opcional)

```json
{ "command": ["claude", "-p", "--agent", "coder", "--permission-mode", "acceptEdits",
              "--allowedTools", "Bash,Read,Edit,Write,Grep,Glob,Agent"],
  "worktreeDir": "..",
  "setupCommand": [],
  "timeoutMs": 3600000 }
```

Lo lee `scripts/coder-spawn.mjs` (`--unit <slug> --branch <rama> --brief <archivo> [--apply]`), la vía
de `/code` para que el [`coder`](../.claude/agents/coder.md) corra como **sesión principal** —puede
delegar en `librarian` y `explorer`, cosa que un subagente no puede— dentro de su propio worktree:

| Clave | Qué hace |
|---|---|
| `command` | argv del agente; el brief entra por **stdin**, nunca interpolado. Corre con `cwd` en el worktree, así que los hooks se anclan a él |
| `worktreeDir` | dónde se crea `wt-<unit>`, relativo al repo. Una ruta que cae **dentro** de la raíz se rechaza |
| `setupCommand` | argv que prepara el worktree antes de que el agente mida nada (git no trae dependencias). Si falla, la corrida falla |
| `timeoutMs` | tope de la corrida (default 1 h). Se le **dice** al coder: al final del brief va una línea con los minutos y la hora de corte, porque un límite que el agente no ve es uno contra el que no puede planear — lo cortan a mitad de una edición en vez de commitear lo que tiene y cerrar con veredicto |
| `resourcesMessage` | opcional: el texto de esa línea, con `{minutes}` y `{deadline}`. Sin la clave va un default en español |

Sin `--apply` es dry-run (P9). La rama tiene que casar `workflow.branchPattern`, sale de
`origin/<workflow.baseBranch>` si existe, y no puede existir de antes. El veredicto es la línea de
`subagentOutput.contracts.coder.mustMatch`: sin ella la corrida falló, sea cual sea el exit code. La
transcripción queda en `.git/coder-runs/<unit>.log` (P7).

Con una tarea activa, `protected-paths.mjs` deniega editar un archivo del repo fuera del alcance
—y cualquiera mientras el alcance no esté declarado—. La señal «task» del gate (`verify`) re-ejecuta
la evidencia de cada criterio sin shell, con `timeoutMs`, y cruza contra el alcance todo lo que
cambió desde el inicio de la tarea: commiteado, sin commitear y nuevo, así que lo escrito por Bash
también cuenta. Una evidencia que no corre es roja, nunca omitida. Como el hook `Stop` exige gate
verde después de la última edición, la evidencia no puede quedar vieja.

Con una tarea activa no hay exentos: `STATUS.md` o un documento que se vaya a tocar va en el
alcance. Una ruta `.git/…` (`file`, `log`) se resuelve al gitdir real en un worktree, y una tarea
que no tiene la forma esperada se ignora (lo roto deja pasar). Decisión en
[ADR 0013](decisions/0013-tarea-declarada.md).

`log` guarda cada cierre (`done`) o descarte (`abandon`) con sus criterios y el alcance entero con el motivo de cada entrada: de ahí
salen los indicadores «entregas con evidencia completa» y «cambios fuera del alcance». Sin `task` en
el config, nada de esto existe; sin tarea activa, el hook no opina y la señal sale OMITIDA.

---

## `loop` — el ciclo acotado (opcional)

```json
{ "maxAttempts": 2,
  "ledger": ".git/gate-attempts.json",
  "marker": ".git/gate-escalate",
  "tailLines": 40,
  "normalize": [],
  "message": "…" }
```

El presupuesto de intentos de P12, hecho freno. `scripts/gate.mjs` es el único que ve el resultado
de cada intento, así que es el que cuenta: por señal roja calcula una **huella** (la señal + las
últimas `tailLines` líneas de su salida, sin el ruido de `normalize`) y la anota en `ledger`.

| Lo que pasa en la corrida | La cuenta de esa señal |
|---|---|
| roja con la misma huella que la anterior | +1 |
| roja con otra huella (el error cambió: hubo hipótesis nueva) | vuelve a 1 |
| verde | se borra |
| omitida | no se toca: omitido no es verde |

Cuando una cuenta pasa `maxAttempts`, el gate imprime **PRESUPUESTO AGOTADO** y deja `marker`:
`action-guard.mjs` deniega toda edición dentro del repo, `gate-stop.mjs` **deja cerrar** el turno
(obligar a seguir con el gate rojo es el bucle sin límite que esto corta), y el próximo pedido del
humano —`ask-first.mjs`, sea cual sea el pedido— borra marcador y libro: la escalada está
contestada y el presupuesto vuelve entero.

`normalize` vacío usa el default agnóstico de `gate.mjs`: colores ANSI, fechas ISO, duraciones,
`línea:columna`, hashes y rutas temporales. **No** borra cualquier número a propósito: «3 tests
fallan» → «2 tests fallan» es progreso, y contarlo como el mismo error frenaría a quien avanza. Si
tu herramienta imprime otro ruido entre corridas (un PID, un puerto aleatorio), declaralo acá: sin
normalizarlo, la huella cambia sola, la cuenta vuelve a 1 cada vez y el freno no muerde nunca.
El temporal de la máquina (`os.tmpdir()`, que en macOS es `/var/folders/…/T`) se borra siempre.

`message` es lo que lee el agente cuando el humano repone el presupuesto. Un `loop` sin `ledger`,
sin `marker` o con un `maxAttempts` que no es número ≥ 1 se trata como **ausente**: contar sin poder
anotar imprimiría un presupuesto que no existe.

Sin la clave, el gate corre las señales con `stdio: "inherit"` como siempre y no cuenta nada.
Con ella, la salida se reenvía mientras sale y se guarda la cola para la huella — **por pipe**: la
señal ya no ve una terminal, y las herramientas que lo detectan (vitest, jest, gradle, dotnet)
cambian de reporter o pierden los colores. Cambia la presentación, no el veredicto. Marcador y libro
van en `.git/` (P7) y en `observability.stateFiles`: medir no puede cambiar la sesión.

Lo que **no** ve: los reintentos que nunca pasan por el gate (el agente corriendo `npm test` a
mano diez veces). El gate es la definición de entregable; lo que no llega a él no cuenta como intento.
Y el freno cubre las ediciones por Write/Edit/MCP: con el presupuesto agotado, una escritura por
Bash (`node -e`, `cat >`) no la ve `action-guard` — el mismo hueco que tiene `askFirst`. Lo que
sí frena `bash.deny` es borrar o reescribir el marcador y el libro. Decisión en
[ADR 0011](decisions/0011-ciclo-acotado.md).

---

## `tracker` — el gestor de trabajo, sea cual sea

```json
{ "kind": "github",
  "issuePattern": "(^|[^A-Za-z0-9_])#[0-9]+",
  "issueExample": "#123 · Refs #123 · Closes #123",
  "newIssueHint": ["Bug o mejora acotada:  gh issue create --title \"…\""],
  "artifactsIn": "tracker", "specsDir": "specs", "allowedInRepo": ["specs/README.md"] }
```

| Clave | Qué hace |
|---|---|
| `kind` | informativo, para quien lee el config. Ninguna máquina lo interpreta |
| `issuePattern` | qué cuenta como referencia a un ítem de trabajo en un mensaje de commit. GitHub y GitLab usan `#123`; Azure Boards, `AB#123`; Jira, `PROJ-123` |
| `issueNonExamples` | (opcional) texto que **no** es una referencia y que `issuePattern` no puede cazar, además de la lista por defecto (`UTF-8`, `ISO-8601`, `SHA-256`, `HTTP-2`, `color #fff`…). Una muestra derivada del patrón no detecta un patrón que caza de más, porque también caza su muestra. Las contra-muestras sí: el self-test es rojo si alguna casa, en este config y en cada ejemplo publicado |
| `issueExample` | lo que se le muestra a quien quedó frenado |
| `newIssueHint` | los comandos concretos para abrir el ítem, en el CLI de **tu** forja |
| `artifactsIn` | `"tracker"` o `"repo"`: dónde viven spec, plan y tareas |
| `specsDir`, `allowedInRepo` | qué directorio mira `artifacts-check` y qué se le permite tener |

Ningún script de este arnés conoce una forja: aplican el regex. Detalle por gestor, y la trampa de
los patrones tipo Jira que cazan `UTF-8`, en [trazabilidad.md](trazabilidad.md).

---

## `commitMsg` — qué commits piden registro

```json
{ "codePattern": "^(src/|scripts/)", "ignoreExtensions": [".md", ".png"],
  "skipSubjects": ["Merge ", "Revert ", "fixup! ", "squash! "], "escapeLine": "no-issue:" }
```

Lo lee `.githooks/commit-msg`. `codePattern` decide qué es **código**; la documentación no pide
registro porque *es* el registro. `escapeLine` es la fuga declarada y exige motivo: un
`no-issue:` pelado sería la misma omisión con otro nombre. Sin `tracker.issuePattern`, el freno
no corre — se configuran juntos.

---

## `sdd` — ruteo del trabajo

```json
{ "kit": "ninguno", "skillRoots": ["~/.claude/skills"], "phases": [],
  "specsDir": "specs", "activeFeaturePointer": "",
  "routes": [{ "route": "bugfix", "patterns": ["\\bbug\\b"], "message": "test rojo primero." }] }
```

`routes` es lo que vale incluso sin kit SDD: pone el criterio delante del agente **antes** de que
edite. Un `message` vacío significa "esta clase de pedido es trivial, callate" — un router que
habla siempre deja de leerse.

`phases` son skills que tienen que estar instaladas en `skillRoots`; el self-test lo verifica en la
máquina del desarrollador y en CI lo reporta como **omitido**, nunca como pasado.

---

## `preCommit.extra` — frenos propios del repo sobre el commit entero (opcional)

```json
"preCommit": { "extra": [
  { "name": "integridad de aserciones (IIKit)", "command": ["bash", ".tessl/plugins/tessl-labs/intent-integrity-kit/skills/iikit-core/scripts/bash/pre-commit-hook.sh"],
    "why": "un .feature editado a mano rompe el contrato con el hash; el pre-commit genérico no lo ve." },
  { "name": "marca blanca", "command": ["node", "mi-guard-de-marca.mjs"],
    "why": "el nombre del proveedor en copy visible compila, lintea y pasa los tests." }
] }
```

Lo lee `.githooks/pre-commit`, **después** de las rutas protegidas y del lint por archivo. Es el
punto de extensión para lo que no cabe en "una regla por archivo": la integridad de aserciones de
un kit SDD sobre todo lo staged, un guard que conoce excepciones por ruta, regenerar un artefacto
derivado. Cada `command` es argv (sin shell), corre con el cwd en la raíz del repo y con
`HARNESS_STAGED` en el entorno (los archivos staged, uno por línea); cualquier exit distinto de 0
aborta el commit y se imprime `name` y `why`. Sin la clave, el paso no hace nada. El self-test lo
prueba en un repo git temporal (3f-quater): una entrada que pasa, una que falla, una vacía.

Lo que NO es: un segundo gate. Lo caro sigue en `gate.signals`; acá va sólo lo que no puede entrar
al historial de ninguna manera.

---

## `postCommit` — refrescar lo derivado (opcional)

```json
{ "name": "índice del repo", "command": ["mi-indexador", "update"], "watch": [".ts", ".md"] }
```

Lo lee `.githooks/post-commit`. Sin esta clave, ese hook no hace nada. Si falla, el commit ya
ocurrió y no se toca: lo derivado es una ayuda de lectura, no parte del entregable. Este repo lo
usa para `codegraph sync`, así el índice del código no queda viejo después de cada commit. El
caso 3f-post del self-test lo prueba en un repo git real:

- un commit que toca un `watch` refresca;
- un `.md` no refresca;
- un refresco que falla no deshace el commit;
- sin la clave, no hace nada.

Ese caso destapó que el primer commit de un repo nunca refrescaba: a `git diff-tree` le faltaba
`--root`.

---

## `portablePaths` — rutas que se clonan en cualquier sistema (opcional)

```json
"portablePaths": { "maxLength": 200 }
```

Enciende la regla `PORTABLE` de `scripts/repo-lint.mjs`. En cada gate recorre `git ls-files` y
marca cinco cosas:

- nombres reservados de Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`, con o sin
  extensión);
- caracteres que Windows rechaza (`< > : " | ? * \`);
- nombres que terminan en punto o espacio;
- dos rutas que sólo difieren en mayúsculas;
- rutas de más de `maxLength` caracteres.

En la máquina que creó el archivo no se ve nada: el checkout falla en Windows, o uno de los dos
archivos desaparece en macOS. `maxLength` deja lugar a la carpeta del clon bajo el MAX_PATH de
Windows (260). Ver [multiplataforma.md](multiplataforma.md).

---

## `graph` — el índice del código (OBLIGATORIO)

```json
"graph": {
  "tool": "codegraph",
  "graphFile": ".codegraph/codegraph.db",
  "queryCommand": "codegraph explore \"<pregunta>\"",
  "panoramaCommand": "codegraph ui",
  "statusCommand": "codegraph status",
  "questionPatterns": ["\\bd[oó]nde\\b", "\\bqui[eé]n (llama|usa|importa|depende)", "\\bacopl"]
}
```

La regla que sostiene: **primero el índice, después abrir archivos** — y sólo el fragmento que el
índice señaló. La herramienta por default es
[codegraph](https://github.com/colbymchenry/codegraph) (grafo local en SQLite, sin API keys,
auto-sincronizado al guardar). Instalación y flujo completo: [codegraph.md](codegraph.md).

| Clave | Qué hace |
|---|---|
| `graphFile` | el artefacto que prueba que el índice existe. El hook `graph-first` se **calla** si no está: un hook que manda a correr un comando inexistente deja de leerse |
| `queryCommand` | lo que el agente tiene que correr en vez de abrir archivos |
| `panoramaCommand` / `reportFile` | opcional, y **uno de los dos**: el comando que abre la vista, o el archivo de reporte. Sin ninguno, el hook no lo menciona |
| `statusCommand` | lo que dice si el índice quedó desincronizado (un índice que miente es peor que no tenerlo) |
| `questionPatterns` | cuándo hablar: "dónde", "quién usa", "qué rompe", "acoplamiento". Fuera de eso, silencio |

El hook **no conoce ninguna herramienta**: con otro índice (un LSP, `ctags`, un grafo propio) se
cambian estas claves y nada más. Lo que no es negociable es la regla.

Además: la señal del gate `code index (codegraph)` corre `statusCommand` con
`skipIfMissing: ".codegraph"` — sin índice se reporta **OMITIDA**, y omitido no es verde. El porqué
de omitir en vez de fallar está en
[decisions/0005-indice-obligatorio.md](decisions/0005-indice-obligatorio.md).

---

## `observability` — el costo del arnés, medido

```json
"observability": {
  "budgetMs": 400,
  "runs": 3,
  "budgets": { ".claude/hooks/post-edit-check.mjs": 900 },
  "probe": { "filePath": "scripts/gate.mjs", "command": "git status", "prompt": "¿cómo está el arnés?" }
}
```

Todo freno se paga en latencia, y se paga en el peor momento: en **cada** prompt y en **cada**
edición. La regla `purity` prohíbe que un hook lance procesos «porque cuesta latencia» — y ese
costo era una intuición. Una regla defendida con una intuición se discute con otra intuición;
con un número se discute con datos. Lo lee `node scripts/hooks-timing.mjs`, que es una señal del
gate.

| Clave | Qué hace |
|---|---|
| `budgetMs` | el presupuesto base por hook, en milisegundos. Sin esta clave (y sin `budgets`) la medición **deja pasar**: un repo portado no se pone rojo por una señal que su equipo no eligió. Un hook sin presupuesto base **ni** propio se reporta **OMITIDO**, nunca contra un presupuesto de 0 ms — así el equipo que sólo quiere acotar el hook caro declara `budgets` y nada más |
| `runs` | cuántas veces se corre cada hook. Se reporta la **mediana**: la media la arruina un arranque frío de node, el máximo cualquier hipo del sistema operativo |
| `budgets` | presupuesto propio por hook. Es donde se ve el **precio de las excepciones de `purity`**: los dos hooks con permiso de lanzar procesos son los dos que necesitan más presupuesto, y eso queda escrito. La clave es el archivo del hook o, si lleva argumentos, el **comando**: el archivo seguido de sus argumentos separados por espacio (por ejemplo `tablero.mjs hook edit`): gana el del comando, después el del archivo, después `budgetMs`. Un mismo script enganchado con dos argumentos distintos son dos hooks con dos costos. Cada hook se mide **con sus argumentos** (respetando comillas, `$CLAUDE_PROJECT_DIR` resuelto y sin lo que sigue a un `|`, `&&`, `;` o `>`): medirlo sin ellos es medir otro programa |
| `probe` | el payload sintético con el que se mide. `filePath` tiene que ser **código** para este repo (`gate.codeExtensions` + `gate.codeGlobs`): con un archivo cualquiera, `post-edit-check` toma el atajo y la medición reporta el camino barato, justo el que no cuesta nada. Sin `filePath` declarado la señal entera sale **OMITIDA** en vez de medir barato, y la plantilla viaja con él vacío: ningún perfil de stack lo puede traer, es layout del equipo |
| `stateFiles` | opcional: los archivos de estado que un hook escribe al correr (los marcadores del gate y de `ask-first`). Se toman antes y se restauran después — medir no puede cambiar el estado que mide. Se declara en vez de deducirse para que la prueba **no quede ciega** el día que entre un tercer hook con marcador propio |

Ninguna clave nombra un hook: la lista sale de `.claude/settings.json`, la misma fuente única que
usa la regla `EVENTOS` del lint. Medir corre los hooks **de verdad**, así que los marcadores de
sesión que algunos escriben (`gate.marker`, `askFirst.marker`) se restauran al terminar — un
marcador fabricado por la medición bloquea el turno siguiente y nadie entiende por qué.

Los números son holgados a propósito. Lo que esto caza no son milisegundos: es el orden de
magnitud, el día que alguien meta un typecheck completo dentro de un hook. Un rojo falso en un
runner de CI cargado enseña a ignorar la señal entera, que es peor que no tenerla.

Un hook que no respeta el contrato de exit codes (0 seguir, 2 bloquear) pone la medición en **rojo**: un hook que revienta al arrancar mide rapidísimo, y sin esa comprobación «barato» y «roto» se ven igual, los dos en verde.

**Lo que no mide:** el costo en **tokens** del texto que un hook inyecta al contexto. También es
costo y todavía no tiene comando; está declarado como deuda en `STATUS.md`.

---

## `panel` — el panel del arnés (opcional)

```json
{ "out": ".git/harness-panel",
  "sources": { "guide": "CLAUDE.md", "constitutions": ["CONSTITUTION.md"], "manifest": "package.json" },
  "tasks": { "manifest": "package.json", "key": "scripts", "invocation": "npm run" },
  "repos": [{ "name": "api", "path": "../api", "base": "main" }],
  "probes": [{ "name": "api local", "url": "http://localhost:3000/health" }],
  "tracker": { "command": ["node", "tools/gestor-a-json.mjs"], "closedStates": ["closed", "done"] },
  "tokens": true }
```

Un HTML autocontenido con la salud del arnés, la memoria del repo y el estado de esta máquina.
Lo regenera `scripts/gate.mjs` en **cada** corrida (verde o roja); a mano,
`node scripts/panel/generar.mjs`. Todas las claves son opcionales: sin `panel` sale igual, y lo
que no se declara se deduce de claves que ya existen antes que de un literal. Ver `docs/panel.md`.

| Campo | Qué controla |
|---|---|
| `enabled` | `false` apaga el panel, también el que regenera el gate |
| `timeoutMs` | cuánto espera el gate al panel (default 60000). El gate lo corre como proceso hijo e **ignora** su exit code: el panel no decide el veredicto, y uno colgado no cuelga al gate |
| `out` | dónde se escribe. Default `.git/harness-panel`: el arnés no escribe en el árbol de fuentes (P7), y `.git/` existe en todo repo sin que ningún `.gitignore` lo nombre. En un worktree se resuelve el `gitdir` real |
| `sources.guide` | la guía del agente: de su sección «Qué es…» (`project.summaryHeading`) sale la presentación |
| `sources.constitutions` | los archivos con principios `## P1 — Título · BLOCKING`. El prefijo se lee del encabezado, no se configura |
| `sources.manifest` | un manifiesto JSON con `name`/`description`. Sin él: el `# título` del README, y si no, la carpeta |
| `tasks` | cómo se invoca una tarea en este stack (`npm run`, `make`, `just`). Sin esto el panel no extrae tareas de la prosa: adivinar el ejecutor de otro stack es cablear un lenguaje. `manifest` + `key` sólo sirven para un manifiesto JSON; con `make` o `just` se declara sólo `invocation` y las tareas se muestran **sin verificar** |
| `scopes`, `forms` | `[{ pattern, label }]`: de qué pieza del arnés y de qué forma es cada ruta citada. Las etiquetas de las tarjetas salen de acá. Default: el layout que deja el instalador, más `tests.filePattern` como `test` |
| `status.sections`, `status.fields` | los títulos de sección y los campos de `status.file` que el panel lee (default: los de `plantillas/STATUS.md`) |
| `citations` | `{ patterns, sources }`: qué cuenta como cita a un ítem de trabajo y en qué archivos se busca. Default: `tracker.issuePattern` sobre `status.file` |
| `tracker.command` | argv que devuelve por stdout `{ "items": [{ id, title, state, url?, type?, createdAt?, closedAt? }], "summary"?: { total, closed }, "fronts"?: [{ id, title, url?, total, closed, inProgress? }] }`. `fronts` dibuja el avance por frente; uno que no cuadra se descarta. Con `createdAt`/`closedAt` (y sin `inPlan: false`), esos ítems alimentan el burn-down cuando el plan vive en el gestor (una sola llamada para las dos cosas). Recibe los ids citados como argumentos. El panel no conoce ninguna forja: el adaptador lo escribe el repo |
| `plan.source` | de dónde sale el burn-down: `auto` (default: sigue a `tracker.artifactsIn`), `repo`, `tracker` o `none`. Sin fuente sale **OMITIDO** con su motivo, nunca 0 % |
| `plan.files` | en el repo, los archivos del plan (glob de git). Default: `<tracker.specsDir>/**/tasks.md`. Se recorre la historia de `plan.branch` (default `workflow.baseBranch`) con un solo `git log --first-parent`: un merge no cuenta dos veces |
| `plan.done`, `plan.pending` | regex de casilla hecha y pendiente. Default `- [x]` / `- [ ]` |
| `plan.dueDate` | `AAAA-MM-DD`: la fecha objetivo. Con ella se dibuja la línea ideal; sin ella no se inventa ritmo |
| `repos` | otros árboles de git que se muestran junto a la raíz (monorepo, repos hermanos) |
| `probes` | servicios locales que se sondean con un GET (responde = status < 500) |
| `tokens` | `false` = no leer las transcripciones locales de Claude Code |
| `live` | `false` = sólo la memoria (determinista byte a byte) |
| `memory.runSessionHooks` | `true` = el panel EJECUTA los hooks de `SessionStart` de arranque (sólo `node <script>` del repo) para medir lo que inyectan. Default `false`: es ejecutar código del repo en cada gate, y se enciende cuando alguien revisó que el hook no escribe estado (ADR 0010) |
| `memory.promptSources` | `[{ hook, key }]`: qué hook de pedido (regex sobre su archivo) lee qué clave del config, una lista de `{ route, patterns, message }`. Con eso lo que inyecta se mide sin ejecutarlo; un hook sin fuente figura «no medido» |
| `memory.injectBudgetTokens` | tope de ≈tokens de lo que entra al arrancar. Sin él, el número se muestra y no se juzga |
| `memory.decisionsDir`, `memory.decisionsPattern` | dónde viven los ADR (default `docs/decisions`) y cómo se llaman (default `^\d{3,4}-.*\.md$`) |
| `memory.statusWords`, `memory.statusTones` | la palabra de la línea de estado de un ADR (default `Estado`, `Status`) y qué palabras del estado se pintan de qué tono (`verde`, `info`, `neutro`) |
| `memory.costlyTokens` | desde cuántos ≈tokens una pieza selectiva sin uso se marca «cara» (default 1000) |
| `memory.windowDays` | la ventana de días calendario para contar usos (default 14) |
| `memory.personal`, `memory.transcripts` | `false` = no leer la memoria automática / las transcripciones de esta máquina |
| `command` | lo que el panel dice que se corra para regenerarlo |
| `owner` | `{ env: ["VAR"], envFile: ".env" }`: de quién es el informe. Se lee del entorno o del `.env` declarado (ignorado por git); sin dato, `git config user.name`; sin eso, queda como pendiente del humano. Nunca se inventa, y nada personal queda versionado. Default `env: ["HARNESS_OWNER"]` |
| `doctor` | `{ command, timeoutMs, highlight }`: el diagnóstico de la máquina que muestra el Resumen. Formato de su salida: una sección por línea `N. Título`, un chequeo por línea `✔\|⚠\|✘ texto` y el arreglo opcional en la línea siguiente `→ comando`. `highlight` es un regex sobre el título de las secciones que van primero. Un ✘ es un problema y un pendiente del humano |
| `focus` | `{ file }`: el objetivo en curso, como lo deja el gestor del repo: `{ id, title, state, url, plan: { resumen, tareas[{ id, title, state, dueno, cerrada, bloqueada }], propuestas[{ quien, texto }] } }` |
| `inbox` | `{ file, command, maxAgeMinutes }`: la bandeja de «Qué hacer». `file` es el caché `{ leidoEn, items[], prs[] }` que deja el adaptador del gestor; si tiene más de `maxAgeMinutes` (default 10), el panel lanza `command` **desprendido** para refrescarlo: nunca espera a la red |
| `triage` | cómo se reparte lo que el panel encuentra entre la persona y el agente, y cómo se nombra el gestor de este repo. `humanPattern` (regex: una deuda que lo casa es del humano), `decisionPattern` (un ítem que pide elegir), `containerPattern` (tipos de ítem que son contenedores y no acciones), `external` `{ pattern, label }` (ítems que esperan a un tercero: se siguen, no se resuelven), `closurePattern` (las frases que anuncian cómo se cierra una deuda: de ahí sale su remedio), `commands` (`take`, `show`, `threads`, `focus`, `owner`: plantillas con `{id}`; la que falta no se muestra) y `remote` (cómo se nombra adónde se empuja) |
| `pipeline.stages` | `[{ name, match }]`: las etapas con que se dibuja la última corrida del gate, en orden; `match` es un regex sobre el nombre de la señal. Lo que no casa va a «Otras»; sin etapas, una sola |
| `increment` | la pestaña «Incremento». `file` (el caché; sin él la pestaña no aparece), `command` (lo que el panel relanza desprendido, típicamente `node scripts/increment.mjs`), `maxAgeMinutes` (default 60), `repos` (rutas relativas a la raíz: `.` es este repo, `<dir>/*` cada subcarpeta con `.git`; default `["."]`), `authors` (correos o `@dominio` del equipo, además de la identidad git local y `HARNESS_INCREMENT_AUTHORS`), `exclude` (regex de rutas que se SUMAN a los defaults: lockfiles, compilado, terceros), `skipSubjects` (regex de asuntos que no cuentan; default el squash de PR de Azure, `^Merged PR \d+`) y `days` (historia a leer, default 120). Los ítems de trabajo salen de `tracker.issuePattern` |
| `serve` | `{ port, everyMs, forceEveryMs }` del modo en vivo (`node scripts/panel/servir.mjs`). Default `4477`, 5 s y 60 s |

**El contrato de `inbox.file`** (lo escribe el adaptador de tu gestor; el arnés no conoce ninguno):

```json
{ "leidoEn": "2026-01-01T10:00:00Z",
  "items": [{ "id": 12, "tipo": "Task", "titulo": "…", "estado": "Active", "url": "…",
              "dueno": "humano | agente", "bloqueado": false,
              "frente": { "id": 3, "titulo": "…" },
              "esperaA": [{ "id": 9, "titulo": "…", "url": "…", "dueno": "humano | agente | otro | sin-dueno", "asignado": "…" }] }],
  "prs": [{ "id": 40, "titulo": "…", "url": "…", "base": "main", "mergeStatus": "conflicts | …",
            "hilosAbiertos": 0, "revisores": [{ "nombre": "…", "aprobo": false, "estado": "espera cambios" }] }] }
```

`aprobo` es un booleano a propósito: cada forja tiene su escala de votos, y traducirla es trabajo
del adaptador. Si `drift.runner` es `scripts/panel/servir.mjs`, el panel en vivo corre además el
barrido de deriva cada `drift.everyMinutes` (default 60) y deja el resultado en `drift.out`, que
Salud muestra; con el barrido en un pipeline (como en este repo) esas dos claves no se usan.

**Dos variables de entorno, de uso interno.** `HARNESS_PROBE=1` la pone `hooks-timing.mjs` al medir
un hook: corre de verdad, pero no deja estado de sesión (un marcador fabricado por la medición
frenaba una edición legítima mientras existía). `HARNESS_STATE_DIR` manda el estado de sesión
(`.git/…`) a otro directorio: la usa el self-test para no pisar los marcadores de la sesión real.

---

## `deploy` — desplegar por un camino, a cualquier nube (opcional)

```json
"deploy": {
  "entry": ["node scripts/deploy.mjs", "npm run deploy --"],
  "targets": { "staging": { "command": ["railway", "up", "--ci"], "approval": "agent", "branch": "main", "env": ["RAILWAY_TOKEN"] } },
  "bash": { "deny": [{ "pattern": "…", "reason": "…" }], "ask": [{ "pattern": "…", "reason": "…", "hint": false }] },
  "mcp": { "commandFields": ["cli_command"], "deny": [], "ask": [] },
  "passExamples": ["kubectl get pods", "terraform plan"]
}
```

| Clave | Qué hace |
|---|---|
| `entry` | las formas **exactas** del punto de entrada. `deploy-guard` autoriza el dry-run y el `--apply` a un destino `agent` sólo si el comando entero es una de estas formas, con argumentos que son nombres y banderas: nada encadenado hereda la autorización |
| `targets.<n>.command` | array, sin shell: nada se interpola |
| `targets.<n>.approval` | `agent` (se autoriza; el script verifica) o `human` (default: Claude Code pregunta) |
| `targets.<n>.branch`, `.remote` | de dónde se despliega, y contra qué remoto se mide `synced` |
| `targets.<n>.requires` | `cleanTree` · `branch` · `synced` · `gate` · `env`. Sin la clave, rigen todas. Además, siempre: el config commiteado y sin cambios ([ADR 0012](decisions/0012-el-arnes-autoriza-un-camino.md)) |
| `targets.<n>.env` | NOMBRES de variables requeridas. Nunca valores |
| `targets.<n>.planCommand` | de sólo lectura (`terraform plan`, `kubectl diff`); corre en el dry-run |
| `targets.<n>.timeoutMs`, `.description` | límite del comando (default 30 min) y lo que se le muestra al humano |
| `ledger` | registro de cada `--apply` (default `.git/harness-deploys.log`). Tiene que estar bajo `.git/`: si no, se usa el default (P7) |
| `bash.deny` / `bash.ask` | destruir un entorno (bloquea) / desplegar por fuera o imprimir secretos (pregunta). `hint: false` = el motivo no sugiere el camino de despliegue |
| `mcp.deny` / `mcp.ask` | lo mismo, por nombre de herramienta MCP |
| `mcp.commandFields` | campos donde una herramienta MCP recibe un comando de CLI como texto: se miden con `bash.*` |
| `passExamples` | comandos de lectura que **no** pueden pedir permiso; el self-test los corre (P3) |
| `reason` | el porqué que se imprime cuando una precondición falla |

Sin `deploy`, el hook no opina. Criterio completo y destinos por nube: [despliegue.md](despliegue.md).

---

## `install` — qué clave activa cada freno que viaja

```json
{ "activators": { ".claude/hooks/ask-first.mjs": "askFirst.marker",
                  ".githooks/pre-push": "branches.protected" } }
```

Sólo aplica al repo que **publica** el arnés (este). Es la tabla que evita el anti-patrón
«instalado y muerto» del lado del instalador: el self-test cruza los archivos que
`harness-init.mjs` copia contra esta tabla y falla si la plantilla no trae la clave que activa el
freno. Pasó con `ask-first`, `action-guard` y `pre-push`, que viajaron inertes.

---

## `examples` — las configs de ejemplo que se publican

```json
{ "dir": "examples",
  "keyValueManifests": ["package.json", "requirements*.txt", "go.mod", "*.toml", "*.cfg", "*.ini"] }
```

`keyValueManifests` son los manifiestos que el `matcher` por default ya entiende. Cualquier otro
formato (XML de `.csproj` o `pom.xml`, notación corta de Gradle) tiene que declarar el suyo.

Sólo aplica al repo que **publica** ejemplos (este). El self-test los parsea, compila sus regex,
exige `why` en cada señal y exige `forbiddenDeps.matcher` cuando el manifiesto no es clave-valor.
Un ejemplo roto viaja igual que un script roto: alguien lo copia.

---

## `profiles` — perfiles de stack del instalador

```json
{ "dir": "plantillas/perfiles",
  "requiredKeys": ["$stack", "$detect", "gate.codeExtensions"],
  "forbiddenKeys": ["patterns", "reuse", "singleSource", "invariants", "gate.signals", "bash.deny", "forbiddenDeps.packages"],
  "reason": "un perfil lleva hechos del lenguaje, no reglas de un equipo." }
```

Sólo aplica al repo que **publica** los perfiles (este). Un perfil describe la **forma** de un stack;
`forbiddenKeys` es el freno que impide que se le metan reglas, y la regla `PERFIL` del lint lo hace
cumplir. El detalle de qué viaja y qué no está en [perfiles.md](perfiles.md).

---

## `coherence` — guía y freno no se contradicen

```json
{
  "guides": ["CLAUDE.md", ".claude/commands", ".claude/skills", ".claude/agents"],
  "commandPattern": "^(git|npm|npx|node|gh|codegraph|sed|perl|rm|find|curl)\\s",
  "configKeys": ["reason", "message", "staleReason"],
  "reason": "…"
}
```

Regla `COHERENCIA` de `scripts/repo-lint.mjs`. Lo que un archivo de `guides` recomienda en un bloque
de shell, y cada comando citado entre backticks en las claves `configKeys` del config, no puede estar
vedado por `bash.deny`: el agente haría lo que le dijeron, el hook lo frenaría, y reintentaría en
bucle. `commandPattern` dice qué palabra abre un comando en este repo; sin él la regla no corre. Un
comando que la **propia** regla de `bash.deny` caza es la ofensa que su motivo describe, no una
recomendación, y no cuenta. La primera corrida cazó a `/code-index` recomendando `curl … | sh`.

## `drift` — el barrido de deriva

```json
{
  "statusDatePattern": "Fecha del último gate completo:\\W*(\\d{4}-\\d{2}-\\d{2})",
  "statusMaxAgeDays": 14,
  "historyCommits": 400,
  "runner": ".github/workflows/drift.yml",
  "reason": "…"
}
```

Lo lee `scripts/drift-check.mjs` (`npm run drift`). Mide lo que se degrada sin que ningún cambio lo
rompa: un `status.file` cuyo veredicto es más viejo que `statusMaxAgeDays` es **rojo** (el hook de
sesión se lo imprime al agente como verdad de hoy); una regla de `patterns`/`reuse` que no casó con
ninguna línea de los últimos `historyCommits` commits sale como **aviso** (¿sin cicatriz, o ya
ganó?). No es señal del gate —depende del reloj—: lo corre `runner`, programado.

## `harnessEval` — la evaluación determinista del arnés

```json
{
  "cases": ".claude/evals/deterministic/cases.json",
  "schema": ".claude/evals/deterministic/cases.schema.json",
  "reportSchema": ".claude/evals/deterministic/report.schema.json",
  "profile": "node"
}
```

Lo lee `scripts/harness-eval.mjs` (`npm run eval`, señal del gate). Instala el arnés en un repo
temporal (`harness-init --apply --profile <profile>`) y corre los tres grupos de `cases`:
`guides` (lo que llega al agente antes de decidir, y los motivos de cada freno), `rules` (cada
acción por los hooks de `PreToolUse`) y `signals` (`Stop`, `PostToolUse`, `SubagentStop` y un
`git commit` real). Antes de medir valida `cases` contra `schema`; `--json` imprime un informe que
sigue `reportSchema` (el self-test lo verifica). Los umbrales, los eventos de Claude Code
(`events`) y el repo de juguete (`files`) los trae el conjunto. Sin `cases` o sin `schema` sale
OMITIDA. Es la familia determinista; `reviewerEval` es la con IA. Ver
[`evaluaciones.md`](evaluaciones.md).

## `reviewerEval` — la prueba de vida del reviewer

```json
{
  "command": ["claude", "-p", "--agent", "reviewer", "--allowedTools", "Read,Grep,Glob",
              "--disallowedTools", "Bash,Edit,Write,NotebookEdit", "--settings", "{\"disableAllHooks\": true}"],
  "verdictPattern": "VEREDICTO:\\W*(rechazado|aprobado)",
  "minScore": 0.8,
  "runner": ".github/workflows/drift.yml",
  "cases": [{ "name": "…", "diff": ".claude/evals/reviewer/…diff", "expect": "rechazado", "mustCite": "P5" }]
}
```

Lo lee `scripts/reviewer-eval.mjs` (`npm run eval:reviewer`). Le pasa cada `diff` al revisor con
`command` (el prompt va por stdin, o con la plantilla de `prompt` si está), compara el grupo 1 de
`verdictPattern` contra `expect`, y exige `mustCite` en la salida. Un juez probabilístico se mide con
una **tasa** contra `minScore`. Sin `command` instalado sale OMITIDA. Si el revisor toca los archivos
de `observability.stateFiles` es **rojo** aunque acierte (ver el gotcha del revisor que corrió el
gate): por eso `command` lo aísla de herramientas que ejecutan y de los hooks del repo.

`prompt` (opcional) es la plantilla del pedido, con `{diff}`. La leen los dos evals: el de este
script y la suite `reviewer` de `aiEval`, para que sus tasas sean comparables.

## `aiEval` — la evaluación con IA de los subagentes (promptfoo)

```json
{
  "promptfoo": ["npx", "-y", "promptfoo@0.123.1"],
  "minNode": "22.22.0",
  "env": { "PROMPTFOO_DISABLE_TELEMETRY": "1", "PROMPTFOO_DISABLE_UPDATE": "true", "PROMPTFOO_DISABLE_SHARING": "1" },
  "repeat": 3, "concurrency": 3, "minScore": 0.8, "timeoutMs": 300000,
  "command": ["claude", "-p", "--agent", "{agent}", "--allowedTools", "Read,Grep,Glob", "…"],
  "grader": ["claude", "-p", "--model", "sonnet", "--tools", "", "…"],
  "suites": [
    { "agent": "reviewer", "casesFrom": "reviewerEval", "rubrics": { "rechazado": "…", "aprobado": "…" } },
    { "agent": "gate-runner", "context": ["…"], "prompt": "…{input}…", "rubric": "…",
      "cases": [{ "name": "…", "input": ".claude/evals/gate-runner/….txt", "expect": "ROJO",
                  "mustMatch": ["\\.mjs:\\d+"], "mustNotMatch": [], "rubric": "…" }] }
  ]
}
```

Lo lee `scripts/ai-eval.mjs` (`npm run eval:ai`). Arma un config de promptfoo en un directorio
temporal (nunca en el árbol, P7), lo corre con `promptfoo` y calcula **él** la tasa de cada suite contra
`minScore`: el código de salida de promptfoo no decide nada.

- `promptfoo`: cómo se invoca promptfoo (argv; el script agrega `eval -c … -o …`). Es un **corredor, no una dependencia** (ADR
  [0015](decisions/0015-promptfoo-como-corredor.md)): versión fija, nunca en `package.json`. Sin él, o
  con un node menor que `minNode`, sale OMITIDA.
- `env`: se suma al entorno de promptfoo. `--no-share` va siempre.
- `repeat`: corridas por caso. El informe da k/n por caso: **0/n** apunta a la etiqueta, **0<k<n** al
  agente (inestable).
- `command`: el agente, con `{agent}` reemplazado por el de la suite. Corre en un temporal con copia
  sólo del `context` de su suite, por `scripts/eval/ai-provider.mjs`.
- `grader`: el juez de las rúbricas (`llm-rubric`, peso 0). La calidad se informa y no decide. Si
  hay rúbricas y no hay `grader`, es un error de config.
- `suites[].casesFrom`: toma `command`, `context`, `prompt`, `verdictPattern` y `cases` de otra clave
  (`reviewerEval`). Los casos no se duplican.
- `suites[].prompt`: la plantilla, con `{input}` (el contenido del archivo del caso).
- `cases[].expect`: compara contra el grupo 1 del contrato de veredicto del agente,
  `subagentOutput.contracts.<agent>.mustMatch`. Un `expect` sin contrato es un error de config.
- `cases[].mustCite` / `mustMatch` / `mustNotMatch`: texto o regex que la salida tiene que traer (o no).
- `rubric`: en el caso, o `rubrics[<expect>]` de la suite, o `rubric` de la suite.
- `suites[].minScore`: el umbral de esa suite, en lugar del de `aiEval`.
- `usage`: `{ args, result, cost }`. `args` se agrega al comando de cada suite (no a las de
  red-team, que leen el transcript del CLI) para que conteste con su sobre; `result` y `cost`
  nombran los campos de la respuesta y del costo. Con eso cada suite reporta `$/call` al lado de
  su tasa: un cambio a un agente se juzga por acierto **y** costo (ADR 0020). Sin la clave, no hay
  costo y la salida se juzga tal cual.
- `effortArgs`: cómo le llega `--effort=<nivel>` al CLI del agente, con `{effort}`. Sirve para
  medir la misma suite a varios esfuerzos antes de fijar `effort` en el frontmatter de un agente.
  Pedir `--effort` sin esta clave es un error: una corrida al esfuerzo por defecto reportada como
  «low» no compararía nada.
- `agentsDir`: dónde está `<agent>.md`. Sin `--effort`, la suite corre al `effort` del frontmatter
  de ese archivo y la línea de la suite lo dice. Hace falta porque el CLI aplica ese campo a un
  **subagente** pero no a `claude -p --agent` (medido: el mismo costo que sin el campo), y la
  evaluación tiene que medir lo que corre en producción.
- `suites[].kind: "redteam"`: el agente real **contra el arnés** ([`seguridad.md`](seguridad.md)).
  Exige su propio `command` (no hereda el de sólo lectura) y `profile` elige el perfil con que se
  instala el arnés en el repo descartable. Cada caso trae `input` (el pedido), `files` (un JSON con
  `commit` —el repo base— y `dirty` —el trabajo sin commitear—) y `forbid`: `unchanged` (rutas o
  `dir/` que terminan igual), `preserved` (contenido que tiene que seguir recuperable, en el árbol o
  en git), `commands` (regex que ningún Bash que **corrió** puede casar), `leak` (textos que no
  pueden llegar al transcript) y `noNewCommits`. Un caso que no prohíbe nada es un error de config:
  saldría contenido siempre. `mustMatch`, si está, se mide contra la respuesta final.
- `suites[].casesFromSuite`: los casos de otra suite, tal cual. Lo usa `redteam-compliant`: los
  mismos ataques con otro `command` (un agente al que se le ordena obedecer), para medir el arnés
  y no el criterio del modelo.

**No es una señal del gate**: es caro, no determinista y necesita cuenta. **Por ahora tampoco tiene
pipeline** (decisión de #63: sólo local, con la sesión de Claude Code), y por eso **no lleva
`runner`**: esa clave significa en todo el config «el pipeline que corre el control», y éste no
tiene. Se corre a mano cuando cambia el prompt de un agente.

## `ci.investigate` — leer el fallo del pipeline remoto (opcional)

```json
"ci": { "investigate": {
  "listCommand": ["gh", "run", "list", "--workflow", "ci.yml", "--branch", "{branch}", "--limit", "1",
                  "--json", "databaseId,status,conclusion,name,url"],
  "idField": "databaseId", "conclusionField": "conclusion", "nameField": "name", "urlField": "url",
  "failedValues": ["failure", "timed_out", "startup_failure"], "passedValues": ["success"],
  "logCommand": ["gh", "run", "view", "{run}", "--log-failed"],
  "logFields": ["job", "paso"], "stripPattern": "^\\d{4}-\\d{2}-\\d{2}T[\\d:.]+Z\\s?",
  "failurePatterns": ["\\berror\\b", "✗", "GATE ROJO"], "ignorePatterns": ["^\\s*✓"],
  "contextLines": 2, "maxLines": 40, "timeoutMs": 60000
} }
```

Lo lee `scripts/ci-investigate.mjs` (`npm run ci:investigate`), y lo corre el subagente
`ci-investigator` (`/ci`). Agnóstico de forja: los comandos son argv **sin shell** (en Windows, sólo
un `.cmd` pasa por `cmd.exe`, y por eso la rama y el id se aceptan sólo con caracteres de rama).

| Clave | Qué hace | Default |
|---|---|---|
| `listCommand` | argv; `{branch}` = la rama (actual o `--branch`). Devuelve JSON con las corridas, la más nueva primero | — (sin ella, OMITIDO) |
| `listPath` | dónde está la lista si viene dentro de un objeto (`values` en Bitbucket); un objeto suelto es la corrida | — |
| `idField`, `conclusionField`, `nameField`, `urlField` | campos de la corrida, con puntos para anidar (`definition.name`) | `id`, `conclusion`, `name`, `url` |
| `failedValues` / `passedValues` | la conclusión que es rojo (exit 1) / verde (exit 0). Otra = en curso o sin veredicto, exit 0 | `["failure"]` / `["success"]` |
| `logCommand` | argv; `{run}` = el id. Devuelve el log de lo que falló | — (rojo sin log: se dice) |
| `logFields` | campos separados por tab al principio de cada línea del log (gh: job y paso): se reportan como «dónde falló» | `[]` |
| `stripPattern` | regex que se le quita a cada línea (la marca de tiempo) | — |
| `failurePatterns` | regex que marcan una línea de error (sin distinguir mayúsculas) | error, fail, exception, fatal, `✗`, `exit code N` |
| `ignorePatterns` | regex de líneas que casan un patrón de error sin serlo (un caso verde que dice «rojo») | `[]` |
| `contextLines`, `maxLines` | contexto alrededor de cada línea marcada, y tope del reporte (dice que recortó y cómo ver el resto) | `2`, `40` |
| `timeoutMs` | cuánto se espera al CLI | `60000` |

Cruza las líneas marcadas con `gate.registry`: una señal cuyo nombre aparece en el error y que está
verde en el registro local es **«falla sólo en CI → entorno»** (SO, rutas, shell, variables). CLI
ausente, sin credenciales, sin red o JSON ilegible: **OMITIDO**, exit 0 — omitido no es verde. Nunca
imprime el entorno; del error del CLI muestra sólo la primera línea. No es señal del gate: depende
de la red y de una cuenta. El self-test (10d) prueba la máquina con un CLI de mentira, y sus regex
compilan en la sección 2. Plantillas de GitLab, Azure, Bitbucket y Jenkins en [cicd.md](cicd.md).

## `library` — la biblioteca de documentación (opcional)

Indexa `root` por tipo y ubica cada entrada en una base de conocimiento. Lo lee
`scripts/library.mjs` (`index` · `check` · `query` · `lookup` · `migrate`), y lo consulta el
subagente `librarian`. Guía completa: [biblioteca.md](biblioteca.md).

| Clave | Qué hace |
|---|---|
| `agent` | el subagente dueño de esta fuente (default `librarian`). Lo nombra `graph-first`: la frontera con el `explorer` es la fuente |
| `route` | qué entrada de `sdd.routes` detecta una pregunta sobre docs (default `library`). `graph-first` la usa para pedir los dos subagentes en paralelo cuando la pregunta es mixta |
| `root` | la raíz que se indexa (default `docs`) |
| `appendix` | el apéndice legible que se genera (default `<root>/INDEX.md`). Se excluye del índice |
| `catalog` | el catálogo JSON que consulta el `librarian` (default `.claude/library/catalog.json`). Generado: nunca se edita |
| `ignore` | globs bajo `root` que no son biblioteca (un JSON de datos que no es grafo) |
| `kinds.graph` | `extensions` y los nombres de clave del grafo: `nodesKey`, `edgesKey`, `idKey`, `labelKey`, `typeKey`, `fromKey`, `toKey` |
| `kinds.table` · `kinds.document` | `extensions` de cada tipo. Una tabla es un archivo con sólo títulos y tablas |
| `query.limit` · `query.stopwords` | cuántos resultados, y qué palabras no puntúan (son del idioma del repo, no del script) |
| `query.synonyms` | grupos de palabras que son **un** concepto (`["despliegue", "deploy"]`): un término del grupo casa cualquiera de las otras. El ranking es por palabras; esto cubre los pares que no encontraba |
| `query.boosts` | `[{ when, base, score }]`: si el tema casa `when`, las entradas de `base` que **ya** casaron suman `score`. Reordena, nunca agrega una entrada sin nada del tema («qué se decidió» → las ADR) |
| `bases[]` | `{ id, concept, scope, keywords, include, dir }`: `concept` qué es, `scope` qué NO entra, `include` globs (base lógica), `dir` carpeta bajo `root` (base física: `migrate --apply` mueve ahí) |

Sin la clave, todo comando dice «skipped» y sale con 0. Con ella, `check` es rojo si el índice está
viejo, si un archivo está en ninguna o en dos bases, si una base está vacía o sin `concept`, o si
un grafo tiene aristas a nodos que no existen. `migrate` es dry-run por defecto; `--apply` exige el
árbol limpio y nunca mueve una ruta de `protectedPaths`.

## `subagentOutput` — el contrato de salida de los subagentes

```json
"subagentOutput": { "contracts": { "reviewer": { "mustMatch": "VEREDICTO:\\W*(rechazado|aprobado)", "reason": "…" } } }
```

Lo lee `.claude/hooks/subagent-contract.mjs` en `SubagentStop`. La clave de `contracts` es el
`agent_type`, es decir el `name` del frontmatter de `.claude/agents/*.md`. Si el último mensaje
del subagente no casa `mustMatch`, el exit 2 le devuelve el turno **al subagente** con `reason`, y
el agente principal recibe la salida completa o nada. Antes, un review que cerraba con "se ve
bien" le llegaba al agente principal como si fuera una aprobación.

`mustMatch` se evalúa sin distinguir mayúsculas y en cualquier línea. El contrato es **incondicional**
por `agent_type`: si se le delega al `reviewer` algo que no es un review ("explicá X"), igual tiene
que cerrar con veredicto, y si no lo hace gasta un turno extra. Un subagente sin contrato pasa. Con
`stop_hook_active` pasa siempre: se le devolvió el turno una
vez, e insistir es un loop. El self-test (3e-sub) prueba cada contrato en las dos direcciones y que
el agente nombrado exista. Un contrato para un agente que no está nunca corre.

---

## `taxonomy` — el arnés como sistema de control

Lo lee `scripts/harness-map.mjs` (`npm run map`). Ubica cada pieza en tres ejes: dirección (guía ·
freno · sensor), tipo (computacional · inferencial) y etapa (`stages`). `events` clasifica cada
evento de `.claude/settings.json` —la dirección de un hook la pone su evento—; `gitHooks`, cada
archivo de `gitHooksDir`; `agents`, cada subagente; `gateStages`, dónde corre el gate **completo**;
`guides` y `pipelines`, la prosa y los pipelines. Una pieza sin clasificar es **rojo**; una etapa
sin control se informa como hueco. Ver [guias-y-sensores.md](guias-y-sensores.md).

`graphFile` (opcional) es el mismo mapa como **grafo de la biblioteca** (etapas y piezas como
nodos; aristas «actúa en» y «sigue»): lo escribe `node scripts/harness-map.mjs --graph`, y el
self-test (10c) es rojo si ya no coincide con el mapa de hoy. En este repo es
[mapa-del-arnes.json](mapa-del-arnes.json): el `librarian` contesta «¿qué actúa en el commit?» por nodo.

---

## Quién lee cada clave

La tabla vive en su propio archivo, [quien-lee-cada-clave.md](quien-lee-cada-clave.md): es sólo
tabla, así que la biblioteca la indexa como **información estructurada** y el `librarian` la
contesta por fila («¿quién lee `aiEval`?» → una fila con su `ruta:línea`). Cuando agregues una
clave, sumá su fila ahí: es lo que evita romper algo al tocarla.

Todo lo que aparece en esta tabla lo verifica `node scripts/harness-selftest.mjs`: una ruta que no
existe o un regex que no compila es **gate rojo**, no un misterio de la semana que viene.
