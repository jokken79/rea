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

- `model.json` describe las pantallas, los componentes, los estilos admitidos, las transiciones y los límites de la captura. Los cambios de enteros se calculan entre elementos con el mismo identificador único. Una diferencia de puntos no demuestra una regla de juego.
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

## Aprender de varias capturas y comprobar una hipótesis

```sh
npm run reconstruct -- primera.json proyecto candidata.json --trace segunda.json --holdout prueba.json
```

- La captura inicial y cada `--trace` aportan recorridos. `site/traces.html` permite cambiar de recorrido sin inventar un paso entre el final de uno y el inicio del siguiente.
- Cada `--holdout` se reserva para contrastar las transiciones y los cambios de contadores. No aporta destinos nuevos al modelo. REA rechaza un identificador de evidencia repetido en el conjunto de aprendizaje y validación. Utiliza sesiones independientes de la misma versión de la aplicación. Dos identificadores distintos no prueban por sí solos esa independencia.
- El argumento posicional opcional `candidata.json` compara esa captura con la primera. No modifica el aprendizaje. Para comparar píxeles se exige el mismo contexto, acción, posición y pasos completados. Usa el mismo tamaño de ventana y escala.

`graph.json` enlaza pantallas, componentes visuales, acciones, fuentes y resultados de validación. Cada componente representa una combinación observada de etiqueta, tipo de control y estilo. Una coincidencia no identifica el módulo de código que la produjo. Los índices de pantalla se refieren a `model.json`. La identidad de una pantalla usa el origen, navegador, versión, URL registrada, DOM y huella de la imagen disponible. Puede haber estados internos distintos con la misma representación.

Solo los pasos completos elegibles con DOM y un control identificado producen enlaces. Si se observan varios destinos para el mismo control en la misma pantalla, la ruta queda como `ambiguous`. Si una captura reservada contradice una ruta única, queda como `contradicted`. En ambos casos la navegación manual conserva las observaciones y el control queda sin enlace.

El módulo generado `machine.mjs` exporta `createMachine(graph)`. Su operación `advance(screen, index)` consulta una ruta y `predict(scope, control, counter, value)` ensaya una variación entera constante. Se necesitan al menos dos identificadores de evidencia de aprendizaje con el mismo incremento para que la predicción indique `inferred`. Un incremento observado en una URL no se extiende a otra. El resultado `confirmed` en una prueba solo indica coincidencia en ese ejemplo. No establece causalidad ni verifica las reglas internas de un juego.

## Reutilizar un modelo local

```sh
npm run reconstruct -- primera.json revision --reuse proyecto/model.json --sha256 HUELLA
```

Sustituye `HUELLA` por el valor `model_sha256` devuelto al generar un proyecto de confianza. Guarda esa huella por separado. REA rechaza un archivo que no coincide. El modelo se conserva hasta que elimines el proyecto. No existe una caché global.

En cada ejecución REA vuelve a verificar los registros de entrada. Solo reutiliza la proyección del DOM y su control de clic cuando coinciden el contenido y el selector efectivo. Cambiar el proyector, el archivo de dependencias bloqueadas o la versión de Node invalida esa reutilización. Las transiciones, los estados, la procedencia, la comparación y las conclusiones se vuelven a calcular. El resultado `memory` indica cuántas proyecciones proceden del modelo anterior (`reused`), se comparten en la ejecución actual (`shared`) o se han calculado (`parsed`).

La proyección conserva un subconjunto seguro de propiedades en línea y reglas simples de etiqueta, clase o identificador en bloques de estilo. Respeta el orden, la prioridad y la especificidad admitida. Omite condiciones de medios, selectores compuestos, importaciones, URLs y valores CSS no admitidos. El diseño adaptable generado es una aproximación independiente.
