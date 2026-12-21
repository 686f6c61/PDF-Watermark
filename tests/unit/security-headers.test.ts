import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Guarda anti-deriva: las cabeceras de seguridad se declaran en cuatro sitios
// (nginx, Netlify, Vercel y Cloudflare Pages) y deben ser identicas. Si una
// plataforma cambia y las otras no, este test rompe CI.
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const HEADER_FILES = ["nginx.conf", "netlify.toml", "vercel.json", "public/_headers"];

function readConfig(file: string): string {
  return readFileSync(join(REPO_ROOT, file), "utf8");
}

// Extrae el valor de la directiva Content-Security-Policy segun el formato de
// cada fichero: JSON (Vercel), valor entre comillas (nginx/netlify.toml) o
// resto de linea (public/_headers de Cloudflare).
function extractCsp(file: string, source: string): string {
  if (file.endsWith(".json")) {
    const config = JSON.parse(source) as {
      headers?: Array<{ headers?: Array<{ key: string; value: string }> }>;
    };
    for (const group of config.headers ?? []) {
      for (const header of group.headers ?? []) {
        if (header.key === "Content-Security-Policy") return header.value;
      }
    }
    throw new Error(`CSP no encontrada en ${file}`);
  }
  const match = source.match(/Content-Security-Policy\s*:?\s*=?\s*(?:"([^"]+)"|([^\n]+))/);
  const value = (match?.[1] ?? match?.[2])?.trim();
  if (!value) throw new Error(`CSP no encontrada en ${file}`);
  return value;
}

describe("cabeceras de seguridad entre plataformas", () => {
  it("la Content-Security-Policy es identica en los cuatro despliegues", () => {
    const csps = HEADER_FILES.map((file) => extractCsp(file, readConfig(file)));
    for (const [i, file] of HEADER_FILES.entries()) {
      expect(csps[i], `CSP divergente en ${file}`).toBe(csps[0]);
    }
  });

  it("ningun despliegue envia Cross-Origin-Embedder-Policy", () => {
    // COEP require-corp se retiro deliberadamente tras un incidente (ver
    // comentario en nginx.conf); no debe reaparecer en ninguna plataforma.
    for (const file of HEADER_FILES) {
      expect(readConfig(file), `COEP presente en ${file}`).not.toContain(
        "Cross-Origin-Embedder-Policy",
      );
    }
  });

  it("la CSP no permite unsafe-inline en script-src", () => {
    const csp = extractCsp("nginx.conf", readConfig("nginx.conf"));
    const scriptSrc = csp.split(";").find((d) => d.trim().startsWith("script-src"));
    expect(scriptSrc).toBeDefined();
    expect(scriptSrc).not.toContain("'unsafe-inline'");
  });
});
