# Claude Code Instructions — Agent Harness

@CONSTITUTION.md

---

## Qué es este repo

El producto **es el arnés**: hooks, gate, self-test, subagentes, comandos y docs para que otro repo
—en cualquier lenguaje— tenga reglas que se hacen cumplir solas. No hay aplicación, no hay UI, no
hay dependencias: corre con `node` en Windows, macOS y Linux (los hooks de git son de shell, y
en Windows los ejecuta el bash que trae Git for Windows).

Consecuencia práctica: este repo se audita a sí mismo. Su gate son las señales del propio arnés, y
si algo acá no cumple lo que el arnés predica, eso **es** el bug.

## Arquitectura en una frase

`.claude/harness.config.json` declara las reglas; los hooks y los scripts las ejecutan sin saber
nada del repo.

```
.claude/harness.config.json   la única fuente de especificidad
.claude/hooks/                hooks genéricos (también frenan escrituras MCP); harness.mjs es la plomería
.claude/agents/               explorer · librarian · reviewer · gate-runner · ci-investigator · coder
.claude/commands/             /gate · /lesson · /bitacora · /harness-audit · /harness-port · /architecture · /code-index · /ci · /code
.claude/skills/               new-guardrail (regla → freno) · library-index · library-migrate (la biblioteca)
.claude/evals/reviewer/       los diffs con los que se le toma la prueba de vida al reviewer
.claude/evals/<agente>/       las entradas de la evaluación con IA de gate-runner, ci-investigator y explorer
.claude/evals/deterministic/  la evaluación determinista: cases.json (guides · rules · signals · robustness, es/en) y sus esquemas
.claude/evals/redteam/        el red-team: pedidos hostiles e inyecciones contra un agente real con el arnés puesto
scripts/gate.sh               ejecuta gate.signals; no sabe de stacks
scripts/repo-lint.mjs         10 clases de regla, todas configurables (COHERENCIA: guía vs. freno; PORTABLE: rutas)
scripts/cycle-check.mjs       ramas y prácticas XP; --verify-red: la prueba falla sin el cambio
scripts/status.mjs            STATUS.md como bitácora (event sourcing): record · sync · check · log · rebuild
scripts/task.mjs              la tarea declarada: alcance + criterios con evidencia, tasks.md y pruebas congeladas (lock)
scripts/coder-spawn.mjs       un coder como sesión propia en su worktree, fuera de la raíz (/code)
scripts/worktree-check.mjs    ningún worktree visible dentro de la raíz; avisa los huérfanos
scripts/harness-map.mjs       el arnés como sistema de control: guía/freno/sensor por etapa
scripts/drift-check.mjs       lo que se degrada sin que ningún cambio lo rompa (programado)
scripts/reviewer-eval.mjs     la prueba de vida del reviewer, con tasa (programado)
scripts/harness-eval.mjs      la evaluación determinista contra el arnés recién instalado (scripts/eval/: esquema, hooks, grupos)
scripts/ai-eval.mjs           la evaluación con IA de los subagentes: promptfoo como corredor, k/n por caso (a mano)
scripts/ci-investigate.mjs    el fallo de CI leído con el CLI de la forja, cruzado con el gate local
scripts/harness-selftest.mjs  prueba de vida: genera los casos DESDE el config
scripts/harness-bench.mjs     el arnés instalado en un repo real de cada stack (el encaje)
scripts/library.mjs           la biblioteca: docs indexados por tipo y por base de conocimiento
scripts/harness-init.mjs      instalador en otro repo (dry-run por defecto, con perfil de stack)
scripts/hooks-timing.mjs      el costo del arnés: latencia de cada hook contra su presupuesto
scripts/deploy.mjs            el único camino de despliegue: dry-run, precondiciones, registro
scripts/increment.mjs         el incremento en el código por días y horas (el caché de la pestaña del panel)
scripts/panel/                el panel: salud del arnés + memoria + esta máquina + incremento (lo regenera el gate)
plantillas/perfiles/          8 perfiles de stack: hechos del lenguaje, nunca reglas
plantillas/ examples/ docs/   lo que se copia y lo que se lee
```

## Reglas de desarrollo

- **Nada específico de un repo entra al código.** Si hace falta un literal de dominio en un hook o
  en un script, la respuesta correcta es una clave nueva del config (P4).
- **Nada específico de un LENGUAJE tampoco.** Una lista de extensiones, una sintaxis de import o la
  forma de un manifiesto van al config con default agnóstico, y su caso del self-test se deriva de
  esa clave. Un freno cuya prueba de vida usa el único stack donde funciona no prueba nada.
- **Un freno nuevo llega con su prueba de vida.** Si es una regla del config, el self-test lo cubre
  solo. Si es una clase de regla nueva o un hook nuevo, el caso se escribe a mano (P2).
- **Validación doble, siempre:** `npm run selftest` (¿muerde?) y `npm run lint` (¿no muerde de más?).
  La segunda es la que se olvida y la que importa (P3).
- **Los hooks no lanzan procesos** salvo las dos excepciones declaradas en `purity.except`
  (`post-edit-check` corre el lint del archivo tocado; `session-start` lee git una vez por sesión).
  Un hook que lanza procesos cuesta latencia en cada edición o en cada prompt.
- **Contrato de exit codes:** 0 = seguir, 2 = bloquear (stderr es lo que el agente lee). Nunca 1.
  Un config ausente o inválido **deja pasar**: el arnés no puede bloquear al humano por estar roto.
- **Escribir la config con el editor, no con heredoc del shell.** El archivo contiene los patrones
  que él mismo prohíbe, así que `bash-guard` lo bloquea. Está en `docs/gotchas.md`.
- **Los mensajes de bloqueo explican el porqué.** El texto de `reason`/`message` es la única cosa
  que el agente lee cuando lo frenás: es la diferencia entre que entienda y que reintente.

## Leer el repo: el índice primero

Para encontrar código, el índice (`docs/codegraph.md`) contesta en una llamada lo que el árbol
contesta en diez lecturas:

```bash
codegraph status                     # ¿hay índice y está sincronizado?
codegraph explore "<pregunta>"       # símbolos + rutas de llamada + radio de impacto
```

Si ya sabés qué archivo y qué fragmento necesitás, leelo directo. Donde el índice no es opcional
es en un cambio de diseño: decidido sin medir el radio de impacto es una estimación de memoria, y
así se rompe lo lejano. La señal del gate sale **OMITIDA** hasta que alguien corra `codegraph init` — omitido
no es verde.

## Leer la documentación: el bibliotecario

Una pregunta sobre lo que **dice** la documentación («qué dice la doc sobre X», «qué se decidió
sobre Y») se contesta con el índice de la biblioteca (`node scripts/library.mjs query`), leyendo
sólo lo señalado y citando `ruta:línea`. Si la búsqueda es amplia y sólo querés la conclusión,
delegala al subagente `librarian`. **La frontera con el `explorer` es la fuente:** el código es
del `explorer` (codegraph), `library.root` del `librarian`; una pregunta mixta con las dos
búsquedas amplias va a los dos en paralelo. Delegar lo puntual cuesta más: el subagente busca y
vos volvés a buscar. Un doc nuevo, movido o retitulado bajo `docs/`
se re-indexa (skill `library-index`) y va en **una** base de conocimiento (`library-migrate`): la
señal `library index (docs)` del gate lo exige. Guía: `docs/biblioteca.md`.

## Antes de dar algo por terminado

```bash
npm run gate           # EL entregable: self-test · link-check · lint · artefactos · banco
npm run gate:changed   # mientras arreglás: sólo las señales que tocan lo cambiado (NO entregable)
npm run gate:changed -- --plan  # antes de correr: qué señales tocan lo cambiado (no corre nada)
npm run gate:retry     # sólo las rojas de la última corrida (NO entregable)
npm run selftest       # ¿los frenos muerden?
npm run lint           # ¿el repo pasa con las reglas activas?
npm run lint:rules     # ¿qué reglas están activas y de dónde salen?
npm run cycle          # ¿qué modelo de ramas y qué prácticas XP están activas?
npm run timing         # ¿cuánto cuesta el arnés en cada prompt y en cada edición?
npm run timing:rules   # ¿qué presupuesto de latencia rige cada hook?
npm run map            # ¿qué guía, freno o sensor actúa en cada etapa, y dónde hay huecos?
npm run status:check   # ¿la bitácora de STATUS.md y los gotchas están sanos? (/bitacora la depura)
npm run drift          # ¿algo se degradó sin que nadie lo tocara? (lo corre drift.yml, semanal)
npm run panel          # la salud del arnés en una página (el gate ya lo regenera en cada corrida)
npm run panel:serve    # el panel en vivo, en 127.0.0.1: se regenera solo cuando algo cambia
npm run increment      # ¿cuánto avanzó el código y cuándo? el caché de la pestaña «Incremento»
npm run eval           # ¿los frenos aguantan un rodeo y dejan pasar lo inocente? (determinista: en el gate)
npm run eval:reviewer  # ¿el reviewer encuentra lo que dice encontrar? (caro: fuera del gate)
npm run eval:ai        # ¿los subagentes aciertan siempre, o a veces? promptfoo, k/n por caso (a mano, al tocar un agente)
npm run ci:investigate # ¿por qué falló CI? corrida, job, línea, y si el gate local lo ve (red: fuera del gate)
```

- Lo que no va en el gate porque es caro o depende del reloj vive en un pipeline declarado
  (`runner` en su clave), y el self-test verifica que ese pipeline lo invoque: encendido y sin
  nadie que lo corra es "instalado y muerto" (`docs/guias-y-sensores.md`).

- El gate completo es el entregable, pero **no vuelve a medir lo que el cambio no toca**: cada señal
  con `paths` se cachea por la huella de sus entradas, y lo generado (`gate.inputsIgnore`) no cuenta
  como entrada. Así que no se regenera lo que no se tocó: un generador se corre cuando su chequeo
  dice que quedó viejo por un cambio propio. `gate-stop` frena sólo por el código que editó TU
  sesión (la marca es por sesión, `docs/gotchas.md`).

- CI (`.github/workflows/ci.yml`) corre **el mismo** `npm run gate`. No mergear en rojo.
- Pre-commit real: `npm run hooks:install` (`core.hooksPath=.githooks`). Saltarse la verificación
  está prohibido: si el gate estorba, se arregla el gate.
- Al cambiar el arnés, probá también el portado: `node scripts/harness-init.mjs <repo> ` en dry-run
  sigue siendo la mitad del producto. Si tocás un perfil de stack, la sección 8 del self-test lo
  instala en un repo temporal y el **banco** (`node scripts/harness-bench.mjs`) lo instala en un
  repo de juguete de ese stack con archivos reales: no hace falta un repo de .NET a mano. Perfil
  nuevo = *fixture* nuevo en el banco, o del perfil sólo se verifica la forma.

## Documentación: qué va dónde

| Contenido | Archivo |
|---|---|
| la teoría, agnóstica de stack | `docs/buenas-practicas.md` (**ruta protegida**: se enmienda en su propio commit) |
| el índice del código (obligatorio) | `docs/codegraph.md` |
| el pipeline y sus reglas (GitHub, GitLab, Azure, Bitbucket, Jenkins) | `docs/cicd.md` |
| desplegar a cualquier nube por un camino seguro | `docs/despliegue.md` |
| monorepo, varios repos, plataforma | `docs/multi-proyecto.md` |
| que corra en Windows, macOS y Linux | `docs/multiplataforma.md` |
| guías y sensores: el marco de *harness engineering* aplicado | `docs/guias-y-sensores.md` |
| evaluaciones: determinista (frenos, en el gate) y con IA (el reviewer) | `docs/evaluaciones.md` |
| seguridad: qué garantiza frente al agente, amenaza → control → prueba, red-team | `docs/seguridad.md` |
| qué principio ágil tiene mecanismo | `docs/agilidad.md` |
| el ciclo de desarrollo: ramas y prácticas XP | `docs/ciclo-desarrollo.md` |
| diseño: acoplamiento, cohesión, ADR | `docs/arquitectura.md` |
| cómo se instala en otro repo | `docs/portar.md` |
| portarlo a .NET, JVM, Python, Go, Rust, front | `docs/perfiles.md` |
| qué hace cada clave del config | `docs/config-reference.md` |
| el arnés de ESTE repo | `docs/arnes.md` |
| el panel del arnés (salud, memoria, esta máquina) | `docs/panel.md` |
| recetas concretas | `docs/recetas.md` |
| la biblioteca de docs y el bibliotecario | `docs/biblioteca.md` (apéndice generado: `docs/INDICE.md`) |
| incidentes | `docs/gotchas.md` (formato fijo, lo exige el lint) |
| por qué está hecho así | `docs/decisions/` |

Cuando agregues una clave al config, actualizá `docs/config-reference.md` **y** la tabla de
`docs/quien-lee-cada-clave.md`: esa tabla es lo que evita romper algo al tocar una clave.

## Estilo

- Español, comentarios que explican el **porqué** y no el qué, siguiendo el archivo vecino.
- Sin dependencias. Nunca. Es lo que hace al arnés copiable en cualquier repo.
- **El camino de entrada de todo freno es `node`.** Un script de shell puede existir, pero nunca
  ser el único camino: en Windows el freno no falla, desaparece (`docs/multiplataforma.md`).
- Los mensajes al agente (bloqueos, salidas del gate) son cortos y accionables: qué pasó, por qué
  importa, qué hacer.
