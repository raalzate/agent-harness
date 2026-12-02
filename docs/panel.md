# El panel del arnés

Una página HTML autocontenida que contesta de un vistazo tres preguntas: **¿el arnés está vivo?**,
**¿qué dice la memoria del repo?** y **¿qué pasó de verdad en esta máquina?**. Sin dependencias, sin
red (salvo las sondas a `localhost` que declares), sin ningún modelo de lenguaje: se deriva de los
archivos que el arnés ya exige y del registro que el gate escribe.

```bash
node scripts/panel/generar.mjs           # lo escribe en .git/harness-panel/index.html
node scripts/panel/sincronizar.mjs       # lo mismo, pero sólo si algo cambió
node scripts/panel/servir.mjs            # EN VIVO: http://127.0.0.1:4477, se actualiza solo
```

**En vivo.** `servir.mjs` sirve el panel sólo en `127.0.0.1` (lleva el diff y el nombre de la
persona: no se publica en la red) y llama a `sincronizar` cada `panel.serve.everyMs` (5 s).
Regenera cuando cambia la firma: la memoria, el `git status` de cada repo con la fecha de cada
archivo cambiado y la corrida del gate. Además fuerza una regeneración cada
`panel.serve.forceEveryMs` (60 s) para recoger lo que la firma no ve, como el diagnóstico de la
máquina. La página mira `latido.json` y se recarga sola sin perder la pestaña. Abierto como
archivo, el panel dice que es una foto.

**Se genera siempre.** `scripts/gate.mjs` lo regenera al final de **cada** corrida, verde o roja,
así que el panel nunca es más viejo que el último gate. Un panel que hay que acordarse de
regenerar es un panel viejo: dice «verde» de anteayer y nadie sabe que está mirando una foto.
El gate lo corre como proceso hijo, con tiempo límite (`panel.timeoutMs`), e ignora su exit code: si no se pudo generar lo dice, y el veredicto no cambia —ni un panel que sale con 0 vuelve verde a un gate rojo, ni uno colgado cuelga al gate—. Lo que
verifica que el panel genere es el self-test (sección 11).

![El panel de un repo real recién portado: cero alarmas, último gate rojo en esta máquina contra un veredicto en prosa verde, plan al 100 %](https://raw.githubusercontent.com/raalzate/agent-harness/main/docs/img/panel-cabecera.png)

## Qué muestra

Cinco pestañas —seis si el repo declara `panel.increment`—; cada una junta las secciones que
contestan lo mismo (diez eran demasiadas para encontrar algo):

| Pestaña | Secciones (en orden) |
|---|---|
| **Qué hacer** | la bandeja · Plan |
| **Resumen** | el resumen · Ahora |
| **Salud** | la salud del arnés · Estado · Gotchas |
| **Memoria** | la memoria · Fuentes |
| **Reglas** | las reglas |
| **Incremento** | cómo avanzó el código, por días y por horas (sólo con `panel.increment`) |

Cada sección conserva su `id`, así que `#ahora`, `#estado`, `#gotchas`, `#plan` o `#fuentes`
siguen abriendo donde están. Cada pestaña abre con **un** bloque «Qué hacer»: lo accionable de
sus secciones, con dueño (👤 humano o 🤖 agente) y comando; el número de la pestaña es cuántas
acciones tiene. Las reglas de reparto viven en `scripts/panel/leer-resumen.mjs` y cada una nombra
el dato del que sale: el panel no opina.

- **Qué hacer (portada).** Lo que le toca a la persona (decidir · hacer · esperando a un tercero ·
  sus frentes) y lo que puede hacer el agente (ya · espera algo tuyo · espera a otro · después).
  Sale de `panel.inbox` (el caché que deja el adaptador de tu gestor), del gate y de la máquina.
  Sin `panel.inbox` lo dice, y muestra sólo el gate y la máquina.
- **Resumen.** De quién es el informe (`panel.owner`), el estado en **una** frase, qué falla y por
  qué importa (`gate.signals[].why`), la tendencia del gate en esta máquina y el diagnóstico de la
  máquina (`panel.doctor`).
- **Ahora · pipeline.** La última corrida dibujada como un pipeline: etapas en columnas
  (`panel.pipeline.stages`), cada señal un job con qué verifica, cuánto tardó y su último verde.
  Cada señal roja trae el **error real** —las líneas que el gate guardó en el registro—, cómo
  reproducirla y, si una deuda de la bitácora la nombra, su remedio.
- **Salud.** Un indicador por dimensión: hooks vivos, frenos encendidos, señales con `why`,
  controles fuera del gate con corredor, etapas con control, incidentes con freno ejecutable y,
  de la última corrida, self-test y latencia. Si fallan hooks, frenos o self-test la salud es
  ROJA: ahí un freno deja de frenar en silencio.
- **Estado.** La deuda accionable: cada ítem de «Deuda conocida» cruzado por su `#n` con el evento
  de la bitácora —detalle, dueño y cómo se cierra—.
- **Botón «🤖 Prompt».** En cada acción, señal roja y deuda: copia una instrucción lista para el
  agente con la evidencia que el panel ya tiene. Si la acción es del humano, el prompt pide
  **preparar** y no ejecutar nada hacia afuera sin autorización.

De dónde sale cada sección:

| Sección | De dónde sale | Qué contesta |
|---|---|---|
| **Salud** | `taxonomy`, `install.activators`, `.claude/settings.json`, `gate.signals`, toda clave con `runner`, `.claude/agents`, `.claude/commands`, `.claude/skills` | ¿cada pieza instalada está viva? El mapa guía/freno/sensor por etapa (la misma función que `node scripts/harness-map.mjs`), los frenos instalados sin la clave que los enciende («instalado y muerto»), los hooks que no existen, las señales sin `why`, los controles fuera del gate sin nadie que los corra |
| **Memoria** | las guías (`CLAUDE.md` y sus `@imports`, la del usuario, las de arriba y la local), `.claude/skills` · `agents` · `commands` del repo y del usuario, la memoria automática de esta máquina, las transcripciones, `docs/decisions/` | la memoria del agente como LLEGA: qué lee al arrancar y cuánto pesa, qué entra sólo cuando algo lo dispara y cuánto se usó, qué recuerda esta máquina y si todavía apunta a algo que existe (ver abajo) |
| **Ahora** | git, `gate.marker`, `gate.registry`, `panel.probes`, `panel.tracker`, las transcripciones locales | lo que corrió EN ESTA MÁQUINA: la última corrida del gate señal por señal (con su último verde y el HEAD sobre el que valió), si hay código editado sin gate, el árbol de cada repo, los servicios locales, qué dice hoy el gestor de los ítems que la memoria cita, cuántos tokens se gastaron |
| **Plan** | `tracker.artifactsIn` → las casillas del plan en la historia de git, o las fechas de los ítems del gestor | el burn-down: alcance, hecho y pendiente en el tiempo, con la línea ideal si hay fecha objetivo. Sin fuente, OMITIDO (ver abajo) |
| **Estado** | `status.file` | la prosa verificada, con su fecha: veredicto, señales, bloqueos, deuda |
| **Gotchas** | `incidents.file` | cada incidente con su mecanismo; un puntero muerto sale en rojo |
| **Reglas** | `sources.constitutions`, el config | los principios con su fuerza y su mecanismo, las señales del gate, cada freno declarado, el ciclo de desarrollo |
| **Fuentes** | — | qué archivo alimentó el panel, su hash, y las advertencias de formato |

Toda alarma de la pestaña Salud **nombra el comando que ya la pone en rojo**: el panel no inventa
criterios, muestra los que un freno ya hace cumplir.

La prosa y la máquina van en pestañas distintas a propósito. «STATUS dice verde» y «el gate salió
verde acá, hace diez minutos, sobre este HEAD» son datos distintos, y confundirlos es el defecto
que el panel existe para no tener. Una señal sin registro no se pinta verde: se dice que no corrió
en esta máquina.

## Dónde se escribe, y por qué

Por defecto en `.git/harness-panel/` (`panel.out`). El arnés no escribe en el árbol de fuentes
(P7): un watcher vivo vería aparecer y desaparecer archivos. `.git/` existe en todo repo, ningún
watcher lo mira y ningún `.gitignore` necesita nombrarlo. En un worktree, donde `.git` es un
archivo, se resuelve el `gitdir` real.

En CI se publica como artefacto (`.github/workflows/ci.yml`, paso `panel`): el mismo HTML que ve
el desarrollador, adjunto a cada corrida.

## Portarlo a otro repo

No hay nada que portar: sin la clave `panel` sale igual, con defaults que se deducen de claves que
el arnés ya tiene (`status.file`, `incidents`, `tracker.issuePattern`, `tests.filePattern`,
`docs.proseRoots`). Lo que conviene declarar (cada clave, en la referencia del config del arnés, sección `panel`):

- **`panel.owner`** — de quién es el informe: una variable de entorno o de un `.env` ignorado.
  Sin dato se usa `git config user.name`; nunca se inventa y nada personal queda versionado.
- **`panel.doctor`** — el comando que diagnostica la máquina (una sección por línea `N. Título`,
  un chequeo por línea `✔|⚠|✘ texto`, el arreglo en la siguiente `→ comando`).
- **`panel.inbox`**, **`panel.focus`** y **`panel.triage`** — la bandeja y el foco que deja el
  adaptador de tu gestor, y el vocabulario de tu equipo: qué cuenta como decisión del humano,
  qué ítem espera a un tercero y cómo se llama, con qué comando se toma una tarea. El arnés no
  conoce ningún gestor: un comando que no declaraste no aparece en ningún prompt.
- **`panel.pipeline.stages`** — las etapas con que se agrupan tus señales del gate.
- **`panel.tasks`** — cómo se invoca una tarea en tu stack. Con esto, el panel verifica que las
  tareas que cita la memoria existan en el manifiesto. Sin esto no extrae ninguna: adivinar el
  ejecutor de tareas de otro lenguaje es cablear un lenguaje.

  | Stack | `tasks` |
  |---|---|
  | Node | `{ "manifest": "package.json", "key": "scripts", "invocation": "npm run" }` |
  | Make / just / Gradle | `{ "invocation": "make" }` — sin manifiesto JSON, se muestran sin verificar |

- **`panel.repos`** — en un monorepo o una plataforma de varios repos, los árboles hermanos que se
  muestran junto a la raíz.
- **`panel.probes`** — los servicios locales que tu equipo levanta (`http://localhost:…/health`).
- **`panel.tracker.command`** — para que las citas a ítems de trabajo muestren su estado de hoy.

## El burn-down: depende de dónde viva el plan

![Burn-down de un plan que vive en GitHub: el alcance creció de 101 a 229 tareas, todas cerradas](https://raw.githubusercontent.com/raalzate/agent-harness/main/docs/img/panel-burndown.png)

Se calcula en el panel a partir de fechas que ya están en los datos, así que no depende de ninguna
herramienta: cada fuente sólo tiene que dar ítems con fecha de alta y de cierre. Qué fuente se usa
lo decide `tracker.artifactsIn` (o `panel.plan.source`):

| Caso | De dónde sale | La serie |
|---|---|---|
| **el plan vive en el repo** | las casillas `- [ ]` / `- [x]` de `panel.plan.files` (default `<specsDir>/**/tasks.md`) | un solo `git log --first-parent` de la rama base: cada commit suma o resta las casillas que su diff agrega o quita. Versionado: la misma serie para todo el equipo. Lo tildado y no commiteado se muestra aparte, sin fecha |
| **el plan vive en el gestor** | los ítems de `panel.tracker.command` con `createdAt` y `closedAt` | alta = suma alcance ese día; cierre = suma hecho ese día. Es la misma respuesta que usan las citas: ninguna llamada de más |
| **no hay plan** | — | **OMITIDO** con su motivo. Un plan vacío y uno que no existe no se pueden ver igual |

**Cero costo y determinista:** la serie usa las fechas de los datos —la del commit, la del ítem—,
nunca la de hoy. Con el mismo HEAD (o la misma respuesta del gestor), el mismo burn-down, en
cualquier máquina. Se dibuja como SVG dentro del HTML, sin librerías.

Con `panel.plan.dueDate` se dibuja la línea ideal; sin fecha objetivo no se inventa ritmo. El panel
dice lo que el número NO afirma: es conteo de ítems y no esfuerzo, hecho no es entregado, y un
alcance que crece se ve crecer en vez de esconderse como avance que baja.

## La memoria: como llega, no como está escrita

Las fuentes versionadas (STATUS, gotchas, constitución) son lo que el arnés EXIGE. La memoria es
otra cosa: lo que el agente lee sin que nadie se lo pida. La pestaña la ordena por cómo llega (ADR
0010):

| Capa | Qué muestra | Sensor |
|---|---|---|
| **Al arrancar** | cada pieza que entra en CADA sesión —guías con sus `@imports`, el índice de la memoria automática (sus primeras 200 líneas), las descripciones de skills, subagentes y comandos, lo que imprime el hook de sesión— con quién la ve y ≈tokens | `memory.injectBudgetTokens`: más que eso es ruido que compite con el pedido. El total es un PISO: el prompt del sistema, las herramientas, MCP y los plugins no se ven desde el repo |
| **Selectiva** | el cuerpo de cada skill, subagente y comando (lo que cuesta al dispararse), lo que pueden inyectar los hooks de pedido, los documentos que la guía cita, las guías de subcarpeta | cuántas veces se usó cada pieza en la ventana, leído de las transcripciones de este repo en esta máquina: una pieza cara sin uso ACÁ merece una revisión |
| **Personal** | la memoria automática de Claude Code en esta máquina: cada entrada con su tipo, su edad, sus lecturas y las rutas del repo que cita | rutas que no resuelven contra lo que git versiona (¿vencida, abreviada o de otro repo? el panel no afirma cuál), entradas que el índice no anuncia |
| **Versionada** | los ADR con su estado | un estado que no se lee |

![Pestaña Memoria: lo que el agente lee al arrancar, pieza por pieza, con quién la ve y ≈tokens](https://raw.githubusercontent.com/raalzate/agent-harness/main/docs/img/panel-memoria.png)

![Memoria selectiva: skills, subagentes y comandos con su costo fijo y al dispararse, y cuánto se usaron](https://raw.githubusercontent.com/raalzate/agent-harness/main/docs/img/panel-selectiva.png)

**Qué se ejecuta y qué no.** Para saber qué inyecta el hook de sesión hay que correrlo, y eso es
ejecutar código del repo en cada gate: es opt-in (`memory.runSessionHooks: true`), sólo los hooks
de arranque, sólo `node <script>` del repo. Los hooks de PEDIDO no se ejecutan nunca —uno puede
escribir el marcador de `ask-first`—: lo que inyectan se mide desde el config con
`memory.promptSources` (`[{ hook, key }]`), y un hook sin fuente declarada figura «no medido».

**Qué es de quién.** Lo versionado lo ve el equipo; lo del home, lo ignorado por git y la memoria
automática, sólo esta máquina. Si una regla importante vive en la segunda columna, en otra máquina
no existe. Los tokens son una estimación (caracteres / 4) y así se dicen.

## El gestor de trabajo, sin conocer ninguna forja

El panel extrae de la memoria dónde se cita un ítem (con `tracker.issuePattern`: `#123`, `AB#123`,
`PROJ-123`). Qué dice HOY ese ítem lo pregunta a un comando que declara el repo: recibe los ids
citados como argumentos y devuelve por stdout

```json
{ "items": [{ "id": "#12", "title": "…", "state": "closed", "url": "https://…", "type": "issue",
               "createdAt": "2026-09-01", "closedAt": "2026-09-04" }],
  "summary": { "total": 40, "closed": 31 } }
```

`inPlan: false` marca un ítem que viene sólo porque la memoria lo cita: se muestra en las citas y no
cuenta como alcance del burn-down (default `true`). `summary` es opcional (el avance del tablero, que es conteo y no esfuerzo). `closedStates` dice qué
estados cuentan como cerrados. Si el comando falla, el panel lo dice con el error: un gestor vacío
y uno inalcanzable no se pueden ver igual.

El adaptador es del repo y no del arnés, porque ningún script del arnés conoce una forja. Con
GitHub, por ejemplo, alcanza con un script de diez líneas sobre `gh issue view <n> --json
number,title,state,url` que arme esa forma.

Con `fronts` el adaptador agrega el **avance por frente** (una épica, un hito, un proyecto), que se
dibuja debajo del total con una fila al pie:

```json
"fronts": [{ "id": "E-1", "title": "Pagos", "url": "https://…", "total": 12, "closed": 7, "inProgress": 3 }]
```

El porcentaje lo calcula el panel. Un frente que no cuadra (cerrados > total, negativos, no enteros)
se descarta entero: un frente al 140 % es un adaptador roto, y pintarlo sería creerle.

## El incremento: cómo avanzó el código, por días y por horas

El gate dice si el repo está sano y el gestor si un ítem se cerró; ninguno de los dos muestra
**cuánto** avanzó el código, ni **cuándo** se trabajó. La pestaña «Incremento» lo contesta desde
la historia de git, con filtros en la página (ventana de 7, 14, 30 o 90 días · el equipo o todos ·
un repo):

- indicadores con su delta contra la ventana anterior del mismo largo: commits, incremento neto en
  líneas, líneas agregadas y quitadas, ítems de trabajo citados, días y horas con commits;
- el neto acumulado, las líneas por día, los commits por día y repo, y la grilla **día × hora**;
- las tablas por repo, por ítem de trabajo y por día.

`node scripts/increment.mjs` (`npm run increment`) lee `git log` de los repos de
`panel.increment.repos` y deja un caché en `panel.increment.file` (default del ejemplo:
`.git/harness-increment.json`, fuera del árbol de fuentes). Leer la historia de varios repos tarda,
así que el panel muestra el caché que hay con su hora y, si tiene más de `maxAgeMinutes`, relanza
el comando **desprendido**: nunca espera.

Qué no cuenta como incremento: los merges, los commits raíz (una importación), los gemelos que deja
un rebase o un cherry-pick con `--all`, los asuntos de `skipSubjects` (el squash con que la forja
completa un PR repitiendo la rama) y los archivos de `exclude` (lockfiles, compilado y terceros por
defecto). «Del equipo» se decide por autor (`authors`, la identidad git de cada repo en esa
máquina y `HARNESS_INCREMENT_AUTHORS`) sin versionar correos de nadie; el caché tampoco los guarda:
por commit sólo quedan repo, instante, si es del equipo, líneas, archivos y referencias.

Son líneas y commits, no valor: un día de +3 000 puede ser un generador, y uno de −400 una buena
limpieza. Sirve para ver el ritmo y los huecos, no para comparar personas.

## Lo que NO hace

- **No bloquea nada.** Es un sensor para mirar, no un freno. `--verificar --estricto` lo arma sin
  escribir y sale con 1 si no genera o si hay alarmas, para quien lo quiera como señal del gate (así
  lo usa un repo cuyo self-test no cubre el panel); este repo no lo usa así porque cada alarma ya tiene
  su comando rojo en el gate.
- **No es del equipo.** Tokens, registro del gate y árbol de trabajo son de esta máquina. El
  artefacto de CI es el de esa corrida.
- **No lee el gestor sin permiso.** Sin `panel.tracker.command` no hay red hacia ninguna forja.
