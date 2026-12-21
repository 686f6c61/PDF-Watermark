import { test, expect } from "@playwright/test";

for (const [lang, path, privacyPath] of [["es", "/", "/privacidad/"], ["en", "/en/", "/en/privacy/"]] as const) {
  test(`portada y privacidad ${lang}: CSP permite hidratar sin errores a 320 px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.addInitScript((lang) => {
      localStorage.setItem("pdf-watermark-consent", "rejected");
      localStorage.setItem("pdf-watermark-lang-pref", lang);
    }, lang);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.text().includes("Content Security Policy")) errors.push(message.text());
    });
    for (const route of [path, privacyPath]) {
      const response = await page.goto(route);
      expect(response?.ok()).toBe(true);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect.poll(() => page.locator("astro-island[ssr]").count()).toBe(0);
      const layout = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        overflowing: [...document.querySelectorAll("body *")]
          .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1)
          .slice(0, 10)
          .map((element) => `${element.tagName.toLowerCase()}.${element.getAttribute("class") ?? ""}`),
      }));
      expect(layout.width, `Desbordamiento en ${route}: ${layout.overflowing.join(", ")}`).toBe(320);
    }
    expect(errors).toEqual([]);
  });
}
