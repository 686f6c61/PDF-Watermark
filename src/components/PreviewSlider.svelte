<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { bitmapPixel, containBox, pointInBox, rgbaOnWhite, type Point } from "../lib/ui/color-sampling";
  import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
  import { editor } from "../lib/state/editor.svelte";
  import { createPointerDrag, type PointerDragHandle } from "../lib/ui/pointer-drag";
  import type { FileItem, WatermarkConfig } from "../lib/watermark/types";
  import { applyTextVariables } from "../lib/watermark/text-variables";
  import { fitPreviewScale } from "../lib/watermark/raster-limits";
  import { shouldRenderWatermark } from "../lib/watermark/preview-decision";
  import { t, type Lang } from "../i18n/t";

  type Props = { file: FileItem; lang?: Lang };
  const { file, lang = "es" }: Props = $props();

  let dividerPercent = $state(50);
  let originalCanvas: HTMLCanvasElement | null = $state(null);
  let watermarkedCanvas: HTMLCanvasElement | null = $state(null);
  let containerEl: HTMLDivElement | null = $state(null);
  let isReady = $state(false);
  let errorMessage = $state<string | null>(null);
  let renderToken = 0;
  let dragHandle: PointerDragHandle | null = null;
  let watermarkDragHandle: PointerDragHandle | null = null;

  const isPdf = $derived(file.type === "pdf");
  const totalPages = $derived(file.pageCount ?? 1);
  const currentPage = $derived(editor.getPreviewPage(file.id));
  const isSingleCenter = $derived(editor.config.pattern === "single-center");

  const sourceKey = $derived(`${file.id}:${currentPage}`);
  let renderedSource = $state("");
  let sampleSource = $state("");
  let samplePoint: Point = $state({ x: 0.5, y: 0.5 });
  let sampleStatus = $state("");
  let samplingButton: HTMLButtonElement | null = $state(null);
  let sampleTarget: HTMLButtonElement | null = $state(null);
  let sampleMarker: Point | null = $state(null);
  const canSample = $derived(
    renderedSource === sourceKey && !editor.isProcessing && !editor.config.imageDataUrl,
  );
  const sampling = $derived(sampleSource === sourceKey && !editor.isProcessing && !editor.config.imageDataUrl);

  function sampleBox() {
    if (!originalCanvas) return null;
    return containBox(originalCanvas.getBoundingClientRect(), originalCanvas.width, originalCanvas.height);
  }

  function showPoint(point: Point) {
    samplePoint = point;
    const painted = sampleBox();
    const area = sampleTarget?.getBoundingClientRect();
    if (!painted || !area?.width || !area.height) return;
    sampleMarker = {
      x: (painted.left - area.left + point.x * painted.width) / area.width * 100,
      y: (painted.top - area.top + point.y * painted.height) / area.height * 100,
    };
  }

  async function toggleSampler() {
    if (sampling) {
      await stopSampler();
      return;
    }
    if (!canSample) return;
    sampleSource = sourceKey;
    sampleStatus = "";
    await tick();
    sampleTarget?.focus({ preventScroll: true });
    showPoint({ x: 0.5, y: 0.5 });
  }

  async function stopSampler(status = "") {
    sampleSource = "";
    sampleStatus = status;
    sampleMarker = null;
    await tick();
    samplingButton?.focus({ preventScroll: true });
  }

  function readSample(point: Point): string | null | undefined {
    if (!sampling || !canSample || !originalCanvas) return;
    try {
      const px = bitmapPixel(point, originalCanvas.width, originalCanvas.height);
      const pixel = originalCanvas.getContext("2d")?.getImageData(px.x, px.y, 1, 1).data;
      return pixel ? rgbaOnWhite(pixel[0]!, pixel[1]!, pixel[2]!, pixel[3]!) : undefined;
    } catch {
      return undefined;
    }
  }

  function applySample(point: Point) {
    const color = readSample(point);
    if (!color) {
      sampleStatus = t(color === null ? "preview.sampleTransparent" : "preview.sampleUnavailable", lang);
      return;
    }
    editor.updateConfig({ color });
    void stopSampler(t("preview.sampleSelected", lang) + " " + color);
  }

  function onSampleClick(event: MouseEvent) {
    // Assistive technology and native Enter/Space activate buttons without a pointer.
    if (event.detail === 0) {
      applySample(samplePoint);
      return;
    }
    const box = sampleBox();
    const point = box && pointInBox(box, event.clientX, event.clientY);
    if (!point) {
      sampleStatus = t("preview.sampleOutside", lang);
      return;
    }
    showPoint(point);
    applySample(point);
  }

  function onSampleMove(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    const box = sampleBox();
    const point = box && pointInBox(box, event.clientX, event.clientY);
    if (point) showPoint(point);
  }

  function onSampleKey(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      void stopSampler();
      return;
    }
    const step = event.shiftKey ? 0.01 : 0.05;
    let { x, y } = samplePoint;
    if (event.key === "ArrowLeft") x -= step;
    else if (event.key === "ArrowRight") x += step;
    else if (event.key === "ArrowUp") y -= step;
    else if (event.key === "ArrowDown") y += step;
    else return;
    event.preventDefault();
    const point = { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    showPoint(point);
    const color = readSample(point);
    if (color) {
      sampleStatus = `${t("preview.sampleCandidate", lang)} ${color}`;
    } else {
      sampleStatus = t(color === null ? "preview.sampleTransparent" : "preview.sampleUnavailable", lang);
    }
  }

  // Invalidate before any async render of the next page/file.
  $effect(() => {
    if (sampleSource && !sampling) {
      sampleSource = "";
      sampleStatus = "";
      sampleMarker = null;
    }
  });

  // Posicion actual de la marca (en porcentaje del frame). Si no hay
  // customPosition definida, la marca esta en el centro (50%, 50%).
  const markPercent = $derived({
    x: editor.config.customPosition ? editor.config.customPosition.x * 100 : 50,
    y: editor.config.customPosition ? editor.config.customPosition.y * 100 : 50,
  });

  let pdfjsModule: typeof import("pdfjs-dist") | null = null;

  // Config efectiva para el preview: resuelve las variables de nivel archivo
  // ({fecha}, {nombre}) igual que hace el store al procesar (ver el helper
  // privado resolveFileLevelVariables de editor.svelte.ts), para que el
  // preview no muestre los placeholders literales. {pagina}/{total} las
  // resuelve el motor en el bucle de paginas.
  function effectiveConfig(): WatermarkConfig {
    const name = file.file.name;
    const dot = name.lastIndexOf(".");
    const nombre = dot <= 0 ? name : name.slice(0, dot);
    return {
      ...editor.config,
      text: applyTextVariables(editor.config.text, {
        fecha: new Date().toLocaleDateString("es-ES"),
        nombre,
      }),
    };
  }

  async function loadPdfjs() {
    if (pdfjsModule) return pdfjsModule;
    const mod = await import("pdfjs-dist");
    // El worker se empaqueta desde la misma dependencia y su URL lleva hash.
    mod.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    pdfjsModule = mod;
    return mod;
  }

  async function renderImagePreview(token: number) {
    if (!originalCanvas || !watermarkedCanvas) return;
    const url = file.previewUrl;
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(t("errors.imageInvalid", lang)));
      img.src = url;
    });
    if (token !== renderToken) return;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const scale = fitPreviewScale(w, h, Math.min(1, 960 / w));
    if (!scale) throw new Error(t("preview.previewError", lang));
    const cw = Math.max(1, Math.floor(w * scale));
    const ch = Math.max(1, Math.floor(h * scale));
    [originalCanvas, watermarkedCanvas].forEach((cv) => {
      cv.width = cw;
      cv.height = ch;
    });
    const ctxOriginal = originalCanvas.getContext("2d")!;
    ctxOriginal.drawImage(img, 0, 0, cw, ch);

    const { renderWatermarkedImagePreview } = await import("../lib/watermark/image");
    if (token !== renderToken) return;
    const blob = await renderWatermarkedImagePreview(file.file, effectiveConfig());
    const wmImg = new Image();
    const wmUrl = URL.createObjectURL(blob);
    try {
      await new Promise<void>((resolve, reject) => {
        wmImg.onload = () => resolve();
        wmImg.onerror = () => reject(new Error(t("preview.previewError", lang)));
        wmImg.src = wmUrl;
      });
      if (token !== renderToken) return;
      const ctxWm = watermarkedCanvas.getContext("2d")!;
      ctxWm.drawImage(wmImg, 0, 0, cw, ch);
    } finally {
      URL.revokeObjectURL(wmUrl);
    }
  }

  async function renderPdfPreview(token: number, requestedPage: number) {
    if (!originalCanvas || !watermarkedCanvas) return;
    const pdfjs = await loadPdfjs();
    if (token !== renderToken) return;
    const buffer = await file.file.arrayBuffer();
    // pdf.js mantiene cada documento vivo en el worker hasta destruirlo
    // explicitamente. Con el debounce del render, no hacerlo acumula
    // decenas de documentos abiertos al escribir el texto de la marca.
    const originalTask = pdfjs.getDocument({
      data: buffer.slice(0),
      isEvalSupported: false,
    });
    let wmTask: ReturnType<typeof pdfjs.getDocument> | null = null;
    try {
      const originalDoc = await originalTask.promise;
      if (token !== renderToken) return;
      const page = await originalDoc.getPage(requestedPage);
      if (token !== renderToken) return;
      const base = page.getViewport({ scale: 1 });
      const scale = fitPreviewScale(base.width, base.height, 1.4);
      if (!scale) throw new Error(t("preview.previewError", lang));
      const viewport = page.getViewport({ scale });
      originalCanvas.width = Math.max(1, Math.floor(viewport.width));
      originalCanvas.height = Math.max(1, Math.floor(viewport.height));
      watermarkedCanvas.width = originalCanvas.width;
      watermarkedCanvas.height = originalCanvas.height;
      await page.render({
        canvasContext: originalCanvas.getContext("2d")!,
        canvas: originalCanvas,
        viewport,
      }).promise;
      if (token !== renderToken) return;

      if (!shouldRenderWatermark(file, requestedPage)) {
        paintSkippedNotice(watermarkedCanvas, originalCanvas);
        return;
      }

      const { applyWatermarkToPdf } = await import("../lib/watermark/pdf");
      const wmBlob = await applyWatermarkToPdf(file.file, effectiveConfig(), [requestedPage]);
      if (token !== renderToken) return;
      const wmBuffer = await wmBlob.arrayBuffer();
      wmTask = pdfjs.getDocument({
        data: wmBuffer,
        isEvalSupported: false,
      });
      const wmDoc = await wmTask.promise;
      const wmPage = await wmDoc.getPage(requestedPage);
      if (token !== renderToken) return;
      const wmBase = wmPage.getViewport({ scale: 1 });
      const wmScale = fitPreviewScale(wmBase.width, wmBase.height, scale);
      if (!wmScale) throw new Error(t("preview.previewError", lang));
      const wmViewport = wmPage.getViewport({ scale: wmScale });
      watermarkedCanvas.width = Math.max(1, Math.floor(wmViewport.width));
      watermarkedCanvas.height = Math.max(1, Math.floor(wmViewport.height));
      await wmPage.render({
        canvasContext: watermarkedCanvas.getContext("2d")!,
        canvas: watermarkedCanvas,
        viewport: wmViewport,
      }).promise;
    } finally {
      void originalTask.destroy();
      void wmTask?.destroy();
    }
  }

  function paintSkippedNotice(target: HTMLCanvasElement, source: HTMLCanvasElement) {
    const ctx = target.getContext("2d");
    if (!ctx) return;
    target.width = source.width;
    target.height = source.height;
    ctx.drawImage(source, 0, 0);
    const w = target.width;
    const h = target.height;
    const boxWidth = Math.min(w * 0.7, 520);
    const boxHeight = 80;
    const boxX = (w - boxWidth) / 2;
    const boxY = (h - boxHeight) / 2;
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = "#FFF6E5";
    ctx.strokeStyle = "#1A1A1A";
    ctx.lineWidth = 3;
    ctx.fillRect(boxX, boxY, boxWidth, boxHeight);
    ctx.strokeRect(boxX, boxY, boxWidth, boxHeight);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#1A1A1A";
    ctx.font = "bold 18px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(t("preview.skippedNotice", lang), w / 2, boxY + boxHeight / 2);
    ctx.restore();
  }

  let renderTimer: ReturnType<typeof setTimeout> | null = null;
  let rendering = false;
  let queued = false;
  let destroyed = false;

  function scheduleRender() {
    if (renderTimer) clearTimeout(renderTimer);
    renderTimer = setTimeout(() => {
      renderTimer = null;
      if (rendering) {
        queued = true;
        return;
      }
      void doRender();
    }, 150);
  }

  async function doRender() {
    if (destroyed) return;
    rendering = true;
    const requestedSource = sourceKey;
    const requestedPage = currentPage;
    renderedSource = "";
    isReady = false;
    errorMessage = null;
    renderToken += 1;
    const myToken = renderToken;
    try {
      if (isPdf) {
        await renderPdfPreview(myToken, requestedPage);
      } else {
        await renderImagePreview(myToken);
      }
      if (myToken === renderToken) {
        isReady = true;
        renderedSource = requestedSource;
      }
    } catch (err) {
      if (myToken === renderToken) {
        errorMessage = err instanceof Error ? err.message : t("preview.previewError", lang);
      }
    } finally {
      rendering = false;
      if (queued) {
        queued = false;
        void doRender();
      }
    }
  }

  $effect(() => {
    void file.id;
    void currentPage;
    void file.selectedPages;
    void editor.config.text;
    void editor.config.fontSize;
    void editor.config.color;
    void editor.config.opacity;
    void editor.config.rotation;
    void editor.config.pattern;
    void editor.config.density;
    void editor.config.fontFamily;
    void editor.config.relativeSize;
    void editor.config.imageScale;
    void editor.config.customPosition;
    void editor.config.imageDataUrl;
    scheduleRender();
  });

  function startDrag(event: PointerEvent) {
    if (!containerEl) return;
    const target = containerEl;
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      // ignoramos
    }
    dragHandle?.dispose();
    dragHandle = createPointerDrag({
      getPointerId: () => event.pointerId,
      onMove: (clientX) => {
        if (!containerEl) return;
        const rect = containerEl.getBoundingClientRect();
        const x = clientX - rect.left;
        const pct = Math.max(0, Math.min(100, (x / rect.width) * 100));
        dividerPercent = pct;
      },
      releaseCapture: (pointerId) => {
        try {
          target.releasePointerCapture(pointerId);
        } catch {
          // ignoramos
        }
      },
    });
    dragHandle.start();
  }

  // Snap al centro: si el usuario suelta la marca a menos del 5 % del centro
  // del frame, la fijamos exactamente en (0.5, 0.5). Mejora la sensacion del
  // arrastre y evita pixel-hunting para volver al centro.
  const SNAP_TOLERANCE = 0.05;

  function snapIfNearCenter(x: number, y: number): { x: number; y: number } {
    const dx = Math.abs(x - 0.5);
    const dy = Math.abs(y - 0.5);
    if (dx < SNAP_TOLERANCE && dy < SNAP_TOLERANCE) {
      return { x: 0.5, y: 0.5 };
    }
    return { x, y };
  }

  function startWatermarkDrag(event: PointerEvent) {
    if (!containerEl) return;
    event.stopPropagation();
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      // ignoramos
    }
    watermarkDragHandle?.dispose();
    watermarkDragHandle = createPointerDrag({
      getPointerId: () => event.pointerId,
      onMove: (clientX, clientY) => {
        if (!containerEl) return;
        const rect = containerEl.getBoundingClientRect();
        const xNorm = (clientX - rect.left) / rect.width;
        const yNorm = (clientY - rect.top) / rect.height;
        const clampedX = Math.max(0, Math.min(1, xNorm));
        const clampedY = Math.max(0, Math.min(1, yNorm));
        const snapped = snapIfNearCenter(clampedX, clampedY);
        editor.updateConfig({ customPosition: { x: snapped.x, y: snapped.y } });
      },
      releaseCapture: (pointerId) => {
        try {
          target.releasePointerCapture(pointerId);
        } catch {
          // ignoramos
        }
      },
    });
    watermarkDragHandle.start();
  }

  // Teclado: las flechas mueven la marca de a 1% para ajuste fino accesible.
  function onWatermarkKey(event: KeyboardEvent) {
    if (!isSingleCenter) return;
    const step = 0.01;
    const current = editor.config.customPosition ?? { x: 0.5, y: 0.5 };
    let next = { ...current };
    if (event.key === "ArrowLeft") next.x -= step;
    else if (event.key === "ArrowRight") next.x += step;
    else if (event.key === "ArrowUp") next.y -= step;
    else if (event.key === "ArrowDown") next.y += step;
    else return;
    event.preventDefault();
    next.x = Math.max(0, Math.min(1, next.x));
    next.y = Math.max(0, Math.min(1, next.y));
    editor.updateConfig({ customPosition: next });
  }

  onDestroy(() => {
    dragHandle?.dispose();
    dragHandle = null;
    watermarkDragHandle?.dispose();
    watermarkDragHandle = null;
    if (renderTimer) clearTimeout(renderTimer);
    destroyed = true;
    renderToken += 1;
  });

  function onDividerKey(event: KeyboardEvent) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      dividerPercent = Math.max(0, dividerPercent - 5);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      dividerPercent = Math.min(100, dividerPercent + 5);
    }
  }

  function prevPage() {
    editor.setPreviewPage(file.id, currentPage - 1);
  }
  function nextPage() {
    editor.setPreviewPage(file.id, currentPage + 1);
  }
</script>

<svelte:window onresize={() => { if (sampling) showPoint(samplePoint); }} />

<section class="preview" aria-label={t("preview.ariaLabel", lang)}>
  {#if isPdf && totalPages > 1}
    <div class="pagination">
      <button class="brut-btn small" type="button" onclick={prevPage} disabled={currentPage <= 1}>
        {t("preview.previous", lang)}
      </button>
      <span aria-live="polite">{currentPage} {t("preview.of", lang)} {totalPages}</span>
      <button class="brut-btn small" type="button" onclick={nextPage} disabled={currentPage >= totalPages}>
        {t("preview.next", lang)}
      </button>
    </div>
  {/if}

  {#if !editor.config.imageDataUrl}
    <div class="sampler-tools">
      <button type="button" class="brut-btn small sampler-toggle" bind:this={samplingButton}
        aria-pressed={sampling} disabled={!sampling && !canSample} onclick={toggleSampler}>
        {t("preview.sampleColor", lang)}
      </button>
      {#if sampling}<p id="sample-instructions">{t("preview.sampleInstructions", lang)}</p>{/if}
      <p class="sample-status" role="status">{sampleStatus}</p>
    </div>
  {/if}

  <div class="frame" class:sampling bind:this={containerEl}>
    <div class="layer original" style:clip-path={sampling ? "none" : `inset(0 ${100 - dividerPercent}% 0 0)`}>
      <canvas bind:this={originalCanvas}></canvas>
    </div>
    <div class="layer watermarked" style:clip-path={`inset(0 0 0 ${dividerPercent}%)`}>
      <canvas bind:this={watermarkedCanvas}></canvas>
    </div>

    {#if !sampling}
      <span class="tag tag-left">{t("preview.tagOriginal", lang)}</span>
      <span class="tag tag-right">{t("preview.tagWatermarked", lang)}</span>

      <button
        class="divider"
        type="button"
        style:left={`${dividerPercent}%`}
        role="slider"
        aria-label={t("preview.dividerAria", lang)}
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={Math.round(dividerPercent)}
        onpointerdown={startDrag}
        onkeydown={onDividerKey}
        tabindex="0"
      >
        <span class="handle" aria-hidden="true"></span>
      </button>

      {#if isSingleCenter}
        <button
          class="watermark-handle"
          type="button"
          style:left={`${markPercent.x}%`}
          style:top={`${markPercent.y}%`}
          aria-label={t("preview.dragHandleAria", lang)}
          onpointerdown={startWatermarkDrag}
          onkeydown={onWatermarkKey}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="5 9 2 12 5 15" />
            <polyline points="9 5 12 2 15 5" />
            <polyline points="15 19 12 22 9 19" />
            <polyline points="19 9 22 12 19 15" />
            <line x1="2" y1="12" x2="22" y2="12" />
            <line x1="12" y1="2" x2="12" y2="22" />
          </svg>
        </button>
      {/if}

    {:else}
      <button type="button" class="sample-target" aria-label={t("preview.sampleTarget", lang)}
        aria-describedby="sample-instructions" bind:this={sampleTarget}
        onclick={onSampleClick} onpointermove={onSampleMove} onkeydown={onSampleKey}>
        {#if sampleMarker}
          <span class="sample-marker" aria-hidden="true"
            style:left={sampleMarker.x + "%"} style:top={sampleMarker.y + "%"}></span>
        {/if}
      </button>
    {/if}

    {#if !isReady && !errorMessage}
      <div class="loading" role="status">
        {isPdf ? t("preview.loadingPdf", lang) : t("preview.loadingImage", lang)}
      </div>
    {/if}
    {#if errorMessage}
      <div class="error" role="alert">{errorMessage}</div>
    {/if}
  </div>
</section>

<style>
  .preview {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  .pagination {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    background: var(--surface);
    border: var(--border-thin);
    border-radius: var(--radius-md);
    padding: var(--space-2) var(--space-3);
    box-shadow: var(--shadow-default);
    width: fit-content;
  }
  .small {
    font-size: var(--text-small);
    padding: var(--space-1) var(--space-3);
  }
  .frame {
    position: relative;
    background: var(--surface);
    border: var(--border-thick);
    box-shadow: var(--shadow-default);
    border-radius: var(--radius-lg);
    overflow: hidden;
    flex: 1;
    min-height: 480px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  /* Por debajo de 1024px el frame no necesita tanto alto minimo. */
  @media (max-width: 1023px) {
    .frame {
      min-height: 320px;
    }
  }
  .layer {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .layer canvas {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .sampler-tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
  .sampler-tools p { margin: 0; font-size: var(--text-small); }
  .sample-status:empty { position: absolute; }
  .sampler-toggle { min-height: 40px; }
  .sampler-toggle[aria-pressed="true"] { background: var(--accent-lime); }
  .sampling .watermarked { visibility: hidden; }
  .sample-target {
    position: absolute; inset: 0; z-index: 3; background: transparent;
    border: 0; cursor: crosshair;
  }
  .sample-target:focus-visible { outline: 3px solid var(--ink); outline-offset: -4px; }
  .sample-marker {
    position: absolute; display: block; width: 21px; height: 21px;
    transform: translate(-50%, -50%); border: 2px solid #fff; outline: 2px solid #000;
    border-radius: 50%; pointer-events: none;
  }
  .tag {
    position: absolute;
    top: var(--space-2);
    background: var(--surface);
    border: var(--border-thin);
    padding: var(--space-1) var(--space-2);
    font-size: var(--text-tiny);
    font-weight: 800;
    text-transform: uppercase;
    border-radius: var(--radius-sm);
  }
  .tag-left {
    left: var(--space-2);
  }
  .tag-right {
    right: var(--space-2);
  }
  .divider {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 4px;
    background: var(--ink);
    border: none;
    transform: translateX(-2px);
    cursor: ew-resize;
    padding: 0;
  }
  .handle {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 32px;
    height: 32px;
    background: var(--accent-peach);
    border: var(--border-thick);
    box-shadow: var(--shadow-default);
    border-radius: var(--radius-sm);
  }
  .watermark-handle {
    position: absolute;
    transform: translate(-50%, -50%);
    width: 44px;
    height: 44px;
    background: var(--accent-pink);
    border: var(--border-thick);
    box-shadow: var(--shadow-default);
    border-radius: 50%;
    cursor: grab;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--ink);
    padding: 0;
    z-index: 5;
    touch-action: none;
  }
  .watermark-handle:active {
    cursor: grabbing;
  }
  .watermark-handle:focus-visible {
    outline: 3px solid var(--ink);
    outline-offset: 3px;
  }
  @media (prefers-reduced-motion: reduce) {
    .watermark-handle {
      transition: none;
    }
  }
  .loading,
  .error {
    position: absolute;
    bottom: var(--space-3);
    left: 50%;
    transform: translateX(-50%);
    background: var(--surface);
    border: var(--border-thin);
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-md);
    font-weight: 600;
  }
  .error {
    background: color-mix(in srgb, var(--danger) 15%, var(--surface));
    border-color: var(--danger);
  }
</style>
