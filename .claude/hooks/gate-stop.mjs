#!/usr/bin/env node
/**
 * Stop — no se cierra la tarea con código editado y el gate sin correr.
 *
 * "Test verde ≠ compila ≠ entregable": el marcador `.git/gate-dirty` lo pone
 * `post-edit-check.mjs` en cada edición de código y lo borra `scripts/gate.mjs`
 * cuando TODAS las señales salen verdes.
 *
 * Con una excepción: si el gate agotó el presupuesto de intentos (`loop.marker`), el hook DEJA
 * cerrar. Obligar a seguir con el gate rojo es exactamente el bucle sin límite que el ciclo
 * acotado corta: lo que corresponde es parar y escalar, y para escalar hay que poder cerrar.
 */
import fs from "node:fs";
import { readInput, loadConfig, deny, allow, rutaDeEstado, leerMarcaGate } from "./harness.mjs";

const input = await readInput();
const config = loadConfig();
if (!config) allow();

// Si el propio hook ya bloqueó una vez y el agente sigue en loop, no insistir.
if (input?.stop_hook_active) allow();

if (config.loop?.marker && fs.existsSync(rutaDeEstado(config.loop.marker))) allow();

const marca = leerMarcaGate(config);
if (!marca) allow();

// Solo frena lo de ESTA sesión: con otra sesión editando en la misma raíz, su edición volvía a poner
// la marca y este hook frenaba para siempre a quien ya tenía el gate verde. Una entrada
// sin sesión (escritura sin `session_id`) o una marca vieja (sin dueño) frenan a todos.
const sesion = input?.session_id ?? null;
const pendientes = marca.vieja ? [] : Object.entries(marca.archivos).filter(([, e]) => !e?.sesion || !sesion || e.sesion === sesion).map(([rel]) => rel);
const ajenos = marca.vieja ? 0 : Object.keys(marca.archivos).length - pendientes.length;
if (!marca.vieja && !pendientes.length) allow();

/** Dónde está el gate: el último veredicto con su hora y si hay uno corriendo ahora (el cerrojo). */
function estadoDelGate() {
  const partes = [];
  try {
    const reg = JSON.parse(fs.readFileSync(rutaDeEstado(config.gate?.registry ?? ".git/harness-gate.json"), "utf8"));
    if (reg?.veredicto) partes.push(`último gate: ${String(reg.veredicto).toUpperCase()} (${reg.modo ?? "?"}) sobre ${reg.head ?? "?"} el ${reg.fecha ?? "?"}`);
  } catch {
    partes.push("no hay registro de un gate anterior");
  }
  const cerrojo = config.gate?.lock === false ? null : rutaDeEstado(config.gate?.lock?.file ?? ".git/gate.lock");
  if (cerrojo && fs.existsSync(cerrojo)) {
    let quien = "";
    try {
      const l = JSON.parse(fs.readFileSync(cerrojo, "utf8"));
      quien = l?.pid ? ` (PID ${l.pid}, desde ${l.inicio ?? "?"})` : "";
    } catch { /* sin detalle */ }
    partes.push(`hay un gate corriendo o en cola ahora${quien}: su veredicto puede limpiar esto`);
  }
  return partes.join(" · ");
}

const muestra = pendientes.slice(0, 8).join(", ") + (pendientes.length > 8 ? ` y ${pendientes.length - 8} más` : "");
deny(
  (marca.vieja
    ? `GATE PENDIENTE: la marca del gate es de antes del registro por sesión (sin dueño conocido) y el gate no quedó verde.\n`
    : `GATE PENDIENTE: esta sesión editó código que el gate todavía no midió en verde: ${muestra}.\n`) +
    (ajenos ? `(Otra(s) sesión(es) tienen ${ajenos} archivo(s) sin medir: no te frenan.)\n` : "") +
    `Estado: ${estadoDelGate()}.\n` +
    `Corré \`${config.gate?.command ?? "node scripts/gate.mjs"}\` (o el subagente \`gate-runner\`) y arreglá lo que salga rojo.\n` +
    (config.gate?.changedCommand ? `Mientras arreglás, \`${config.gate.changedCommand}\` repite sólo las señales que tocan lo cambiado (de desarrollo: no cierra este aviso).\n` : "") +
    `Si el trabajo no es entregable todavía, decilo explícitamente en el mensaje final: reportar "listo" sin gate verde es una violación, no un descuido.`,
);
