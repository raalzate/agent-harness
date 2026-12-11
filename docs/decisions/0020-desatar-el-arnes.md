# ADR 0020 — Desatar el arnés: frenos en el borde, criterio en las instrucciones

- **Fecha:** 2026-12-10
- **Estado:** aceptado
- **Relacionado:** [0005](0005-indice-obligatorio.md) (el índice sigue siendo señal del gate), [0011](0011-ciclo-acotado.md) (el presupuesto de intentos), [0016](0016-biblioteca.md) (el bibliotecario)

## Contexto

Un arnés acumula estructura que en su momento ayudó y que con un modelo más capaz pasa a estorbar.
La guía de Anthropic *Unhobbling agent harnesses* (2026-12-08) lo mide sobre un banco de juguete:
la delegación obligatoria a un especialista subió el costo por tarea ~55% sin mejorar el acierto
(el especialista busca y el agente principal vuelve a buscar); un revisor por paso, ~89%; un
«sé extra cuidadoso», ~11%. Lo que recomienda conservar es lo que este arnés ya tiene: frenos que
marcan un borde (`protected-paths`, `bash-guard`, `deploy-guard`), un chequeo de completitud al
final con criterio claro (el gate y `gate-stop`) y reintentos acotados y visibles (`loop`).

Revisado contra esa guía, el arnés tenía:

1. **Delegación obligatoria.** `graph-first`, la ruta `library` y `CLAUDE.md` mandaban a delegar
   («delegala al `librarian`», «no abras los docs a mano», «lanzá los dos en PARALELO»), y `/code`
   lanzaba `explorer` y `librarian` antes de cada coder aunque el coder consulta los mismos índices.
2. **Refuerzos en mayúsculas** (ÚLTIMO, NO, PARALELO) y «no es opcional» donde bastaba el porqué.
3. **Reglas viejas.** El recordatorio de `SessionStart` nombraba Serena, que el repo ya no usa; el
   gate citaba «2 intentos» literal en la rama donde `loop` está apagado y nadie cuenta.
4. **Ningún canal de fricción.** Un `coder` corre sin nadie mirando; si un freno le muerde de más o
   falta una credencial, nada lo hacía visible.

## Decisión

- **Las instrucciones dicen cuándo conviene, no obligan.** Los índices (`codegraph`,
  `library.mjs`) siguen siendo el camino recomendado para *encontrar*; delegar a `explorer` o
  `librarian` es para búsquedas amplias cuya conclusión basta. El índice sigue siendo obligatorio
  donde lo decide el ADR 0005 (señal del gate) y donde se mide un radio de impacto de diseño.
- **Los frenos no cambian.** Ningún `deny`, ninguna señal del gate, ningún presupuesto se aflojó:
  la guía pide quitar estructura del *prompt*, no los bordes.
- **Regla `REFUERZO`** del lint (`patterns`): en subagentes, comandos, skills y `CLAUDE.md` no van
  `IMPORTANT`/`MUST`/`CRITICAL`, ni `NUNCA`/`SIEMPRE`/`JAMÁS`/`OBLIGATORIO`/`PROHIBIDO` en
  mayúsculas, ni rituales («double-check», «verificá dos veces», `<brainstorm>`,
  «think step by step»). Si hace falta más esfuerzo se sube `effort`; la verificación la hace el
  gate al final.
- **Línea `Fricción:`** en la salida del `coder`, y `/code` la lleva a `/lesson`. Es la forma de que
  el arnés se entere de lo que le hace a un agente desatendido.
- **El presupuesto se cita desde `loop`**, nunca como literal.

## Lo que se acepta a sabiendas

- Sin el mandato, el agente puede abrir un archivo a mano donde el índice habría contestado más
  barato. Se acepta: el costo de leer de más es acotado y visible; el de delegar siempre, no.
- `REFUERZO` no caza «NO» ni «ANTES» en mayúsculas: también marcan una frontera legítima
  («NO cubre la documentación») y un patrón que los cace mordería de más (P3); quedan al
  `reviewer`. Las palabras que en mayúsculas sólo son refuerzo (NUNCA, SIEMPRE, JAMÁS,
  OBLIGATORIO, PROHIBIDO) sí entran: en minúscula, en prosa, pasan.

## Prueba de vida

- `REFUERZO`: el self-test deriva la muestra del patrón y exige que el lint la rechace (sección 4a);
  el lint del repo entero verde es el «no muerde de más».
- `graph-first`: el caso 12b del self-test verifica que nombra al `librarian` para la
  documentación y ofrece los dos subagentes en paralelo sólo en una pregunta mixta.
