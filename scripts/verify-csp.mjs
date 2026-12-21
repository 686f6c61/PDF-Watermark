import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { JSDOM } from "jsdom";

const nginx = readFileSync("nginx.conf", "utf8");
const policy = nginx.match(/add_header Content-Security-Policy "([^"]+)"/)?.[1];
const scripts = policy?.split(";").find((directive) => directive.trim().startsWith("script-src "));
if (!scripts || scripts.includes("'unsafe-inline'")) throw new Error("Missing strict script-src policy");

for (const path of readdirSync("dist", { recursive: true }).filter((path) => path.endsWith(".html"))) {
  const dom = new JSDOM(readFileSync(join("dist", path), "utf8"));
  try {
    for (const script of dom.window.document.querySelectorAll("script:not([src])")) {
      // Structured data is not executed by the browser.
      if (script.type === "application/ld+json" || !script.textContent.trim()) continue;
      const hash = createHash("sha256").update(script.textContent).digest("base64");
      if (!scripts.includes(`'sha256-${hash}'`)) {
        throw new Error(`${path}: the CSP does not allow inline script sha256-${hash}`);
      }
    }
  } finally {
    dom.window.close();
  }
}
