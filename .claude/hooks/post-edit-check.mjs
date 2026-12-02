#!/usr/bin/env node
/**
 * PostToolUse Write|Edit|MultiEdit|mcp__* — el freno de mayor retorno.
 *
 * Corre el lint del repo SOBRE EL ARCHIVO TOCADO y devuelve el error real al agente
 * (archivo, línea, mensaje), en vez de dejar que se entere en el gate diez ediciones
 * después. El typecheck completo es demasiado lento por edición: vive en el gate.
 *
 * Además marca `.git/gate-dirty` para que el hook Stop sepa que hay código sin verificar.
 */
import { spawnSync } from "node:child_process";
import { readInput, loadConfig, deny, allow, targetPath, markGateDirty, escribe, escrituraAmplia, underAny, codeExtensions, REPO_ROOT } from "./harness.mjs";

const input = await readInput();
const config = loadConfig();
if (!config) allow();
if (!escribe(input, config)) allow();

// Una escritura MCP sin archivo (todo el proyecto, un directorio) no se puede lintear por
// archivo, pero pudo tocar código: el gate queda pendiente y lo decide el barrido completo.
if (escrituraAmplia(input, config)) {
  markGateDirty(config, null, input?.session_id ?? null);
  allow();
}

const rel = targetPath(input, config);
if (!rel || rel.startsWith("..")) allow();

// Qué cuenta como código sale del config; el default agnóstico es UNO y vive en `harness.mjs`
// (dos listas son dos verdades: ya divergieron una vez y dejaron el barrido del lint ciego).
const codeExt = codeExtensions(config.gate?.codeExtensions);
const isCode = codeExt.some((ext) => rel.toLowerCase().endsWith(ext.toLowerCase())) &&
  underAny(rel, config.gate?.codeGlobs ?? []);
if (isCode) markGateDirty(config, rel, input?.session_id ?? null);

if (!isCode) allow();

const [cmd, ...baseArgs] = config.lint?.command ?? [];
if (!cmd) allow();

const res = spawnSync(cmd, [...baseArgs, config.lint?.fileFlag ?? "--file", rel], {
  cwd: REPO_ROOT,
  encoding: "utf8",
});

if (res.status && res.status !== 0) {
  deny(
    `LINT DEL REPO EN ROJO tras editar \`${rel}\`:\n\n` +
      `${(res.stdout || "").trim()}\n${(res.stderr || "").trim()}\n\n` +
      `Leé el error, corregí la causa y volvé a editar. No reintentes sin hipótesis nueva.`,
  );
}

allow();
