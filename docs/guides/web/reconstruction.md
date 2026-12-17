# Reconstrucción local de escenarios web

Desde el repositorio de REA, con las dependencias de desarrollo instaladas, utiliza un registro completo de [captura de escenarios](browser-scenario-contract.md) de una aplicación propia o autorizada. Guarda el objeto Evidence de `capture_browser_scenario` en un archivo JSON. Un resumen, una página de resultados o el campo `normalized_result` por sí solos carecen del registro necesario para verificar el identificador.

```sh
npm run build:cached
npm run reconstruct -- original.json proyecto
```

Para comparar dos ejecuciones, proporciona la segunda captura en la misma invocación. El directorio de salida debe ser nuevo.

```sh
npm run reconstruct -- original.json revision candidata.json
```

Abre `revision/site/index.html` sin servidor. La navegación superior recorre la secuencia observada, incluidos los pasos fallidos. Solo un clic izquierdo simple completado, con un único destino por identificador de prueba o selector CSS de tipo `#id`, puede generar un enlace inferido hacia el estado siguiente.

## Qué se conserva

- `model.json` describe las pantallas, los componentes, los estilos en línea admitidos, las transiciones y los límites de la captura. Los cambios de enteros se calculan entre elementos con el mismo identificador único. Una diferencia de puntos no demuestra una regla de juego.
- `checks.json` identifica las páginas originales de esta generación. Conserva los archivos Evidence de entrada para consultar los datos completos.
- `comparison.json` compara las dos capturas aportadas con el comparador de REA. Los pasos compatibles con PNG disponibles incluyen diferencias de píxeles y regiones. Un archivo `diff-N.png` muestra los cambios visuales del paso de índice N. La falta de imagen queda como desconocida.
- La comparación no captura automáticamente el sitio generado. Para evaluar una implementación independiente hay que aportar una segunda observación de ella con los mismos pasos y condiciones.

El generador descarta scripts, hojas de estilo externas, valores de entrada, recursos multimedia y contenido de lienzos. El texto del DOM y las imágenes de diferencias pueden contener datos privados. Mantén el proyecto local y revisa su contenido antes de compartirlo.

## Verificación y recuperación

Dentro de la carpeta generada, con Node.js, ejecuta los controles sin instalar dependencias.

```sh
node --test acceptance.test.mjs
node build.mjs --check
node build.mjs --repair
```

La prueba comprueba las huellas originales, los enlaces y los cambios numéricos. El verificador contrasta las páginas con el modelo actual. Si una página falta o ha cambiado, la reparación genera y verifica una copia en una carpeta nueva `recovered-*`. El original se conserva. Para construir otra versión tras editar el modelo usa `node build.mjs nueva-version`.

Estos controles cubren la reproducción local de los estados registrados. El código fuente original, las reglas internas, las rutas sin observar y el comportamiento del servidor siguen sin determinarse.
