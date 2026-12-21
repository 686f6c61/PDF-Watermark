<script lang="ts">
  import { onMount } from "svelte";
  import { editor } from "../lib/state/editor.svelte";
  import FileDropzone from "./FileDropzone.svelte";
  import FileList from "./FileList.svelte";
  import WatermarkControls from "./WatermarkControls.svelte";
  import PreviewSlider from "./PreviewSlider.svelte";
  import PageSelector from "./PageSelector.svelte";
  import ProgressBar from "./ProgressBar.svelte";
  import HowItWorks from "./HowItWorks.svelte";
  import { t, type Lang } from "../i18n/t";

  type Props = { lang?: Lang };
  const { lang = "es" }: Props = $props();

  // Listeners globales: por defecto, si arrastras un archivo a una pagina y lo
  // sueltas fuera de cualquier zona drop registrada, el navegador lo abre en
  // una pestana nueva. Esto rompe la experiencia. Cancelamos ese comportamiento
  // a nivel de window: prevenimos el default en dragover y drop globales para
  // que solo nuestros dropzones (hero y FileDropzone) procesen drops.
  onMount(() => {
    const preventDefault = (event: DragEvent) => {
      // Solo intervenimos si el arrastre lleva archivos (no texto, links, etc.)
      if (event.dataTransfer && event.dataTransfer.types.includes("Files")) {
        event.preventDefault();
      }
    };
    // Proteccion contra perdida: con archivos cargados (haya o no lote en
    // curso), el navegador pide confirmacion antes de cerrar o recargar.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (editor.files.length > 0) {
        event.preventDefault();
      }
    };
    window.addEventListener("dragover", preventDefault);
    window.addEventListener("drop", preventDefault);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("dragover", preventDefault);
      window.removeEventListener("drop", preventDefault);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  });

  function totalSizeMb(bytes: number): string {
    return (bytes / (1024 * 1024)).toFixed(1);
  }

  async function applyAndDownload() {
    if (editor.batchState.enabled && editor.batchState.names.length > 0) {
      await editor.runWatermarkBatchPersonalized();
    } else {
      await editor.runBatch();
    }
  }

  // Texto del boton inferior: en modo lote indicamos el N×M esperado para
  // que el usuario sepa cuantos archivos va a generar antes de pulsar.
  const totalBatchFiles = $derived(
    editor.batchState.enabled ? editor.batchState.names.length * editor.files.length : 0,
  );

  const downloadButtonText = $derived(
    editor.batchState.enabled && editor.batchState.names.length > 0 && editor.files.length > 0
      ? t("actions.generateBatch", lang).replace("{count}", totalBatchFiles.toString())
      : t("actions.applyDownload", lang),
  );

  // canDownload del store solo valida texto/imagen; en modo lote la
  // condicion es: hay nombres validos y al menos un archivo.
  const canApply = $derived(
    editor.batchState.enabled
      ? editor.batchState.names.length > 0 && editor.files.length > 0 && !editor.isProcessing
      : editor.canDownload,
  );

  const empty = $derived(editor.files.length === 0);

  // Drop a nivel de seccion entera: cuando aun no hay archivos, dejamos que el
  // usuario suelte sobre cualquier parte del hero (no solo dentro del cuadrado
  // del FileDropzone). Esto soluciona el caso en que HowItWorks empuja el
  // dropzone fuera del viewport y la persona arrastra sobre la zona alta.
  let isHeroDragOver = $state(false);

  function onHeroDragOver(event: DragEvent) {
    if (!event.dataTransfer || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    isHeroDragOver = true;
  }

  function onHeroDragLeave(event: DragEvent) {
    // Solo reseteamos si el cursor sale realmente de la seccion (no de un hijo).
    if (event.currentTarget === event.target) {
      isHeroDragOver = false;
    }
  }

  async function onHeroDrop(event: DragEvent) {
    if (!event.dataTransfer || !event.dataTransfer.files.length) return;
    event.preventDefault();
    isHeroDragOver = false;
    const files = Array.from(event.dataTransfer.files);
    await editor.addFiles(files);
  }
</script>

{#if empty}
  <section
    class="hero"
    class:dragover={isHeroDragOver}
    aria-label={t("hero.screenAria", lang)}
    ondragover={onHeroDragOver}
    ondragleave={onHeroDragLeave}
    ondrop={onHeroDrop}
  >
    <h1>{t("hero.title", lang)}</h1>
    <p class="lead">{t("hero.lead", lang)}</p>
    <div class="dropzone-wrap">
      <FileDropzone variant="hero" {lang} />
    </div>
    <HowItWorks {lang} />
  </section>
{:else}
  <section class="editor" aria-label={t("controls.ariaLabel", lang)}>
    <div class="left-col">
      <FileList {lang} />
      {#if editor.activeFile?.type === "pdf"}
        <PageSelector file={editor.activeFile} {lang} />
      {/if}
    </div>
    <div class="center-col">
      {#if editor.activeFile}
        {#key editor.activeFile.id}
          <PreviewSlider file={editor.activeFile} {lang} />
        {/key}
      {:else}
        <div class="empty-preview">{t("errors.noPreview", lang)}</div>
      {/if}
    </div>
    <WatermarkControls {lang} />
  </section>

  <footer class="action-bar">
    <div class="counter">
      <strong>{editor.files.length}</strong>
      {editor.files.length === 1 ? t("actions.files", lang) : t("actions.filesPlural", lang)}
      &middot; {totalSizeMb(editor.totalSizeBytes)} MB
    </div>
    <ProgressBar {lang} />
    {#if editor.isProcessing}
      <button
        class="brut-btn cancel-btn"
        type="button"
        onclick={() => editor.cancel()}
        disabled={editor.isCancelling}
      >
        {editor.isCancelling ? t("action.cancelling", lang) : t("action.cancel", lang)}
      </button>
    {/if}
    <button
      class="brut-btn-primary"
      type="button"
      onclick={applyAndDownload}
      disabled={!canApply}
    >
      {downloadButtonText}
    </button>
  </footer>

  {#if editor.fatalErrorCode}
    <div class="fatal" role="alert" aria-live="polite">{t("errors." + editor.fatalErrorCode, lang)}</div>
  {/if}
{/if}

<style>
  .hero {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-5);
    padding: var(--space-8) var(--space-5);
    text-align: center;
    transition: background var(--motion-hover);
  }
  .hero.dragover {
    background: color-mix(in srgb, var(--accent-pink) 25%, var(--bg));
  }
  .hero h1 {
    font-size: var(--text-hero);
    line-height: 1.1;
    max-width: 18ch;
  }
  .lead {
    font-size: var(--text-h2);
    color: var(--ink-muted);
    max-width: 50ch;
  }
  .dropzone-wrap {
    width: 100%;
    max-width: 720px;
  }
  .editor {
    display: flex;
    gap: var(--space-5);
    align-items: flex-start;
    padding: var(--space-5);
  }
  .center-col {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  /* Columna izquierda: lista de archivos y, debajo, el selector de paginas.
     Antes el selector iba sobre la preview y la empujaba hacia abajo al
     aparecer; aqui la preview mantiene siempre su sitio. Ancho fijo igual
     al de .file-list: sin el, la fila de chips del selector haria crecer la
     columna y comprimiria la preview (flex-shrink: 0). */
  .left-col {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    flex-shrink: 0;
    width: 320px;
  }
  .empty-preview {
    flex: 1;
    background: var(--surface);
    border: var(--border-thick);
    box-shadow: var(--shadow-default);
    border-radius: var(--radius-lg);
    padding: var(--space-7);
    text-align: center;
    font-weight: 800;
  }
  .action-bar {
    position: sticky;
    bottom: 0;
    margin-top: var(--space-5);
    background: var(--surface);
    border-top: var(--border-thick);
    padding: var(--space-4) var(--space-5);
    display: flex;
    align-items: center;
    gap: var(--space-5);
    z-index: 10;
  }
  .counter {
    font-weight: 600;
  }
  .fatal {
    margin: var(--space-3) var(--space-5);
    background: color-mix(in srgb, var(--danger) 15%, var(--surface));
    border: 2px solid var(--danger);
    box-shadow: var(--shadow-default);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    font-weight: 600;
  }

  /* Tablet y movil: el layout de 3 columnas fijas pasa a una sola columna.
     El breakpoint es 1023px para no tocar NADA del desktop (>= 1024px). */
  @media (max-width: 1023px) {
    .editor {
      flex-direction: column;
    }
    .left-col,
    .center-col {
      width: 100%;
    }
    .action-bar {
      flex-wrap: wrap;
      gap: var(--space-3);
    }
  }

  @media (max-width: 639px) {
    .hero h1 {
      font-size: clamp(2rem, 8vw, 3.5rem);
      max-width: min(100%, 18ch);
      overflow-wrap: anywhere;
    }
    .editor {
      padding: var(--space-3);
    }
    .action-bar {
      padding: var(--space-3) var(--space-4);
    }
    .action-bar .brut-btn-primary,
    .action-bar .cancel-btn {
      width: 100%;
    }
  }
</style>
