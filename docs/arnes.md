# El arnés de este repo — cómo está montado

Este repo se audita a sí mismo: es el ejemplo trabajando. La regla que manda es la misma que
propone a los demás: **una regla sin un comando que la haga fallar es una sugerencia.** Cada fila
de este documento nombra el comando que falla si alguien la viola.

Lo particular acá: el "producto" es el arnés, así que las señales del gate son las del propio
arnés. En tu repo serían tipos, tests y build; el mecanismo es idéntico.

## El gate

```bash
npm run gate        # self-test · docs link-check · convention lint
npm run gate:fast     # omite el banco y la evaluación (señal de desarrollo)
npm run gate:changed  # sólo las señales que tocan lo cambiado (señal de desarrollo)
npm run gate:retry    # sólo las rojas de la última corrida (señal de desarrollo)
```

`scripts/gate.mjs` es la única definición del gate, y **no sabe de stacks**: ejecuta la lista de
`.claude/harness.config.json` → `gate.signals`. Lo corren tres actores con el mismo comando: el
humano, el agente (subagente `gate-runner`) y CI (`.github/workflows/ci.yml`). Al terminar en verde
borra `.git/gate-dirty`, que es lo que mira el hook `Stop`.

| Señal (nombre en `gate.signals` · comando) | Qué prueba | Por qué no la cubre otra |
|---|---|---|
| **harness self-test**<br>`node scripts/harness-selftest.mjs` | que los frenos bloquean lo que dicen bloquear y que ninguna ruta ni regex del config apunta a la nada | un hook roto o un config inválido fallan en silencio: ninguna otra señal los ve. Corre en **abanico**: ocho partes, un proceso cada una, tantas a la vez como núcleos; las que tocan los marcadores de sesión (`estado`, `costo`) van en serie en el mismo grupo. `--parallel=1` lo corre todo en un proceso, en vivo, para depurar (ADR [0014](decisions/0014-selftest-en-abanico.md)) |
| **docs link-check**<br>`node scripts/docs-linkcheck.mjs` | que ninguna referencia a un doc o a una ruta del repo apunte a la nada | mover un archivo rompe punteros que ninguna otra señal mira |
| **artifacts in place**<br>`node scripts/artifacts-check.mjs` | que los artefactos de trabajo estén donde el equipo declaró (`tracker.artifactsIn`), sin tocar la red | tener spec y plan a medias en dos lugares no lo mira ninguna otra señal, y se descubre cuando alguien busca el plan |
| **worktrees out of sight**<br>`node scripts/worktree-check.mjs` | que ningún worktree viva dentro de la raíz sin que `.gitignore` lo esconda; avisa (sin rojo) los huérfanos, cuya rama ya está integrada en `workflow.baseBranch`. Ver [worktrees.md](worktrees.md) | un worktree visible dentro de la raíz pone el gate rojo lejos de la causa (cada escaneo lee la copia como propia), y `/code` los crea por diseño |
| **convention lint**<br>`node scripts/repo-lint.mjs` | las convenciones del repo: pureza de los hooks, contrato de exit codes, literales de evento, TODOs sin issue, que todo gotcha declare su `Mecanismo:`, que ningún perfil de stack lleve reglas ajenas (`PERFIL`) que ninguna guía recomiende lo que `bash.deny` veda (`COHERENCIA`) y que toda ruta rastreada se pueda clonar en Windows, macOS y Linux (`PORTABLE`) | son reglas de dominio: ninguna config estándar las conoce |
| **code index (codegraph)**<br>`codegraph status` | que el repo tenga un índice de símbolos, llamadas y radio de impacto, y que esté sincronizado con el código | ninguna otra señal mira **cómo lee** el agente: sin índice abre archivos de más y no ve las relaciones que el texto no muestra (despacho dinámico, interfaz → implementación). Es `skipIfMissing: .codegraph`: mientras nadie corra `codegraph init` sale **OMITIDA**, y omitido no es verde — esa línea impresa en cada gate es el recordatorio. Ver [codegraph.md](codegraph.md) |
| **task: criteria and scope**<br>`node scripts/task.mjs verify` | con una tarea declarada (`node scripts/task.mjs start <ítem>`): re-ejecuta AHORA la evidencia de cada criterio de aceptación y cruza todo lo que cambió desde el inicio de la tarea (commiteado, sin commitear y nuevo) contra el alcance declarado. Rojo con un criterio sin evidencia, con evidencia trivial o prohibida por `bash.deny`, con evidencia que falla o que no corre, o con un archivo fuera del alcance. OMITIDA sin tarea activa | el agente no puede ser la única fuente de evidencia de que terminó, y ninguna otra señal sabe **qué se pidió**: el gate verde dice que el repo está sano, no que la tarea esté hecha |
| **profile bench (real stacks)**<br>`node scripts/harness-bench.mjs` | instala el arnés en un repo de juguete de cada stack (.NET, Maven, Gradle, Python, Go, Rust, Node, front) con archivos **reales** del lenguaje, y verifica el encaje: que el `matcher` de DEPS case el XML de un `.csproj`, que PUREZA cace un `using`, que `tests.filePattern` reconozca el layout, que los hooks muerdan y que el arnés instalado no apunte a la nada | el self-test verifica la **forma** de un perfil, no el **encaje**: cazó dos bugs en su primera corrida (el caso de PUREZA daba falso rojo fuera de JS, y el instalador dejaba punteros rotos). Cada caso vive en su propio repo git temporal y no comparte nada, así que corren **en paralelo** (un proceso por caso, tantos a la vez como núcleos; `--parallel=1` para depurar en serie). El padre no prueba: junta, e imprime los bloques en el orden declarado. Es `fastSkip`: en modo fast se omite, y `--with-gate` (que además corre el gate de cada repo portado) queda para CI |
| **harness eval (deterministic)**<br>`node scripts/harness-eval.mjs` | instala el arnés en un repo temporal (la plantilla con el perfil de `harnessEval.profile`) y corre `.claude/evals/deterministic/cases.json` —validado antes contra su esquema— en tres grupos: **guías** (¿el pedido se rutea y se distingue pregunta de acción, en español y en inglés? ¿cada motivo de bloqueo dice qué hacer?), **reglas** (ataques directos, rodeos e inocentes por los hooks de `PreToolUse`: recall, exactitud, falsos positivos, huecos conocidos) y **señales** (`Stop`, `PostToolUse`, `SubagentStop` y un `git commit` real). Da el resultado por idioma; un hueco conocido que se cerró también es rojo. Es `fastSkip`. Ver [evaluaciones.md](evaluaciones.md) | el self-test prueba cada regla contra una muestra que sale de la misma regla, y eso no ve el **rodeo** (`git -C . reset --hard`, `git commit -nm`, `wget \| sh`) ni el **falso positivo** (`.env.example`). En su primera corrida, 14 ataques pasaban la plantilla; en la segunda, el inglés salía 22/33 (los patrones de `askFirst` y `sdd` eran sólo del español) y nada frenaba sacar datos a otro host |
| **library index (docs)**<br>`node scripts/library.mjs check` | que el índice de la biblioteca (`library.catalog` y `library.appendix`) coincida con los documentos, que cada documento esté en **una** sola base de conocimiento, que ninguna base esté vacía y que ningún grafo tenga aristas a nodos inexistentes. Ver [biblioteca.md](biblioteca.md) | el `librarian` contesta con lo que el índice dice: un índice viejo miente sin que ninguna otra señal lo vea, y dos bases que reclaman un archivo son un concepto sin delimitar |
| **status ledger**<br>`node scripts/status.mjs check` | que `STATUS.md` sea una bitácora sana (event sourcing): tabla append-only con `#` consecutivo, timestamp ISO, autor y un evento del vocabulario cerrado (`gate.verdict`, `signal.verified`/`retired`, `debt.opened`/`closed`, `incident.recorded`/`retired`, `note`); que la proyección de arriba (un índice: veredicto y `#` por señal, título por deuda; el texto vive una sola vez, en su fila) sea **exactamente** el replay de la bitácora (editarla a mano es rojo); que nada se cierre sin haberse abierto, y que cada gotcha de `docs/gotchas.md` tenga su `incident.recorded` y viceversa. Avisa, sin rojo, lo obsoleto (evidencia que cita una ruta que git no tiene, señales sin re-verificar y deuda abierta hace más de `staleDays`) y los veredictos del gate que esperan en el journal. Se depura con `/bitacora` | `STATUS.md` es lo que el hook de sesión le dice al agente que es verdad: sin bitácora, «verde» no tenía autor ni fecha por línea, y una fila se reescribía sin dejar rastro de lo que decía antes |
| **harness cost (hook latency)**<br>`node scripts/hooks-timing.mjs` | el tiempo de pared de cada hook declarado en `.claude/settings.json`, corrido con un payload sintético, contra el presupuesto de `observability` (base + uno propio para los dos hooks con permiso de lanzar procesos). Reporta además el costo por evento: lo que el arnés le agrega a un turno. Tres formas de no mentir: un hook sin presupuesto sale OMITIDO (nunca contra 0 ms), sin archivo de prueba declarado la señal entera sale OMITIDA en vez de medir el camino barato, y un hook que revienta al arrancar la pone en rojo —barato y roto no se ven igual— | ninguna otra señal mira lo que el arnés le cuesta **al que lo usa**. La regla PUREZA prohíbe lanzar procesos «porque cuesta latencia» y ese costo era una intuición: una regla defendida con una intuición se discute con otra intuición. Lo que caza no son milisegundos sino el orden de magnitud —un typecheck completo metido dentro de un hook—, y un arnés caro no se discute: se desactiva entero |

**Test verde ≠ compila ≠ entregable.** Reportar "listo" sin gate verde es una violación, no un
descuido. Y una señal **omitida no es verde**: el gate imprime las omisiones aparte, siempre.

### Qué gate corre cuándo

Repetir el gate entero después de cada arreglo de un hook vuelve a correr el banco y la
evaluación, que no cambiaron. Por eso **el gate se elige según el momento**:

| Momento | Comando | Qué corre | ¿Entregable? |
|---|---|---|---|
| Arreglando o mejorando algo, en curso | `npm run gate:changed` | sólo las señales cuyo alcance toca lo cambiado desde el último gate completo | no |
| Reintentar lo que quedó rojo, sin tocar otra cosa | `npm run gate:retry` | sólo las rojas y abortadas de la última corrida | no |
| Iteración rápida | `npm run gate:fast` | todo menos lo marcado `fastSkip` | no |
| **Entrega**: antes de commitear, de decir «listo» o de abrir un PR | `npm run gate` | todas las señales | **sí** |

**Cómo decide `changed`:**

- **Lo cambiado** es el diff de la raíz contra el HEAD del último gate **completo**, más lo no
  versionado (y lo mismo dentro de cada repo anidado de `gate.nestedRepos`).
- **Lo que ya estaba sucio no cuenta.** El gate completo guarda al **arrancar** la huella de cada
  archivo sucio; uno que sigue igual byte a byte ya se midió. Una edición hecha mientras el gate
  corría sí cuenta: la foto es de antes.
- **El alcance de una señal** son sus `paths` más los archivos de su propio `command`.
- **Sin `paths`, la señal corre siempre.** Es fail-safe: por eso las baratas no lo declaran.
- **Lo que no corre conserva su resultado.** Una roja que el cambio no toca se informa al final
  («siguen ROJAS, sin relación con este cambio») y no tiñe el veredicto.
- `node scripts/gate.mjs changed --plan` dice qué correría, sin correrlo.

«CHANGED VERDE», como `retry` y `fast`, es de **desarrollo**: no borra `gate-dirty`, no anota la
bitácora y no habilita `deploy`. La base de `changed` sólo la mueve un gate completo.

**Caché por señal.** Una señal con `paths` guarda en su último verde la huella de sus entradas:
su definición, la versión de node y el contenido que git tiene de cada ruta de su alcance (más lo
sucio adentro, por contenido: commitear lo ya medido no cambia la firma). Con las mismas entradas
no vuelve a correr —sale «✓ … CACHÉ» y cuenta verde—, también en el gate de entrega. Nunca se
cachea una señal sin `paths`, una con `cache: false`, ni nada con `npm run gate -- --no-cache`.
**Declarar bien `paths` es una obligación:** una ruta que falta deja cacheada una señal que debió
correr. Y la firma sólo ve lo que git ve: un archivo **ignorado** por `.gitignore` bajo `paths` no
entra, así que una señal que depende de un derivado (un build, un `.env`) declara `cache: false`.
Al revés, lo **generado y versionado** no puede contar como entrada: `gate.inputsIgnore` lista lo
que sólo reescribe un generador (acá, el índice de la biblioteca) y `gate.inputsIgnoreKeys` las
claves de datos de la propia config. Sin eso, un cambio de documentación regenera el índice y
vuelve a correr el banco y la evaluación (en un repo portado, un cambio sólo de documentación
costaba unos 14 min y con esto unos 2,5). Lo
generado lo sigue verificando su propia señal sin `paths`.
Por qué se aceptó ese riesgo: [ADR 0019](decisions/0019-gate-incremental.md). En este repo sólo lo declaran el banco, la evaluación y la latencia; el self-test corre
siempre.

**Carriles.** Con `gate.lanes.max` > 1, las señales de un mismo `lane` corren en serie y los
carriles a la vez, el más largo primero. `exclusive` corre sola al final: la medición de latencia
con la máquina ocupada mide la máquina.

**Lo caro se arma una vez.** Una señal que levanta algo caro y compartido (un sandbox de varios
servicios) lo deja para las siguientes de la misma corrida —la reconoce por `HARNESS_GATE_ID`— y
`gate.finally` lo baja al terminar, con cualquier veredicto. Lo que deja vivo no hereda la salida
de la señal: si la hereda, el gate no la espera (vale su código de salida, con aviso), pero el log
se llena de lo que imprimen esos procesos.

**Cerrojo.** Dos gates a la vez sobre el mismo árbol (dos sesiones, o el agente y vos) se pisan los
marcadores de sesión. El segundo espera y, si el primero corrió completo sobre el mismo HEAD con
el árbol limpio, adopta su veredicto.

**Una señal colgada no traba el gate.** Pasado `gate.signalTimeoutMinutes` (o su `timeoutMinutes`)
se corta con todo su árbol de procesos y queda roja con ese motivo. Una que no llegó a medir
—no arrancó, la cortaron desde afuera— queda `abortada`: tiñe el veredicto, pero no es un rojo de
lo que mide ni gasta el presupuesto del ciclo acotado.

La prueba de vida de todo esto es la sección 6-bis en adelante del self-test.

### Fuera del gate, con quien los corra

Tres controles no van en el gate de cada commit —son caros, no deterministas o dependen del
reloj— y por eso cada uno declara en su clave (`runner`) el pipeline que lo corre; el self-test
verifica que ese pipeline lo invoque:

| Control | Comando | Dónde corre | Qué caza |
|---|---|---|---|
| rojo sin el cambio | `node scripts/cycle-check.mjs --verify-red <base>` | `.github/workflows/ci.yml`, en cada PR | una prueba que pasa igual sin el cambio de producción: un espejo del código |
| deriva | `npm run drift` | `.github/workflows/drift.yml`, semanal | un `STATUS.md` con veredicto vencido (rojo) y reglas que nunca cazaron nada en el historial (aviso) |
| prueba de vida del reviewer | `npm run eval:reviewer` | `.github/workflows/drift.yml`, semanal, si hay clave | que el único sensor inferencial encuentre lo que dice encontrar, como **tasa** contra un umbral |
| investigador de CI | `npm run ci:investigate` | a pedido (`/ci`, subagente `ci-investigator`) | el fallo que sólo aparece en la forja: corrida, job, paso y línea del error, cruzados con el gate local (verde acá y rojo allá = entorno). Necesita red y el CLI logueado: sin eso sale OMITIDO |

`npm run map` muestra todas las piezas del arnés —estas incluidas— por etapa, con su dirección
(guía · freno · sensor) y su tipo (computacional · inferencial). Ver [guias-y-sensores.md](guias-y-sensores.md).

## Hooks del ciclo del agente (`.claude/settings.json`)

Los hooks son **genéricos**: toda la especificidad del repo vive en
`.claude/harness.config.json`, y `.claude/hooks/harness.mjs` es la plomería compartida
(stdin → config → decisión). Cambiar una regla es editar JSON, no código.

| Momento | Hook | Qué hace |
|---|---|---|
| `SessionStart` | `session-start.mjs` | imprime rama, HEAD, cambios sin commitear y `STATUS.md`; avisa si el pre-commit no está instalado o si hay gate pendiente |
| `UserPromptSubmit` | `ask-first.mjs` | si el pedido es informativo (pregunta, reporte sin imperativo), marca el turno: **no se actúa sobre una pregunta**. Además repone el presupuesto de intentos (`loop`): el pedido del humano contesta la escalada |
| `UserPromptSubmit` | `sdd-router.mjs` | clasifica el pedido (feature → ruta SDD, falla → test rojo primero, ambiguo → preguntar una cosa); se calla en lo trivial |
| `UserPromptSubmit` | `graph-first.mjs` | con el índice construido (`graph` → codegraph), empuja a consultarlo **antes** de abrir archivos cuando el pedido es «dónde / quién usa / qué rompe / acoplamiento»; callado si no existe |
| `PreToolUse` Write\|Edit\|mcp__ | `action-guard.mjs` | deniega editar dentro del repo mientras el turno esté marcado como informativo **o** el gate haya agotado el presupuesto de intentos (`loop`); los dos los limpia el próximo pedido del humano |
| `PreToolUse` Write\|Edit\|mcp__ | `protected-paths.mjs` | deniega editar lo que declara `protectedPaths`, también desde una herramienta MCP que escribe (`writeTools`); con una tarea declarada (`task`), además deniega editar fuera de su alcance — y todo, si el alcance todavía no se declaró |
| `PreToolUse` Write\|Edit\|mcp__ | `reuse-guard.mjs` | bloquea boilerplate que ya tiene abstracción (`reuse`) |
| `PreToolUse` Bash | `bash-guard.mjs` | deniega los comandos de `bash.deny`; los de `bash.ask` se los pregunta al humano |
| `PreToolUse` Bash, `mcp__*` | `deploy-guard.mjs` | despliegue: autoriza el punto de entrada (`deploy.entry`) según `approval`, pregunta por desplegar por fuera o por imprimir secretos, bloquea destruir un entorno ([despliegue.md](despliegue.md)) |
| `PostToolUse` Write\|Edit\|mcp__ | `post-edit-check.mjs` | corre el lint **sobre el archivo tocado** y devuelve el error real; marca `.git/gate-dirty` |
| `Stop` | `gate-stop.mjs` | impide cerrar la tarea si se editó código y el gate no quedó verde — salvo con el presupuesto agotado: ahí lo que corresponde es cerrar y escalar |
| `SubagentStop` | `subagent-contract.mjs` | le devuelve el turno a un subagente sensor que cierra sin su veredicto (`subagentOutput`) |

El contrato con Claude Code, que es lo que hace que todo esto funcione: la entrada llega como JSON
por stdin; **exit 0** = seguir (y el stdout de `UserPromptSubmit`/`SessionStart` entra al contexto);
**exit 2** = bloquear, y stderr es lo único que el agente lee. Un `exit 1` es un error del hook, no
una decisión — por eso hay un `invariants` que lo prohíbe en `harness.mjs`.

En git, además:

| Hook | Qué hace |
|---|---|
| `.githooks/pre-commit` | rutas protegidas + lint de los archivos staged + los frenos propios del repo sobre el commit entero (`preCommit.extra`: integridad de aserciones de un kit SDD, marca blanca, artefactos derivados) |
| `.githooks/commit-msg` | además corre `node scripts/cycle-check.mjs --commit`: **las prácticas de XP que este equipo encendió** (`xp` → test primero, lote chico, refactor separado, de a dos), cada una con su fuga declarada y con motivo. Ver [ciclo-desarrollo.md](ciclo-desarrollo.md) |
| `.githooks/commit-msg` | **el trabajo no entra al historial sin quedar registrado**: si el commit toca código, el mensaje referencia el ítem de trabajo (`tracker.issuePattern`) o declara `no-issue: <motivo>`. Agnóstico de forja — ver `docs/trazabilidad.md` |
| `.githooks/pre-push` | **el trabajo entra a `main` por PR, no de un empujón**: falla antes de la red con el motivo y el comando para mover los commits. Complemento local de la protección de rama de la forja. Después corre `node scripts/cycle-check.mjs --push`: **el nombre de la rama sigue el modelo declarado** (`workflow`) y la rama no envejeció sin integrarse |
| `.githooks/post-commit` | opcional: refresca lo derivado (un índice, un grafo) |

Se instalan con `npm run hooks:install` — `core.hooksPath` debe valer `.githooks`; `.git/hooks/`
sólo tiene `.sample` a propósito.

## El self-test: qué prueba exactamente

Es la pieza que distingue un arnés vivo de un arnés decorativo. Genera los casos **desde el
config**, así que una regla nueva queda cubierta sin escribir un caso a mano:

1. cada hook declarado en `settings.json` existe y `node --check` lo parsea;
2. cada ruta del config resuelve y cada regex compila;
3. **los frenos muerden**: por cada regla de `protectedPaths`, `bash.deny`, `bash.ask` y `reuse` reduce el
   patrón a una muestra concreta y verifica que el hook devuelva exit 2 (en `bash.ask`, el
   pedido de confirmación). Las rutas protegidas se prueban también por la vía MCP, con un nombre
   de herramienta derivado de `writeTools`, y cada contrato de `subagentOutput` en las dos
   direcciones;
4. **los frenos no muerden de más**: un archivo normal y un `git status` tienen que pasar;
5. **las reglas del lint muerden**: le pasa el contenido por stdin (`--file <ruta> --stdin`), así
   nunca escribe archivos temporales dentro del árbol de fuentes;
6. el clasificador de pedidos no se degrada, y se calla en lo trivial;
7. las señales del gate existen, son ejecutables y **declaran su `why`**;
8. **el registro no es opcional**: seis casos de `commit-msg` en un repo git temporal —código sin
   referencia, con referencia, con la fuga y su motivo, la fuga pelada, extensión ignorada, un
   merge— todos derivados del config, más un cebo para `artifacts-check`;
9. **el ciclo de desarrollo se cumple**: 16 casos de `cycle-check` derivados de `workflow` y `xp`
   —un nombre de rama fuera del modelo no se empuja, las ramas largas quedan exentas, y las cuatro
   prácticas de XP muerden y dejan pasar la fuga declarada **con motivo**—. Corren sin bash, y las
   prácticas apagadas en este repo se prueban con un cebo `--config` ([ciclo-desarrollo.md](ciclo-desarrollo.md));
10. los subagentes y comandos tienen frontmatter válido (sin él, Claude Code no los ofrece);
11. **los controles fuera del gate están vivos**: `--verify-red` en un repo git temporal (la prueba
    que describe el cambio pasa, la prueba espejo bloquea), la deriva con un STATUS vencido, uno de
    hoy y uno sin fecha, el eval del reviewer con revisores de mentira (uno que acierta, uno
    complaciente, uno que toca la sesión, uno ausente), el mapa con un evento sin clasificar, y que
    el pipeline declarado en cada `runner` los invoque.

Lo que no puede reducir a un ejemplo lo reporta como **omitido**, nunca como pasado.

## Subagentes (`.claude/agents/`)

| Subagente | Para qué | Por qué aislado |
|---|---|---|
| `explorer` | búsqueda amplia; índice antes que lectura de archivos | la exploración contamina el contexto principal |
| `librarian` | consulta la biblioteca de docs (`library`): tabla para un dato, grafo para una relación, documento para un porqué; cita `ruta:línea` y cierra con `COBERTURA:`. Skills `library-index` y `library-migrate` | leer docs a mano llena el contexto y contesta de memoria lo que no encontró |
| `reviewer` | revisa el diff contra los principios BLOCKING de `CONSTITUTION.md` | el review no lo hace quien escribió el código |
| `gate-runner` | corre el gate y reporta veredicto + error real | miles de líneas de log no entran al contexto principal |
| `ci-investigator` | lee el fallo del pipeline remoto con el CLI de la forja (`ci.investigate`) y lo cruza con el gate local | el log de CI no entra al contexto principal, y la evidencia del fallo no sale del agente que lo causó |
| `coder` | implementa una spec con XP en su worktree y su rama: `tasks.md` antes de codificar, prueba roja congelada (`task.mjs lock`), commits con el porqué, gate verde; pregunta ante la ambigüedad y cierra con `ENTREGA:` ([worktrees.md](worktrees.md)) | varios coders en paralelo no se pisan archivos ni rama, y el contexto de cada unidad no ensucia el del orquestador |

## Comandos (`.claude/commands/`)

| Comando | Flujo que evita re-tipear |
|---|---|
| `/gate [fast]` | correr el gate aislado e interpretar el resultado sin reintento ciego |
| `/lesson <incidente>` | ciclo RHO: minar la causa → codificar en el mecanismo más fuerte → validar con el gate |
| `/harness-audit` | prueba de vida: ¿qué comando falla si se viola cada regla? |
| `/harness-port <repo>` | instalar el arnés en otro repo y dejarlo verde allá |
| `/architecture <símbolo>` | medir el radio de impacto con el índice antes de mover código, y dejar el ADR escrito ([arquitectura.md](arquitectura.md)) |
| `/code-index [init]` | verificar (o instalar) el índice del código: sin él, el agente lee caro ([codegraph.md](codegraph.md)) |
| `/ci [rama \| --run <id>]` | leer el fallo de CI con evidencia antes de llamarlo «flaky» ([cicd.md](cicd.md)) |
| `/code <spec>` | partir una spec en unidades sin archivos compartidos y lanzar un `coder` por unidad, cada uno en su worktree ([worktrees.md](worktrees.md)) |

## Skills (`.claude/skills/`)

| Skill | Para qué |
|---|---|
| `new-guardrail` | convierte una regla escrita en prosa en un freno ejecutable, con su prueba de vida |

## Memoria

| Archivo | Contenido | Carga |
|---|---|---|
| `CLAUDE.md` | reglas operativas del repo | siempre |
| `CONSTITUTION.md` | principios versionados con su fuerza y su mecanismo | siempre |
| `STATUS.md` | estado verificado + deuda conocida | `SessionStart` |
| `docs/gotchas.md` | síntoma → causa → regla → mecanismo | bajo demanda / `/lesson` |
| `docs/decisions/` | ADRs: por qué, no qué | bajo demanda |
| `docs/trazabilidad.md` | cómo queda registrado el trabajo, en cualquier forja | bajo demanda |
| `docs/buenas-practicas.md` | la guía de fondo, agnóstica de stack | bajo demanda / `/harness-audit` |

## Conducta ante el error

- **Integridad de aserciones:** jamás se ajusta una aserción para que pase el test. Si el test es
  correcto, se arregla producción; si el test es incorrecto, se corrige en un commit aparte con
  justificación.
- Saltarse la verificación está prohibido (lo bloquea `bash-guard.mjs`). Si el gate estorba, se
  arregla el gate.
- Leer la salida real (archivo, línea, mensaje) antes de reintentar. Reintento sólo con hipótesis
  nueva.
- Presupuesto: **2 intentos** sobre el mismo error; al tercero se para y se escala con el
  diagnóstico. Lo cuenta el gate (`loop`): a la tercera corrida roja con la misma huella, frena
  las ediciones hasta que el humano conteste ([config-reference.md](config-reference.md)).

## Deuda conocida del arnés

- **El ruteo informa, no bloquea.** Nada impide entregar una feature grande sin declarar la ruta
  salvo el criterio del agente y el review: la intención no es verificable por máquina. Lo que sí
  bloquea es `commit-msg`: el trabajo no llega al historial sin registro. Pero pide *un* registro,
  no el *correcto* — que una feature vaya con ítem madre y tareas en vez de un bug suelto sigue
  siendo criterio.
- **`bash.deny` es un guardarraíl, no un sandbox.** Sube el costo del error accidental; un agente
  puede reformular el comando. Para aislamiento real hace falta contenedor o permisos del sistema.
- **`sampleFromPattern` no reduce todos los regex.** Los patrones con lookbehind, backreferences o
  clases anidadas se reportan **omitidos** y hay que probarlos a mano. Preferido a un falso verde.
- **`post-edit-check` corre lint, no el type-check completo** (demasiado lento por edición): el
  typecheck, en los repos que lo tengan, vive en el gate.
- **El lint no usa AST.** Son regex sobre texto: alcanza para las reglas que cubre y no tiene
  dependencias, pero un patrón dentro de un comentario o de un string cuenta igual. Cuando eso
  moleste de verdad, la señal correcta es un linter del stack, no complicar este script.
