# Revisión de PDF Watermark · 21 de diciembre de 2026

## Dependencias
- Las dependencias directas de producción están en la última versión estable del registro consultado, entre ellas Astro 7.5.2, Svelte 5.63.0 y PDF.js 6.5.438. El visor y el worker de PDF.js proceden del mismo paquete; el worker tiene URL versionada. Los digests de Node 26 Alpine y Nginx sin root coinciden con los publicados para las etiquetas utilizadas.
- TypeScript se mantiene en 6.0.3: `@astrojs/check@0.9.12` acepta TypeScript 5/6, no 7. No se fuerzan las dependencias pares.
- `npm audit`: 0 altas, 0 críticas, 5 entradas moderadas en la cadena Astro → SVGO → css-select/css-what. Son entradas directas y propagadas, no cinco fallos independientes. Los avisos de css-what ([1](https://github.com/advisories/GHSA-4x64-245j-54h4), [2](https://github.com/advisories/GHSA-2xp8-p559-r942), [3](https://github.com/advisories/GHSA-9j36-46c5-8qff)) se corrigen en 8.1.0; SVGO 4.1.0 sigue usando el rango ^7.0.0. Este camino procesa recursos del repositorio al compilar: no recibe archivos de usuarios en Nginx ni forma parte del cuentagotas. Mantener el aviso abierto y revalidar cuando las dependencias admitan el parche es preferible a bajar Astro a 5, que es lo que propone npm con una actualización forzada.

## Cambios defensivos
- Limitar el tamaño de los lienzos de vista previa y validar las dimensiones máximas de exportación de imágenes. Un límite de bytes comprimidos no controla los píxeles descomprimidos. Esto limita las nuevas asignaciones de lienzo; no sustituye el límite de memoria del decodificador del navegador. La exportación conserva sus dimensiones o muestra un error: no reduce la resolución sin avisar.
- CI con permisos de lectura, acciones fijadas por commit, sin credenciales persistidas en el checkout e instalación sin scripts de paquetes, como en la imagen de producción.
- El cuentagotas lee el lienzo local de la vista original, no la pantalla o una URL externa. No necesita permisos nuevos ni cambios en la CSP. Las páginas usan scripts inline autorizados por hash y el visor configura PDF.js con `isEvalSupported: false`.

## Alcance y riesgo residual
- La protección CSP del sitio excluye `unsafe-eval` y `unsafe-inline` para JavaScript y se valida en el build. No se relaja para aceptar contenido inyectado por el proxy.
- El script de analítica solo se carga con consentimiento. Como cualquier JavaScript de terceros admitido por la CSP, en ese modo se ejecuta en el mismo origen; el cambio no añade analítica ni permite nuevos orígenes.
- Aplicar una marca de agua no desinfecta un PDF ni redacta su contenido. Validar visualmente el resultado antes de distribuirlo.
