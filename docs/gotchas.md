# Gotchas — lo que ya nos costó horas

Formato fijo: **síntoma observable → causa raíz → regla → mecanismo que la hace fallar**.
Se escribe en el momento en que se paga, no "cuando haya tiempo" (`/lesson <incidente>`).

La línea `Mecanismo:` es obligatoria y la exige el lint (regla INCIDENTE): sin ella la entrada es
prosa que se va a volver a pagar. Si no hay mecanismo, **se escribe así**, con el motivo — un hueco
declarado se puede cerrar; uno tácito, no.

Estos son incidentes reales de construir y portar este arnés. Sirven de ejemplo del formato y,
varios, de advertencia concreta para quien lo instale en su repo.

---

### GOTCHA: en Windows un worktree dentro de la raíz se veía afuera

Síntoma: CI rojo sólo en `gate (windows-latest)`: el caso 3g-wt del self-test esperaba exit 1 de
         `worktree-check` con un worktree visible dentro de la raíz, y salió 0. Verde en macOS y Linux.
Causa:   la carpeta temporal del runner llega con el nombre corto 8.3 (`C:\Users\RUNNER~1\…`).
         `fs.realpathSync` lo deja así y `git worktree list` reporta el nombre largo
         (`C:/Users/runneradmin/…`): `path.relative` daba una ruta con `..` y el worktree «estaba
         afuera».
Regla:   para comparar rutas propias con rutas que reporta git, `fs.realpathSync.native`, que en
         Windows expande los nombres 8.3.
Mecanismo: el caso 3g-wt del self-test, que corre en la matriz de CI con `windows-latest`: lo cazó
         en el PR #76 y vuelve a ponerse rojo si la comparación pierde el `.native`.

### GOTCHA: el gate corrido desde un worktree no dejaba su registro

Síntoma: `no pude escribir el registro .git/harness-gate.json: EEXIST … mkdir '<worktree>/.git'` al
         final de cada gate verde en un worktree; lo que lee ese registro (el deploy, el panel) no veía
         la corrida.
Causa:   `gate.mjs` y `deploy.mjs` armaban la ruta con `path.join(REPO_ROOT, rel)`. En un worktree
         `.git` es un ARCHIVO (`gitdir: …`), así que `.git/harness-gate.json` no se puede crear.
         El gate no se ponía rojo —un registro que no se escribe es un panel con menos datos—, así
         que el aviso pasaba como ruido.
Regla:   toda ruta `.git/…` declarada en el config se resuelve con `rutaDeEstado`, no con `path.join`.
Mecanismo: caso 11g-bis del self-test: un worktree real corre el gate y el registro tiene que quedar
         en su gitdir, sin el aviso (rojo sin el cambio, verificado).

### GOTCHA: un worktree dentro de la raíz del repo puso el gate rojo lejos de la causa

Síntoma: el gate rojo con un `docs-linkcheck` de más de mil problemas, todos bajo las carpetas de
         dos worktrees, mientras `STATUS.md` seguía diciendo VERDE.
Causa:   se crearon worktrees **dentro** de la carpeta del repo. Los `.gitignore` y la lista de
         ignorados de los docs no los nombraban, así que cada escaneo del repo leyó las copias como
         documentos propios. El gate mostró el síntoma (enlaces rotos), nunca la causa.
Regla:   el worktree vive **fuera** de la raíz del repo, o dentro de una carpeta que `.gitignore`
         esconde ([worktrees.md](worktrees.md)).
Mecanismo: la señal «worktrees out of sight» del gate (`scripts/worktree-check.mjs`) recorre
         `git worktree list` y es roja por cada worktree bajo la raíz que git no ignora, con el
         caso 3g-wt del self-test. Cerró el hueco cuando `/code` empezó a crear worktrees por diseño.

### GOTCHA: un `cd` del agente apagó todos los hooks sin bloquear nada

Síntoma: en una sesión de un repo portado cada hook salió con `Cannot find module
         '<repo>/web/specs/<feature>/.claude/hooks/gate-stop.mjs'` y la etiqueta «non-blocking status code»;
         los frenos dejaron pasar todo durante varios turnos (2026-10-21).
Causa:   `settings.json` declaraba cada hook como `node .claude/hooks/<hook>.mjs`, relativo. Claude Code corre el hook desde
         el cwd de la SESIÓN, y un `cd` del agente a una subcarpeta lo movió. MODULE_NOT_FOUND es exit 1,
         y exit 1 no bloquea: el freno falla abierto, en silencio.
Regla:   todo hook declarado se ancla a la raíz con `node "$CLAUDE_PROJECT_DIR"/<ruta>`.
Mecanismo: self-test §1 «los hooks declarados no dependen del cwd de la sesión» (rojo con un comando
         relativo, con su cebo); `scripts/eval/hooks.mjs` resuelve la variable como lo haría el shell.

### GOTCHA: escribir la config del arnés dispara el propio arnés

Síntoma: crear `.claude/harness.config.json` con un heredoc del shell muere con
         `COMANDO BLOQUEADO … Motivo: saltarse los hooks de verificación está prohibido`.
Causa:   el archivo de config **contiene** los patrones que él mismo prohíbe. El guard mira la
         línea de comandos completa, y un heredoc mete el contenido del archivo dentro de esa línea.
Regla:   los archivos de config del arnés se escriben con la herramienta de edición del agente,
         nunca por heredoc del shell. Y los patrones sensibles se escriben con una clase de un
         carácter (`--no-ver[i]fy`) para que el archivo no se cace a sí mismo al ser leído.
Mecanismo: el propio `bash-guard.mjs` — el incidente ES el mecanismo funcionando. Queda escrito
         acá porque el mensaje de bloqueo no explica *por qué* apareció al escribir la config.

### GOTCHA: el hook instalado que nunca corre

Síntoma: una herramienta dice "hook instalado", el archivo existe en `.git/hooks/`, y no se ejecuta
         nunca. Ninguna señal falla: simplemente no pasa nada.
Causa:   el repo setea `core.hooksPath=.githooks`, así que git **ignora** `.git/hooks/` por
         completo — que es exactamente donde escriben los instaladores automáticos.
Regla:   todo hook de git vive en `.githooks/` y se versiona. Después de instalar cualquier
         herramienta que "agregue un hook", verificar `git config core.hooksPath`.
Mecanismo: el hook `SessionStart` avisa en cada sesión si `core.hooksPath` no vale `.githooks`.

### GOTCHA: el freno que bloquea de más termina desactivado a mano

Síntoma: alguien comenta una regla del config, o el equipo empieza a pedir excepciones para trabajo
         legítimo. Semanas después el arnés entero tiene fama de estorbo.
Causa:   se probó que la regla **muerde** y no que **no muerde de más**. Un patrón demasiado ancho
         —por ejemplo `console\.log\(` sin excluir los tests— bloquea trabajo correcto.
Regla:   toda regla nueva se valida con dos comandos, no uno: el self-test (¿muerde?) y el lint
         completo del repo (¿el repo sigue pasando?).
Mecanismo: el self-test incluye casos de "deja pasar lo inocente" (un archivo normal, un
         `git status`), y el gate corre el lint sobre el repo entero.

### GOTCHA: el índice derivado que contesta con datos viejos

Síntoma: el agente responde con confianza sobre código que ya se cambió; nada falla.
Causa:   un derivado que el agente consulta (grafo del repo, índice de símbolos, caché) quedó atrás
         del HEAD y **igual contesta**: con menos verdad y sin avisar. Es la peor clase de error
         porque no tiene síntoma.
Regla:   todo derivado que el agente consulte necesita dos señales: **frescura** (¿para qué commit
         está construido?) y **tamaño** (¿se encogió respecto de su línea base?). La frescura se
         mide sellando el sha indexado y comparándolo contra HEAD, no por reloj: medir por tiempo
         da falsos rojos.
Mecanismo: en este repo, ninguno ejecutable — no hay derivados. Queda escrito porque es la trampa
         que más cuesta al portar el arnés a un repo grande, y el config lo prevé (`postCommit`,
         `graph`).

### GOTCHA: el arnés escribiendo temporales dentro del árbol de fuentes

Síntoma: con el servidor de desarrollo vivo, el build muere con `ENOENT` sobre un archivo que nadie
         escribió; el error aparece y desaparece.
Causa:   el self-test creaba archivos temporales dentro del directorio de fuentes para probar los
         frenos del lint. El watcher los veía aparecer y desaparecer a mitad de una compilación.
Regla:   el arnés **no escribe en el árbol de fuentes**. Para probar un freno del lint se le pasa el
         contenido por stdin y la ruta sólo elige las reglas:
         `node scripts/repo-lint.mjs --file <ruta virtual> --stdin`.
Mecanismo: el modo `--stdin` de `scripts/repo-lint.mjs`, y un caso del self-test que falla si
         quedaron archivos temporales en la raíz del repo.

### GOTCHA: los hooks citaban tres documentos que no existían

Síntoma: el hook imprimía «Criterio completo: `docs/harness/sdd.md`» en cada prompt <!-- linkcheck:ignore -->, y ese archivo
         no existe en este repo. Otros dos punteros igual de muertos. Gate verde todo el tiempo.
Causa:   dos capas. Los hooks se copiaron con la prosa de OTRA estructura de carpetas
         (`docs/harness/`, `docs/architecture/`) <!-- linkcheck:ignore -->, y el link-check sólo recorría `*.md`: lo que un
         hook le IMPRIME al agente es memoria igual que un markdown, pero vive en un `.mjs`.
Regla:   un hook no cablea rutas de documentación: el documento que cita sale del config
         (`sdd.doc`, `docs.reuseCatalog`) y se cita sólo si existe. Los docs del arnés **no
         viajan** con la instalación, así que cablearlos garantiza un puntero muerto en el destino.
Mecanismo: `docs.proseInSource` — el link-check también revisa la prosa de `.claude/hooks`,
         `.githooks` y `scripts`. Al encenderlo cazó los tres punteros y cinco ejemplos mal
         escritos en los propios scripts.

### GOTCHA: el falso rojo con una ruta que nadie escribió

Síntoma: el link-check reportaba `docs/mi` — un prefijo que no aparece en ningún documento. <!-- linkcheck:ignore -->
Causa:   la ruta real tenía espacios (un PDF exportado de diseño) y el barrido de rutas en prosa la
         cortaba en el primer espacio.
Regla:   una ruta citada entre backticks se evalúa **completa**, espacios incluidos, y su prefijo
         truncado no se vuelve a reportar.
Mecanismo: el paso de backticks en `scripts/docs-linkcheck.mjs`, previo al barrido general. Un rojo
         mentiroso es peor que el silencio: entrena al equipo a ignorar la señal.

### GOTCHA: el self-test daba falso rojo con hooks que no eran «node archivo»

Síntoma: `✗ el archivo del hook no existe` sobre dos hooks que existían y funcionaban: un binario
         externo y uno declarado con `$CLAUDE_PROJECT_DIR` entre comillas.
Causa:   el analizador era `/node\\s+(\\S+)/`: asumía que todo hook es `node <archivo>`, y `(\\S+)`
         se tragaba la comilla y la variable.
Regla:   se normaliza antes de analizar (comillas, `$CLAUDE_PROJECT_DIR`), y de un ejecutable
         externo se afirma **sólo que existe** — no se le puede pedir `node --check`.
Mecanismo: paso 1c del self-test, con cinco formas reales de declarar un hook.

### GOTCHA: el instalador viajó roto en dos releases

Síntoma: `node scripts/harness-init.mjs <repo>` moría con `SyntaxError: missing ) after argument
         list`. El gate estaba verde y el archivo llevaba dos releases publicado así.
Causa:   un texto entre backticks —\`no-issue:\`— se agregó DENTRO de un template literal, y
         cerró la cadena a mitad de camino. Y el gate no lo veía por dos motivos que se sumaron:
         el self-test verificaba la sintaxis de los **hooks** pero no la de los **scripts**, y el
         instalador no corre en el gate (lo corre quien porta el arnés, una vez).
Regla:   todo script del arnés parsea, se ejecute o no en el gate. Y al insertar texto dentro de un
         template literal, los backticks van escapados.
Mecanismo: paso 1b del self-test — `node --check` sobre cada `.mjs` de `scripts/`. Probado
         rompiendo el instalador a propósito: el self-test se pone rojo y nombra el archivo.

### GOTCHA: el patrón que no casaba porque la palabra terminaba en acento

Síntoma: un clasificador con el patrón `^\\s*(qu[eé]|c[oó]mo)\\b` no reconocía «qué hace esto»
         ni «cómo se instala». El regex se veía correcto y el freno no mordía.
Causa:   `\\b` se define sobre `\\w`, que es `[A-Za-z0-9_]`. Después de «qué» hay una «é»
         —no es carácter de palabra— y el espacio tampoco: entre dos no-palabra **no hay límite**,
         así que `\\b` falla. Con «que» sin tilde el mismo patrón funciona, que es lo que vuelve
         al bug tan difícil de ver.
Regla:   en texto en español, un patrón no termina en `\\b` después de una vocal acentuada: se
         cierra con un lookahead explícito, `(?=\\s|$|[,:])`.
Mecanismo: los ocho casos de `ask-first` en el self-test están escritos **con acentos reales** y en
         las dos direcciones. Un patrón que vuelva a `\\b` los pone en rojo.

### GOTCHA: una palabra por línea en la lista publicada

Síntoma: la lista de leyes salió publicada con el texto de cada ítem en columna —una palabra por
         renglón— mientras el título del ítem ocupaba el ancho completo. En el editor el HTML se
         veía bien.
Causa:   el `<li>` era `display: grid` con dos columnas (marcador · contenido) y su contenido
         mezclaba un `<b>` con texto suelto. En un contenedor grid, un nodo de texto suelto se
         convierte en un **ítem anónimo** y ocupa la celda siguiente: la del marcador, de 1.9rem.
Regla:   ningún `li` es contenedor grid o flex. El marcador va en un `::before` absoluto y el
         contenido fluye en línea, con `padding-left` para la sangría.
Mecanismo: regla `GRIDLI` del lint sobre los `.html` (la construcción se eliminó de toda la
         página antes de instalarla, así que no bloquea nada legítimo), con su caso en el
         self-test. El bug obligó además a arreglar el generador de muestras: validaba los
         metacaracteres escapados como si fueran sintaxis y reportaba **omitido** cualquier patrón
         con `\{` — medio CSS.

### GOTCHA: la página que mostraba el gate de ayer

Síntoma: entró una señal nueva al gate y la página del repo siguió mostrando el transcript anterior,
         con tres señales donde ya había cuatro. Nada falló: un documento que enumera de menos no
         rompe nada, sólo miente.
Causa:   el link-check verificaba que los punteros apunten a algo, no que las **listas** estén
         completas. Y la deuda estaba declarada («ninguna máquina juzga si una página se ve bien»),
         lo que tapó que sí hay una parte verificable: qué señales nombra.
Regla:   todo documento que enumere las señales del gate se declara en `docs.mentionSignals`, y si
         falta una, es rojo. Verifica hacia un solo lado a propósito: que **falte** una señal es
         mentira; que sobre texto, no.
Mecanismo: `node scripts/docs-linkcheck.mjs` en el gate, con su caso en el self-test (un config
         cebo que declara un documento que no las nombra). El cebo vive en un temporal: el arnés no
         escribe en el árbol de fuentes.
         **Segunda vuelta:** el mismo agujero tenía otra cara —la página no enlazaba nueve de los
         quince documentos, así que para quien llegaba de afuera no existían—. Se cierra con
         `docs.mustLinkAll`: el índice enlaza TODO lo que hay bajo `from`, y lo que se deja afuera
         se escribe en `except` en vez de olvidarse.

### GOTCHA: el patrón de referencia que cazaba «UTF-8»

Síntoma: el freno de registro deja pasar commits sin ítem de trabajo, y el self-test está verde.
Causa:   `tracker.issuePattern` quedó como `\\b[A-Z]{2,}-[0-9]+\\b` para un equipo con Jira. Ese
         patrón caza `PROJ-123`… y también `UTF-8`, `SHA-256`, `HTTP-2` e `ISO-8601`: cualquier
         commit que mencione un estándar «tiene referencia».
Regla:   los patrones de referencia anclan los **prefijos reales** de los proyectos
         (`\\b(PROJ|OPS|INFRA)-[0-9]+\\b`), y se prueban con un mensaje de commit de verdad, no
         sólo con el self-test.
Mecanismo: contra-muestras. Una muestra derivada del patrón no puede cazar un patrón que caza de
         más: también caza su muestra (`docs/decisions/0003-selftest-generado.md`). Por eso el
         self-test (3f-pre, y la sección 8 para cada ejemplo publicado) exige que `issuePattern`
         **no** case ninguna de `DEFAULT_ISSUE_NON_EXAMPLES` (`UTF-8`, `ISO-8601`, `SHA-256`…) ni de
         `tracker.issueNonExamples`. El cebo es el patrón de este incidente.

### GOTCHA: el gate verde que no probaba nada

Síntoma: el gate sale verde en un repo recién portado, en dos segundos, y nadie sospecha.
Causa:   `gate.signals` quedó con las tres señales del arnés y ninguna del proyecto. El gate
         verificaba que el arnés funciona, no que el software funciona.
Regla:   un gate recién instalado se prueba al revés: **rompé algo a propósito** (un tipo, un test)
         y confirmá que el gate se pone rojo. Un gate que nunca falló no es un gate, es una
         esperanza.
Mecanismo: `scripts/gate.sh` es rojo si NINGUNA señal llegó a correr (contador `RAN`) — el caso que
         disparó esto: las señales se pasaban al bucle separadas por TAB, `read` con IFS de espacios
         en blanco colapsa delimitadores consecutivos, el campo vacío de `skipIfMissing` corría los
         demás un lugar y las tres señales salían "omitidas"… con veredicto VERDE. Ahora el
         separador es US (0x1f). Que las señales sean las CORRECTAS sigue sin poder verificarlo
         ninguna máquina: es el paso 1 de `docs/portar.md` y lo mira el `reviewer`.

### GOTCHA: la regla de lint que cazaba una palabra del idioma

Síntoma: el lint marcaba `[TODO] un TODO sin issue es deuda invisible` sobre un comentario que
         decía «**TODO** lo específico del repo vive en el config».
Causa:   el patrón era `\b(TODO|FIXME|XXX)\b` y en español «todo» es una palabra corriente. El
         freno mordía trabajo legítimo — que es exactamente cómo un arnés se termina desactivando.
Regla:   un marcador de deuda se reconoce por su **forma**, no por la palabra: exige `:` o `(`
         inmediatamente después (`TODO:` o `TODO(#12)`). Y toda regla nueva se prueba con dos
         comandos: ¿muerde? y ¿el repo sigue pasando?
Mecanismo: la regla `TODO` del config con el patrón `\b(TODO|FIXME|XXX)(:|\((?!#))`, el caso del
         self-test que la ejercita y `node scripts/repo-lint.mjs` sobre el repo entero en el gate.

### GOTCHA: el arnés agnóstico que sólo mordía en JS

Síntoma: alguien preguntó qué pasa con un repo de .NET o de Java. La respuesta corta era «nada,
         es agnóstico»; la auditoría encontró cuatro lugares donde no lo era, y el peor no fallaba
         nunca: en un repo de .NET, editar un `.cs` **no** marcaba el gate ni corría el lint del
         archivo. Verde todo el tiempo, freno de mayor retorno muerto.
Causa:   la arquitectura era agnóstica pero cuatro literales de stack se habían filtrado al código:
         las extensiones de código cableadas en `post-edit-check.mjs`, la sintaxis de import de la
         regla PUREZA sin `using` de C#, el matcher de DEPS que sólo entendía manifiestos
         clave-valor (un `.csproj` salía verde con la dependencia prohibida presente), y avisos que
         nombraban `npm run …` en un repo donde no existe. Ninguno tenía un caso de self-test que
         los ejercitara fuera de JS: un freno cuya prueba de vida usa el único stack donde funciona
         no es una prueba de vida.
Regla:   toda lista de literales de un lenguaje es una clave del config con default agnóstico
         (P4), y su caso del self-test se **deriva de esa clave** — nunca de un ejemplo escrito a
         mano en el stack del repo que la escribió. Lo que un stack necesita para arrancar viaja en
         un perfil (`plantillas/perfiles/`), y un perfil lleva hechos del lenguaje, no reglas de un
         equipo (P14).
Mecanismo: `gate.codeExtensions`, `lint.sourceExtensions`, `purityImportSyntax`,
         `forbiddenDeps.matcher`, `gate.installHooksCommand` y `status.reminder` en el config, con
         **un solo** default agnóstico (`DEFAULT_CODE_EXTENSIONS` en `.claude/hooks/harness.mjs`:
         dos listas ya habían divergido en `.pyi`, que ensuciaba el gate mientras el barrido del
         lint no lo leía). Casos del self-test: 3e-quater (una por extensión declarada),
         3e-quinquies (la rama por DEFAULT, en un repo temporal: es la que usa todo repo portado
         sin perfil), 3e-sexies (las dos listas no divergen), 4b-bis (una por plantilla de import),
         4g (DEPS por stdin), 4h (PERFIL con un cebo por clave prohibida y otro por clave
         obligatoria, más `profiles.dir` inexistente y vacío). Más la regla `PERFIL` de
         `repo-lint.mjs` y la sección 8, que instala **cada** perfil en un repo temporal y corre
         `repo-lint.mjs` **del destino** —no el de acá, que ignora el cwd y hacía pasar la
         aserción con un config generado vacío.

### GOTCHA: los frenos por ruta se apagaban bajo un symlink

Síntoma: en un repo temporal montado bajo `/tmp` (que en macOS es un symlink a `/private/tmp`),
         editar `src/Servicio.cs` no marcaba el gate, no corría el lint del archivo y no
         disparaba las rutas protegidas. Ningún error: exit 0 y silencio.
Causa:   `REPO_ROOT` sale de `import.meta.url` y llega ya resuelto (`/private/var/...`), mientras
         que el `cwd` del payload llega como lo escribió quien invocó (`/var/...`). `path.relative`
         entre los dos devuelve una ruta con `../../..`, y todos los frenos que preguntan «¿esto
         está dentro del repo?» contestan que no.
Regla:   lo que se normaliza es la RAÍZ, no el archivo: se busca el prefijo de la ruta cuyo
         `realpath` sea la raíz del repo, y lo que sobra es la ruta relativa. Resolver el archivo
         entero arregla una dirección y rompe la otra —un `node_modules/<dep>` symlinkeado (pnpm,
         workspaces) apunta afuera del repo y el freno se apaga **hacia abajo**—, y ésa es la
         dirección que nadie nota. Un freno por ruta se decide siempre hacia el lado seguro: si la
         ruta pertenece al repo por alguna de las dos formas, las reglas se aplican. Y hay una
         tercera variante: un alias DENTRO del repo (`alias/ → src/secreto/`) no es una ruta
         nueva, es **otro nombre de una ruta que ya tiene dueño**. Para las reglas de negación se
         evalúan TODOS los nombres y basta que uno case: prohibir por un nombre mientras el otro
         pasa es no prohibir.
Mecanismo: `relativaAlRepo()` y `targetPaths()` en `.claude/hooks/harness.mjs` —`targetPath()`
         devuelve UNA ruta para decidir «¿esto es código?»; `targetPaths()` devuelve todas las que
         el archivo tiene dentro del repo, y es la que usa `protected-paths`— más **cuatro** casos
         del self-test, uno por variante: el repo entero bajo `/tmp` (3e-quinquies), un
         `node_modules/<dep>` symlinkeado afuera, la ruta directa equivalente, y un alias interno
         de una ruta protegida (3e-septies). Con un solo caso el arreglo de una dirección abre la
         otra: pasó dos veces en esta misma sesión, y las dos las cazó el caso de la dirección
         contraria.

### GOTCHA: el self-test daba FALSO ROJO en todo repo que no fuera JS

Síntoma: en un repo .NET portado, el self-test reportaba `✗ lint PUREZA protege src/Domain` — una
         regla que, probada a mano contra el `Order.cs` real, **funcionaba perfectamente**.
Causa:   el caso 4b armaba su muestra cableada en JS: `import x from "mod"` en un archivo
         `ejemplo-selftest.mjs`. La regla estaba configurada con la sintaxis del stack
         (`using X;`), así que la muestra no la cazaba. El caso medía su propia suposición, no la
         regla. Y el caso hermano (4b-bis) sólo corría con `purityImportSyntax` **declarado**, así
         que en la mayoría de los repos no corría ninguno de los dos bien.
Regla:   la muestra de un caso se deriva de la **configuración efectiva** —la declarada o el
         default compartido—, nunca de un ejemplo escrito a mano en el stack de quien escribió el
         caso. Un falso rojo es peor que ningún caso: enseña a ignorar la sección entera, y con
         ella los casos que sí servían.
Mecanismo: `DEFAULT_IMPORT_SYNTAX` + `importSyntax()` en `.claude/hooks/harness.mjs` (un solo
         default, consumido por `repo-lint.mjs` y por el self-test), el caso 4b derivando su
         muestra de esa lista y su extensión de `lint.sourceExtensions`, y la señal
         **banco de perfiles** (`node scripts/harness-bench.mjs`) en el gate: instala el arnés en
         un repo real de cada stack y ahí el falso rojo aparece. Fue el banco el que lo encontró.

### GOTCHA: el arnés recién instalado apuntaba a la nada

Síntoma: `docs-linkcheck` del repo portado salía **rojo el primer día**, antes de que el equipo
         escribiera una sola línea: cuatro hallazgos de «ruta citada», del subagente `reviewer`,
         del comando `/harness-audit` y de la constitución, hacia documentos del arnés que en el
         repo destino no existían.
Causa:   los subagentes, los comandos y las plantillas citan documentos del arnés que el
         instalador **no copiaba**. El propio instalador violaba P10, y peor: el rojo era
         indistinguible del rojo esperado por los placeholders, así que se lee como «ya sé, es el
         mapa» y nadie lo mira.
Regla:   lo que el arnés instalado cita, viaja con el arnés — o no se cita. Y el rojo de un repo
         recién portado tiene que ser **sólo** el de los placeholders del config: cualquier otro
         rojo el primer día entrena al equipo a ignorar la señal.
Mecanismo: `docs/sdd.md`, `docs/buenas-practicas.md` y `docs/trazabilidad.md` en la lista de
         copia del instalador; `plantillas/arnes.md`, `plantillas/ci.yml` y `plantillas/ADR.md`
         como plantillas del destino (el documento del arnés, el CI que corre el mismo gate, y
         la plantilla de ADR que además crea el directorio de decisiones); y la sección 8 del
         self-test, que corre
         `docs-linkcheck` **dentro** de cada repo portado y falla si sale rojo.

### GOTCHA: el link-check revisaba lo que git ignora

Síntoma: el gate se puso rojo por un `ruta citada →` dentro de un material de taller que está
         **gitignored**: la transcripción cita el árbol del repo destino, no de este.
Causa:   el script mide la EXISTENCIA de una ruta contra `git ls-files` —bien— pero recolectaba
         los archivos a revisar caminando el disco. O sea: aplicaba el criterio correcto de un
         lado y el equivocado del otro. Un archivo que git ignora no está en el repo, así que sus
         punteros no le rompen nada a nadie que clone, y el rojo que produce CI nunca lo ve.
Regla:   el mismo criterio en las dos direcciones: si la existencia se mide contra el índice de
         git, lo que se revisa también sale del índice. Un rojo que sólo aparece en una máquina
         entrena al equipo a ignorar la señal, igual que un falso rojo.
Mecanismo: `markdownFiles()` en `scripts/docs-linkcheck.mjs` saltea lo que `git check-ignore`
         marca, y el caso 3i del self-test pone un cebo con dos punteros muertos dentro de un
         directorio derivado (el primero de `.gitignore` que exista) y exige que el link-check
         siga verde. El cebo se borra en `finally`, y el guardián de temporales lo verifica.

### GOTCHA: el instalador hacía viajar tres frenos muertos

Síntoma: en un repo recién portado, `ask-first`, `action-guard` y el `pre-push` estaban ahí, con
         sus hooks declarados, y **no frenaban nada**. Ningún error: los tres leen su sección del
         config, no la encuentran y dejan pasar (que es el comportamiento correcto de un hook con
         config ausente).
Causa:   el instalador copiaba los tres archivos y el config de arranque no traía `askFirst` ni
         `branches`. Es el anti-patrón «instalado y muerto» —archivos presentes cuyo eslabón
         activador nunca corre— cometido por el propio instalador, que es el peor lugar posible:
         se propaga a todos los repos portados y en cada uno se ve como si el freno existiera.
Regla:   un freno viaja con la clave que lo activa, o no viaja. Y el config de arranque no puede
         dejar en blanco lo que no es una decisión del equipo: los patrones del clasificador de
         intención son del idioma, y las ramas protegidas son `main`/`master` hasta que alguien
         diga otra cosa.
Mecanismo: `askFirst` y `branches` en `plantillas/harness.config.json`, la tabla
         `install.activators` del config (qué clave activa cada freno que se copia) y el caso
         8a-bis del self-test, que cruza la lista de archivos que el instalador copia contra esa
         tabla y falla nombrando el freno y la clave que le falta. Probado quitando las dos claves:
         reporta los tres frenos, uno por línea.

### GOTCHA: una muestra derivada con `|` adentro es un archivo legal en macOS y un ENOENT en Windows

Síntoma: los casos nuevos del ciclo de desarrollo salían verdes en macOS y en Linux, y el job de
         Windows moría con `ENOENT: no such file or directory, mkdir
         'C:\...\harness-ciclo-XXXX\__tests__\|.test.jsx|scripts'`. El error no menciona el `|`:
         parece un problema de rutas largas o de permisos.
Causa:   `sampleFromPattern` reduce un regex a un ejemplo, pero un patrón de tests es casi siempre
         una ALTERNATIVA de layouts (`tests/` **o** `*.spec.ts` **o** el archivo del self-test), y
         la muestra salió con los `|` de la alternativa adentro. En macOS y Linux `|` es un carácter
         legal en un nombre de archivo, así que el caso escribía el archivo y pasaba: la muestra era
         basura y el veredicto verde igual.
Regla:   una muestra derivada que se va a usar como RUTA tiene que ser una ruta escribible en las
         tres plataformas. Si no se puede fabricar, el caso se reporta **omitido**, nunca verde.
Mecanismo: la derivación del archivo de prueba en `scripts/harness-selftest.mjs` toma la primera
         alternativa, descarta toda muestra con `| < > : " ? * \` y **revalida contra el patrón del
         que salió** antes de usarla; si ninguna candidata sobrevive, el grupo de casos sale
         omitido. Lo cazó la matriz de CI (`windows-latest`), que es la única señal que lo veía.

### GOTCHA: el revisor evaluado corrió el gate y bloqueó la sesión de al lado

Síntoma: en plena sesión de trabajo, una edición legítima muere con `NO ACTÚES SOBRE UNA
         PREGUNTA … Pedido: «¿cómo está el arnés?»` — un pedido que el humano nunca hizo. El
         marcador aparece y desaparece solo mientras corre `npm run eval:reviewer` en otra terminal.
Causa:   el eval lanza `claude -p --agent reviewer` dentro de este repo. El `reviewer` tiene Bash en
         su frontmatter, y por su cuenta corrió `npm run gate`; la medición de latencia del gate
         ejecuta `ask-first` con su prompt de prueba y deja el marcador mientras mide. Además la
         sesión del revisor carga los hooks del repo, que leen y borran los mismos marcadores.
Regla:   un revisor que se evalúa corre FUERA del repo, en un árbol que se tira. Sin
         herramientas que ejecuten ni escriban (`--disallowedTools`) y sin hooks (`disableAllHooks`)
         como segunda capa. Un revisor que corre el gate tampoco se evalúa a él: se evalúa al gate.
         El primer arreglo —fotografiar los marcadores y restaurarlos— se descartó: no distingue lo
         que escribió el revisor de lo que escribió el humano en el mismo minuto (dio un falso rojo
         por un `gate-dirty` legítimo), y restaurar le borraba al humano un gate pendiente.
Mecanismo: `scripts/reviewer-eval.mjs` corre al revisor en un directorio temporal con copia sólo
         de `reviewerEval.context`. El self-test lo prueba con un revisor de mentira que sólo
         contesta si encuentra su contexto donde corre, y escribe algo ahí (sección 10b): el eval
         tiene que pasar y nada de lo escrito puede aparecer en el repo.

### GOTCHA: en Windows un binario ausente no es ENOENT

Síntoma: la matriz de CI salió roja SÓLO en `windows-latest`: `--verify-red` daba por buena una
         rama cuyo comando de pruebas no existía («las pruebas fallan sin el cambio… prueban
         algo»), y el eval del revisor salía ROTO en vez de OMITIDO sin la CLI instalada.
Causa:   en Windows los comandos del config se lanzan por `cmd.exe` (Node no ejecuta un `.cmd`
         como `npm` sin shell). Ahí un binario ausente no da `ENOENT`: da un exit 1 con «no se
         reconoce como comando», indistinguible de una prueba roja. Los dos scripts deducían la
         ausencia del error, y en macOS y Linux eso andaba.
Regla:   que un ejecutable exista se PREGUNTA antes de lanzarlo, con la búsqueda de la
         plataforma (PATHEXT en Windows); nunca se deduce del código de salida.
Mecanismo: `existeEjecutable` en `.claude/hooks/harness.mjs`, usada por `scripts/cycle-check.mjs`,
         `scripts/reviewer-eval.mjs` y el self-test (que tenía su propia copia sin PATHEXT). Caso
         1d del self-test, más los casos de `--verify-red` y del eval que corren en la matriz.

### GOTCHA: se mezcló un PR con un check en rojo y el CI todavía corriendo

Síntoma: #58 entró a `main` con `rojo-sin-el-cambio` en ROJO y `gate (windows-latest)` todavía
         corriendo. GitHub no puso ningún reparo: el merge lo lanzó un `gh pr merge` suelto, sin
         esperar los checks, que el propio agente le había pasado al humano para copiar.
Causa:   `main` NO tenía branch protection en la forja (`404 Branch not protected`). La regla
         existía —`docs/cicd.md` pide el check del gate como *required*— pero era prosa y nadie la
         verificaba; `branches.protected` sólo alimenta al `pre-push`, que frena el push directo,
         no el merge. El rojo en sí era legítimo: un cambio de rendimiento sin prueba que falle
         sin él tenía que declarar `no-red:`, y el CI lo cazó; lo que falló fue que nadie lo esperó.
Regla:   «no se mergea en rojo» lo hace cumplir la forja, y que la forja lo haga se verifica con
         un comando. Mientras tanto, un merge espera su CI en el mismo comando.
Mecanismo: `branches.serverProtection` + sección 3 de `scripts/drift-check.mjs` (lo corre
         `drift.yml`, programado, y `npm run drift`): una rama protegida en el config y no en la
         forja, o sin uno de sus `requiredChecks`, es DERIVA; sin credenciales sale OMITIDO, nunca
         verde. Y `bash.deny` frena `gh pr merge` sin `gh pr checks <n> --watch &&` delante ni
         `--auto`. Casos: 10a (cuatro, con una forja de mentira) y 3c (a mano: el patrón lleva
         lookahead y no se reduce a una muestra).

### GOTCHA: un servidor MCP que edita código pasaba por al lado de las rutas protegidas

Síntoma: con un índice de símbolos por MCP instalado (`replace_symbol_body`, `replace_in_files`),
         el agente podía editar `.env` o un lockfile y `protected-paths` no corría: P8 BLOCKING
         con una puerta lateral. Lo destapó comparar el arnés contra un diagrama de la
         arquitectura de Claude Code (capa de integración MCP), no un incidente en producción.
Causa:   los matchers de `settings.json` eran `Write|Edit|MultiEdit|NotebookEdit`, y los hooks
         leían la ruta sólo de `file_path`/`notebook_path`. Las herramientas MCP llegan como
         `mcp__<servidor>__<herramienta>` y traen la ruta en `relative_path` o `path`.
Regla:   un freno protege la RUTA, no la herramienta con que se llega. Toda herramienta que
         escribe pasa por los mismos frenos, y quién escribe se decide por el verbo, no por una
         lista de servidores.
Mecanismo: matcher `…|mcp__.*` en `settings.json`, la clave `writeTools` (`escribe`,
         `escrituraAmplia` y `targetPaths` en `.claude/hooks/harness.mjs`, que evalúa TODAS las
         rutas de la llamada: un `move` trae dos) y los casos 3b-bis del self-test, que además
         verifican que el matcher deje LLEGAR el evento al hook y que una escritura externa (con
         contenido y sin ruta) no cuente como edición del repo.


### GOTCHA: un hook que no lee todo su stdin tumbó la evaluación determinista en CI

Síntoma: CI de `main` rojo en `harness eval (deterministic)` con `Error: write EPIPE … at
         scripts/eval/hooks.mjs:83` y `Unhandled 'error' event`; local, verde.
Causa:   el corredor le escribe el payload por stdin a cada hook. Un hook que decide sin leerlo
         entero sale antes, el pipe se cierra y la escritura falla. Nadie escuchaba el `error` de
         `child.stdin`, así que el proceso entero murió, aunque `exec()` prometía no lanzar nunca.
         Es una carrera: depende de quién termina primero, y en el runner de CI perdió.
Regla:   todo `spawn` que escribe en stdin atiende `child.stdin.on("error")`: lo que cuenta es el
         exit del proceso, no si alcanzó a leer. `scripts/eval/ai-provider.mjs` ya lo hacía.
Mecanismo: caso de la sección 10e del self-test: un hook que sale sin leer, con un payload más
         grande que el buffer del pipe, hace el EPIPE determinista; el corredor tiene que resolver
         con el exit, no caerse.


### GOTCHA: el commit verde del ciclo con pruebas congeladas salía bloqueado por «test primero»

Síntoma: en el taller (módulo 8.2), después de commitear la prueba roja y `task.mjs lock`, el
         commit del arreglo salió con `ciclo (XP · test primero): este commit cambia
         comportamiento y no trae ninguna prueba`. Cada arreglo del `coder` exigía `no-test:`.
Causa:   `xp.testFirst` miraba el commit suelto, y el ciclo rojo → `lock` → verde pone la prueba
         a propósito en el commit anterior. Las dos piezas eran correctas por separado; ningún
         caso del self-test las corría juntas.
Regla:   «test primero» cuenta como prueba del cambio las que la tarea activa congeló, si ya están
         en `HEAD`: congelar no es commitear. Una fuga que se declara en cada commit es un ritual.
Mecanismo: `pruebasCongeladasEnLaHistoria` en `scripts/cycle-check.mjs` y tres casos de la sección
         de prácticas XP del self-test (congelada y commiteada entra; congelada sin commitear y
         tarea sin `lock` no alcanzan).


### GOTCHA: el índice regenerado de la biblioteca contaba como código para las prácticas XP

Síntoma: en el taller (módulo 8.9), el primer `library.mjs index` no se pudo commitear sin
         `no-test:` y `big-batch:`: `.claude/library/catalog.json` sumaba 270 líneas al lote.
Causa:   el catálogo vive bajo `.claude/`, que cae en `commitMsg.codePattern`, y `xp.smallBatch`
         sólo excluye `ignorePattern` (`^docs/` en la plantilla): un derivado versionado se medía
         como comportamiento escrito a mano.
Regla:   lo que un comando del arnés regenera no lo miden las prácticas que existen para que una
         persona lea el cambio: lo verifica su propia señal del gate (`library.mjs check`).
Mecanismo: `derivados()` en `scripts/cycle-check.mjs` (`library.catalog` y `library.appendix`) y
         dos casos del self-test, uno por práctica.


### GOTCHA: una rama con prefijo de carpeta dejó el link-check rojo desde la bitácora

Síntoma: después de un gate verde en una rama `docs/…`, `docs-linkcheck` salió rojo con
         `STATUS.md: ruta citada → docs/<rama>`, sin que nadie hubiera tocado un documento.
Causa:   el gate anota un `gate.verdict` cuya clave es la rama, y la proyección la repite en la
         cabecera. El patrón de ramas de la plantilla admite `docs/…` y `scripts/…`, que el
         link-check reconoce como raíces de ruta. La bitácora es append-only: borrada la rama, el
         rojo quedaba para siempre, sin forma legítima de corregirlo.
Regla:   lo que una herramienta del arnés escribe en un documento no puede ponerle rojo a otra
         herramienta del arnés. Un nombre de rama no es un puntero.
Mecanismo: `ramasDeLaBitacora` en `scripts/docs-linkcheck.mjs` (lee la columna del evento, que
         tiene vocabulario cerrado) y el caso «3-bitácora» del self-test, que además exige que una
         ruta muerta en otra fila de la misma bitácora siga roja.


### GOTCHA: una señal cortada por colgada dejó al gate esperando 25 minutos más

Síntoma: en un repo portado, el gate cortó la e2e a los 20 min por `timeoutMinutes` y quedó parado
         25 min más antes de dar el veredicto.
Causa:   `lanzar()` resolvía sólo en el `close` del hijo, y `close` espera a que se cierren todos
         los pipes. Los servidores del sandbox eran huérfanos de un padre ya muerto: heredaron el
         pipe y quedaron fuera del árbol que corta `taskkill /T` (o el grupo de procesos), así que
         el pipe seguía abierto mientras vivieran.
Regla:   cortar una señal es cortar también la espera: el gate no puede depender de que un proceso
         que ya no controla suelte su pipe.
Mecanismo: tras una gracia corta posterior al corte, `scripts/gate.mjs` suelta su extremo del pipe y
         la señal queda ROJA con «COLGADA». Caso «un huérfano que heredó su pipe no deja al gate
         esperando» del self-test (gate colgada): un huérfano de 40 s; rojo antes, verde después.

### GOTCHA: el lint leía el repo diecinueve veces por los worktrees de agente

Síntoma: en un repo portado, la señal de lint pasó de segundos a 5,5 min por gate, y a veces salía
         roja por un archivo que nadie había tocado en la rama.
Causa:   `sourceFiles()` de `scripts/repo-lint.mjs` recorre el disco con una lista de nombres, no
         el índice de git. Con 18 worktrees de agente dentro de la raíz (ignorados por git), leía
         cada copia entera, viejas incluidas.
Regla:   una carpeta con su propio `.git` (archivo en un worktree, carpeta en un clon) es otro
         checkout, no fuente de este repo. Que git la ignore no la esconde de un barrido por disco.
Mecanismo: `esOtroCheckout` en `sourceFiles()` y los dos casos 4e-bis del self-test: no entra al
         anidado, y el mismo cebo en un archivo propio sigue siendo rojo.

### GOTCHA: un cambio de documentación pagaba once minutos de self-test

Síntoma: en un repo portado, tocar sólo un `.md` hacía correr los self-tests completos (11 min) en
         el gate, con la caché por señal activa.
Causa:   el índice de la biblioteca (`.claude/library/`) se regenera con cada cambio de
         documentación y caía bajo el `.claude/` que los self-tests declaran en `paths`. Un archivo
         GENERADO invalidaba la caché de señales que no lo leen. Lo mismo con listas de datos dentro
         de la config: tocarlas invalidaba todo lo que lee la config.
Regla:   lo generado no es entrada de ninguna señal; lo verifica su propia señal sin `paths`.
Mecanismo: `gate.inputsIgnore` y `gate.inputsIgnoreKeys` en `scripts/gate.mjs`, y cinco casos del
         self-test (gate caché): ignorado no recorre ni vuelve relevante en `changed`, una entrada
         real sí, una clave de datos no y cualquier otra clave sí.

### GOTCHA: otra sesión en la misma raíz dejaba al hook Stop frenando para siempre

Síntoma: con dos sesiones de agente trabajando en el mismo árbol, una tenía el gate verde y
         `gate-stop` le seguía diciendo «GATE PENDIENTE» en cada cierre.
Causa:   `.git/gate-dirty` era un timestamp sin dueño, compartido por todas las sesiones de la
         raíz: cada edición de la otra sesión lo volvía a poner. Y el gate verde borraba la marca
         entera al terminar, aunque alguien hubiera editado mientras corría, que no se había medido.
Regla:   la marca dice qué archivo editó qué sesión y con qué contenido. `gate-stop` frena sólo por
         lo propio; el verde borra sólo lo que midió. Una marca sin dueño frena a todos, como antes.
Mecanismo: `markGateDirty`/`leerMarcaGate` en `.claude/hooks/harness.mjs`, `MARCA_AL_INICIO` en
         `scripts/gate.mjs`, y los casos «marca por sesión» (3e-ter-bis) y «el gate verde borra lo
         que midió y deja marcado lo editado mientras corría» del self-test.
