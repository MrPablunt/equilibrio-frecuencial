# TBT Mastering Bot

Master automático de rap en una sola pantalla. Arrastras una pista o varias, pulsas **MASTER**, y la app analiza el balance por tercios de octava, corrige contra el plano del género, separa el kick del 808, aplica la cadena de mastering y devuelve los masters con A/B y descarga. En un lote, además, todas las canciones quedan al mismo nivel medido. No hay controles que ajustar y no hay presets que elegir: **un solo botón**.

Implementación propia con motor DSP propio: mezcla y master como un solo proceso, analizador de espectro como herramienta central, un plano sonoro único como referencia del género y cadena EQ + control de resonancia aguda → estéreo/M-S → separación kick/808 → glue → saturación → limitador.

No reproduce material de pago, curvas propietarias ni tablas de ecualización de terceros. Las mediciones, el plano y las reglas aplicadas están documentadas en este README.

## Ejecutar

```
npm start
```

o doble clic en `iniciar.cmd`. Abrir <http://localhost:8787>.

Flujo de uso: **arrastrar o elegir una o varias pistas** (WAV, AIFF, FLAC, MP3, OGG) → **pulsa MASTER** → la app analiza, equilibra, comprime, satura y limita sola, y nivela el lote → **Escuchar master / Escuchar original** por pista (A/B al nivel real, con el playhead compartido y **«Igualar nivel»** opcional) → descargar **WAV 24 bits**, WAV 16 bits, **informe JSON**, o el **lote completo en ZIP** con un informe. Opcional: **Probar con demo** o cargar **una referencia propia** del género; si hay referencia, su espectro sustituye a la curva del plano MASTER y el botón sigue siendo el mismo.

Todo el audio se procesa en el equipo. **La copia que se vende en ZIP no tiene ni un solo Endpoint de red y no sube ni reporta nada**: no reproduce, no pregunta y no publica. En la copia web, una vez entregado el master, el único audio que puede salir del navegador es un **fragmento de 10 segundos** del original y del master para la sala de escucha, y solo si la persona dijo expresamente que quiere aparecer (ver [Sala de escucha](#sala-de-escucha-catálogo)); la canción completa nunca sale del equipo. Además la copia web puede enviar **métricas anónimas de uso** solo si quien la abre lo acepta (ver [Datos de uso](#datos-de-uso-opt-in)). Sin dependencias npm ni compilación.

## Datos de uso (opt-in)

La versión web guarda en el equipo un registro local de uso (máximo 400 eventos) y, si la persona pulsa **Compartir datos de uso**, envía eventos anónimos a la función del sitio para que el dueño pueda ver cómo se usa la app y mejorarla. El identificador es un UUID aleatorio por navegador: no hay cuentas, ni correos, ni nombres de archivo, ni audio, ni rutas de archivos.

Se registra: apertura de la app, aceptación del consentimiento, demo, pistas cargadas, uso de referencia propia, cada master (LUFS de entrada y salida, true peak, LRA, reducción del limitador, duck de kick, glue, desviación antes y después, duración) y cada descarga (WAV 16/24, informe, ZIP). Cada visitante puede **descargar sus datos** (ZIP con JSON y CSV) y **borrarlos** (se borran del servidor y del equipo, y se genera un identificador nuevo).

El dueño extrae la base con la ruta autenticada `GET /functions/v1/app/api/usage/export` (JSON, `?format=csv` para CSV, `?limit=` hasta 1000 filas y `?before=<ISO>` para paginar). Sin sesión de propietario la ruta responde **403**. Para volcar los datos a disco y resumirlos:

```
node scripts/usage-summary.mjs export-uso.json --out resumen-uso.json
```

El resumen trae eventos totales, visitantes únicos, reparto por evento, plano, navegador, sistema, exportaciones, errores, medias de mastering (LUFS in/out, desviación antes y después, reducción, duck de kick, glue, true peak, duración) y el reparto diario.

## Despliegue en Vercel

La interfaz se publica como sitio estático en **https://tbt-mastering-bot.vercel.app** y **todo el mastering ocurre en el navegador**: no hay cómputo de audio en el servidor, así que el costo de servidor es **$0** con el plan gratuito. El repositorio está conectado al proyecto de Vercel, así que cada `push` a `main` publica solo. `vercel.json` fija el proyecto como estático (`framework: null`), sirve `index.html`, `styles.css`, `js/`, `fonts/` y `brand/` y enruta las once rutas `/functions/v1/app/api/*` (usage, usage/delete, comments, comments/delete, comments/edit, catalog, catalog/delete, **catalog/media**, network, network/join, network/leave) a las funciones de `api/`, que reenvían a la función del sitio principal. Ese reenvío es necesario porque la puerta de entrada del sitio solo acepta peticiones cuyo `Origin` sea el suyo. `GET /api/catalog/media` responde binario con `cache-control: public, max-age=86400, immutable`, así que cada fragmento de la sala se sirve una vez por navegador.

```
npx vercel deploy --prod
```

En Windows el CLI necesita crear enlaces simbólicos en su caché de constructores, algo que exige privilegios de administrador o Modo de desarrollador; ejecutarlo desde WSL o Linux evita ese requisito.

## Interfaz

Interfaz clara sobre la paleta estándar de Meta: canvas `#F0F2F5`, superficies de instrumento en blanco con sombra sutil, barra de progreso de tres pasos, hero con trazado espectral animado y botón de ambiente para pausarlo. Texto primario `#1C2B33`, texto de apoyo `#65676B`, acento `#0064E0` con hover `#0052B8` y bordes `#CED0D4`; los estados semánticos salen de la misma hoja (correcto `#14804A`, aviso `#B45309`, error `#C4314B`). Contraste medido con la luminancia relativa de WCAG 2.1: **14,56:1** la tinta sobre la tarjeta, **5,67:1** el texto de apoyo, **5,39:1** el blanco sobre el botón azul y **4,80:1** el acento sobre el canvas. Lo que queda por debajo del umbral es estructura, no información: rejilla de gráfica `#E4E6EB` (1,25:1) y divisores `#CED0D4` (1,54:1). Todo vive en los tokens de `:root` de `styles.css`, y las dos gráficas de canvas (`js/app/spectrum.js`, `js/app/livescope.js`) no llevan colores propios: leen las variables `--chart-*` una sola vez con `getComputedStyle` desde `js/app/theme.js`, así que cambiar la paleta es tocar una hoja. `index.html` declara `<meta name="color-scheme" content="light">` y `theme-color` `#f0f2f5`. La tipografía va servida **en local** para que la app funcione sin internet: Manrope y Space Grotesk (SIL OFL) más IBM Plex Mono para datos y etiquetas; sus licencias están en `fonts/`. El diseño original usaba Lemon Milk, que es donationware y exige donación para uso comercial, así que se sustituyó por Space Grotesk.

Sobre esa base hay una **atmósfera de fondo fija** en clave clara: tres halos tenues (azul, cian y un toque violeta, al 5–14 % de opacidad) que derivan lentamente con ciclos de 44 s, 55 s y 63 s, un haz de luz que barre la pantalla cada 29 s en modo `soft-light`, motas oscuras de polvo en movimiento y una capa de grano al 3 % en `multiply` que cambia cada 7 pasos, todo compuesto solo con `transform` y `opacity` para no costar GPU. Las superficies (cabecera, hero, pasos, paneles, tarjetas) quedan translúcidas con `backdrop-filter` sobre el fondo punteado para que el ambiente se vea a través; lo que en el tema oscuro era halo luminoso azul en los paneles activos y el botón principal ahora es **sombra sutil** (`--shadow-1` / `--shadow-2`) con relleno `--accent-soft`, y el botón de ambiente del hero pausa y reanuda **toda** la página. Con `prefers-reduced-motion: reduce` la atmósfera queda fija y sin animación.

**El paso MASTER es el centro de atención y se pinta de marca, no de acción.** El botón ocupa todo el ancho del panel, mide **84 px** de alto (**74 px** por debajo de 620 px) y va en crimson `#c2272d` con etiqueta off-white `#f4f5f6`: **5,31:1** medidos, con hover `#a71f26` (7,32:1). Es el **único crimson de la capa de acción** —los demás `.control-primary` siguen en azul `#0064e0`—, así que no compite con el resto de la interfaz: lo domina. Lleva tres capas de movimiento, todas compuestas solo con `transform` y `opacity`, y las tres se apagan con `prefers-reduced-motion: reduce` o con el botón de ambiente en pausa: un **aura** crimson que se expande y se apaga cada 2,8 s (`::after`, escala 1 → 1,06), una **cinta de nivel** de 15 barras centrada bajo la etiqueta (3 px de grosor, ciclos de 1,3 a 2,1 s desfasados con `animation-delay` negativo para que arranque ya en movimiento) y un **brillo** que cruza el botón solo mientras el cursor está encima (1,5 s), para no repintar nada en reposo. La cinta va **debajo** del texto, no detrás de él: una capa clara sobre el crimson bajaría la etiqueta de 5,31 a **3,45:1** y rompería AA. El foco de teclado pasa a ámbar (`--amber`, 2 px con 3 px de separación) para que el anillo no se pierda contra el rojo.

## Un solo plano: MASTER

No hay presets que elegir: hay **un plano sonoro**, `MASTER`, declarado en `js/dsp/plane.js`, y **un botón**. La curva objetivo es la referencia del género —graves dominantes, medios controlados y aire abierto— **sin inclinación de carácter añadida encima**. Las bandas se miden relativas a la potencia total y la curva normaliza su potencia a 1.

| Plano | Carácter | Curva objetivo (40 Hz · 80 Hz · 3 kHz · 12,5 kHz) | Corte kick/808 |
| --- | --- | --- | --- |
| MASTER | Graves dominantes, medios controlados y aire abierto; el kick conserva su hueco frente al sub. | −13,6 · −6,6 · −21,6 · −28,6 dB | 3,5 dB |

La corrección solo cubre el desvío medido frente a esa curva, con cinco etapas acotadas:

| Etapa | Filtro | Ventana de análisis | Tope |
| --- | --- | --- | --- |
| Sub | Shelf 50 Hz, Q 1 | 25–60 Hz | ±4,5 dB |
| Kick | Campana 90 Hz, Q 1,1 | 60–140 Hz | ±2,5 dB |
| Barro | Campana 300 Hz, Q 0,9 | 180–500 Hz | ±3,5 dB |
| Presencia | Campana 3 kHz, Q 0,8 | 1,8–5 kHz | ±3 dB |
| Aire | Shelf 10 kHz, Q 1 | 7–16 kHz | ±3,5 dB |

Objetivo de volumen: **−9,5 LUFS** con techo de true peak en **−1 dBTP**. Si el material exige más de **8 dB de reducción del limitador**, la app prueba objetivos en pasos de 0,5 dB y entrega el master más fuerte que se mantiene bajo ese límite, reportando el LUFS realmente medido. El tope va de 8 dB porque a 6 dB la app entregaba entre 1,3 y 1,7 dB menos de nivel del que aguanta el material y esa diferencia —que es la señal maestra más clara para un oyente— se quedaba sobre la mesa. Con el tope en 8 dB la reducción de más sigue llegando en rampa de ganancia, no a saltos, así que la dinámica se aprieta sin chasquido. El plano es una curva declarada de esta implementación; si se carga una referencia propia, su espectro define el objetivo real.

## Lote nivelado

Con varias pistas, cada una conserva su propio análisis, EQ, corte kick/808 y glue; no se promedia el procesado ni se copia de una canción a otra. Solo comparten el nivel final. La app busca, para cada pista, el objetivo más alto que alcanza sin superar **8 dB de reducción del limitador** (partiendo de −9,5 LUFS y bajando en pasos de 0,5 dB). El objetivo del lote es el mínimo de esos objetivos estables. Después mide y, si la dispersión supera **0,2 LU**, baja el objetivo en pasos de 0,1 LU hasta igualar o dejar de mejorar; si una pista no puede alcanzar el objetivo exacto, se reporta la dispersión real en vez de esconderla. La interfaz y el informe muestran **objetivo** y **medido** por separado.

Prueba de lote de la app (tres demos sintéticas de 8, 7 y 9 s a 44,1 kHz, niveles de partida **−18,9 LUFS** las tres): objetivo común **−10,3 LUFS**, medido **−10,54 / −10,59 / −10,72 LUFS** con dispersión **0,18 LU** igualada en la segunda iteración, true peak **−1,40 dBTP** en las tres, reducción del limitador **5,2 / 5,3 / 6,3 dB**, 0 muestras al techo, kick/808 a 3,5 dB y la ganancia del limitador en rampa con peor salto **0,014** (1,4 % de ganancia). Con el tope en 6 dB el mismo lote se conforma con **−10,5 LUFS** (medido −10,7 / −10,7 / −10,9): el tope en 8 dB recupera **0,2 dB de nivel** para todo el lote sin abrir dispersión. Reproducible con `node scripts/batch-check.mjs`.

El ZIP se arma en el navegador sin dependencias: WAV 24 bits numerados en el orden de carga más `lote-informe.json` con el objetivo, el medido, la dispersión, la EQ, el kick y el limitador de cada pista.

## Separación kick / 808

Cuando el kick golpea, la app aparta temporalmente el sub del 808 para que el ataque no se enmascare. Un detector de banda 60–130 Hz usa envolventes rápida (2/60 ms) y lenta (25/450 ms), muestrea cada 2 ms y dispara con umbral relativo p90 y un refractario de 140 ms (retención + medio release) para no re-disparar dentro del mismo golpe. Sobre cada golpe aplica un corte fijo de campana a **45 Hz, Q 2**, mezclado en seco/húmedo con **10 ms de antelación, 1,5 ms de ataque, 50 ms de retención y 90 ms de liberación**.

No se resta la banda del kick por filtrado: esa resta puede cancelar fase y subir el nivel del sub. El filtro es fijo y solo cambia la mezcla, así que no hay coeficientes variables ni cremallera en el ataque. El cuerpo del kick (60–130 Hz) queda prácticamente intacto; el hueco se abre en el sub.

## Cadena aplicada

HPF 20 Hz y LPF 20 kHz (Butterworth 4.º orden) → EQ de cinco etapas de corrección + **control de resonancia aguda** → graves a mono por M/S con HPF de 4.º orden en el side, crossover 120 Hz → separación kick/808 → glue 3:1, ataque 30 ms, release 120 ms, umbral automático sobre la señal ya ecualizada y filtrada, buscando **3,0 dB** de reducción → saturación tanh paralela al **16 %** con **1,5 de excitación**, sobremuestreada 4× → limitador con lookahead 5 ms, ataque de ganancia 0,8 ms, release 80 ms, techo de muestra −1 dBTP y margen de 0,4 dB por debajo del techo, para que ningún medidor externo lo rebase. Cada filtro arranca con 30 ms de pre-enfriamiento y la pista cierra en rampa (2 ms de entrada, 8 ms de salida).

El control de resonancia aguda busca picos estrechos entre 3,15 y 12,5 kHz que se levanten **6 dB** sobre la envolvente de su propio vecindario (mediana a ±1/8 de octava) y les aplica una campana de Q 2–12 con hasta **−4 dB**, antes de abrir el techo: abrir el techo sobre un pico de 5 kHz es lo que suena a filo. Va detrás de la corrección medida y si no hay resonancia no añade nada.

El glue va a **3,0 dB** de reducción objetivo porque ese es el punto del método que publica 3:1 buscando 2–4 dB: por debajo no hay densidad y por encima de 4 el master pierde pegada. Medido sobre la señal real, la reducción pico queda en **3,6 dB**, activa el **43 %** del tiempo: dentro de la ventana. Con un objetivo de 3,5 dB la medición subía a 4,1 dB y con uno de 4,5 dB a 4,9–5,3 dB, los dos fuera. La saturación se quedó en **16 %** con 1,5 de excitación porque a 10 % la cadena apenas movía el balance: la pista salía más alta pero con el mismo timbre y la misma densidad, y así el armónico nuevo se oye como cuerpo, no como distorsión.

La corrección se calcula en dominio de energía: al aplicar un EQ cambia la potencia total y las bandas se expresan relativas al total, así que la predicción renormaliza tras el filtro. Ese valor coincide con la medición posterior.

## Verificación medida

Demo sintética determinista incluida (12 s, 140 BPM, 808, kick, clap, hats, pad y capa vocal; graves realzados a propósito):

| Punto | Medición |
| --- | --- |
| Pista de partida | −19,90 LUFS · −6,00 dBTP · LRA 0,67 LU · crest 13,9 dB |
| Desviación inicial frente al plano | 4,78 dB RMS |
| Corrección aplicada | sub −3,1 · kick +2,5 · barro −0,2 · presencia +3,0 · aire +3,5 dB |
| Desviación final | 3,11 dB RMS |

El master entregado, con el kick separado y sin clipping:

| Medida | Valor |
| --- | --- |
| Objetivo → aplicado | −9,5 → **−10,02 LUFS** (adaptado: el material no aguanta −9,5 sin pasar el tope) |
| True peak · LRA · crest | −1,40 dBTP · 0,22 LU · 9,53 dB |
| Glue | umbral −19,6 dBFS · **3,6 dB** de reducción pico · 43 % del tiempo activo |
| Kick/808 | 3,5 dB · 14 disparos · 34 % del tiempo |
| Limitador | 7,4 dB de reducción máxima · 1,25 dB de media · **0 saltos** · peor salto 0,0083 |
| Muestras al techo · bordes | 0 · primer y último sample a 0,0000000 |
| Tiempo de proceso | 1 852 ms para 12 s de pista |

Zonas del espectro en dB relativos a la potencia total (tercios de octava, `node scripts/doctrina_audit.mjs`):

| Zona | Original | MASTER | Cambio |
| --- | --- | --- | --- |
| Sub (20–125 Hz) | −14,77 | −15,18 | −0,41 |
| Cuerpo del kick (63–125 Hz) | −11,84 | −10,49 | **+1,35** |
| Barro (200–500 Hz) | −18,06 | −15,18 | +2,88 |
| Medios (630 Hz–1,6 kHz) | −23,21 | −19,96 | +3,25 |
| Presencia (2–4 kHz) | −27,73 | −22,92 | +4,81 |
| Aire (10–20 kHz) | −38,15 | −35,37 | +2,78 |

El kick gana **1,35 dB** de peso relativo mientras el sub se recorta 0,41 dB: el hueco se abre sin aplastar el golpe. La distancia tonal RMS entre el master y el original, ambos igualados a la misma sonoridad, es **3,59 dB**: lo que cambia es el equilibrio, no el nivel.

Llegar a −9,5 LUFS desde una pista con crest 13,9 dB exige mucha reducción de picos: con el tope en 8 dB la app se queda a **0,52 LU** del objetivo pedido y entrega el nivel que el material aguanta, no el que permitiría un tope más conservador. La curva tope → nivel → dinámica (`node scripts/dinamica_curva.mjs`) mide:

| Tope de reducción | LUFS entregados | LRA | Movimiento macro (p95−p5) | Ataque/cuerpo | Reducción del limitador |
| --- | --- | --- | --- | --- | --- |
| 4 dB | −12,11 | 0,28 | 2,61 LU | 0,56 dB | 3,5 dB |
| 5 dB | −11,67 | 0,27 | 2,33 LU | 0,56 dB | 4,3 dB |
| 6 dB | −10,78 | 0,27 | 1,98 LU | 0,40 dB | 5,9 dB |
| 7 dB | −10,37 | 0,25 | 1,77 LU | 0,46 dB | 6,7 dB |
| 8 dB (en vigor) | −10,02 | 0,22 | 1,52 LU | 0,36 dB | 7,4 dB |

Bajar el tope cuesta nivel: con 4 dB se entregan **2,09 dB menos** de sonoridad. Subirlo no cambia nada, porque la escala adaptativa ya se detiene en el tope (con 10 dB sale lo mismo: −10,02 LUFS).

Cruce externo con FFmpeg `ebur128=peak=true` sobre el WAV 24 bits exportado: **−10,0 LUFS · −1,4 dBTP · LRA 0,2**. El LUFS coincide con el medidor propio dentro de **0,02 LU** y el true peak dentro de **0,00 dB**, siempre por debajo del techo declarado de −1 dBTP. El interpolador propio leía 0,3–0,4 dB de menos con el kernel corto (16 taps); con 32 taps y las dos mitades de cada fracción coincide con FFmpeg, y el margen de 0,4 dB vuelve a ser margen real.

### Reglas del motor y dónde se miden

La auditoría (`node scripts/doctrina_audit.mjs`, `node scripts/pegada_aspereza.mjs`, `node scripts/aspereza.mjs`) comprueba cada regla contra la misma demo de la tabla:

1. **Pegada primero.** Con las ventanas de tiempo fijadas en los onsets del original (42 golpes), la relación ataque/cuerpo de 40–130 Hz pasa de **3,46 dB a 2,77 dB** mientras la pista sube 9,9 dB: el golpe conserva su forma. La banda del kick sube de peso relativo (−11,84 → −10,49 dB sobre el total) en vez de quedar aplastada; el crest baja de 13,63 a 8,92 dB por el techo de picos, no por recortar transitorios. De los 98 eventos que señala el detector en el original quedan 59 en el master y ninguno cae en la banda aguda (original 317 graves · 16 medios · 4 agudos; master 190 graves · 26 medios · 0 agudos). Reproducible con `node scripts/pegada_aspereza.mjs`.
2. **Dinámica viva.** El movimiento macro (K-weighted 400 ms, p95−p5) baja de **6,83 LU a 1,52 LU** y el LRA de 0,67 a 0,22 LU. La curva tope→movimiento muestra que el culpable es el objetivo de −9,5 LUFS, no el limitador: con el tope de reducción en 4 dB el movimiento sigue en **2,61 LU** y el nivel cae a −12,11 LUFS. Bajar la sonoridad pedida es la única palanca que devuelve movimiento; sigue siendo decisión de producto y el informe entrega solicitado y aplicado por separado.
3. **Separación y control antes de abrir.** Graves a mono por M/S (side grave −74,1 → −84,4 dB), corte kick/808 dinámico de 3,5 dB en el 34 % del tiempo con 14 golpes, y detección de resonancia aguda: si una banda estrecha entre 3,15 y 12,5 kHz se levanta 6 dB sobre la envolvente de su vecindario, entra una campana de Q 2–12 y hasta −4 dB. Sobre la demo no dispara (**0 etapas**, su agudo es ruido estable), así que la app no apunta un filtro que no aplicó, y el aire/medios pasa de −5,64 dB (material limpio) a −6,49 dB en el master. Sobre la misma demo con una campana de 6,3 kHz inyectada cada 0,5 s, el detector apunta `harsh 6346 Hz Q12 −4 dB` y la relación aire/medios baja de **−2,72 a −5,06 dB** con el rabo de puntazos de **15,92 a 13,47 LU**; en el master completo el techo sigue clavado en −1,40 dBTP y el nivel se mueve **0,17 LU** (−10,02 → −9,85). Reproducible con `node scripts/aspereza.mjs`.
4. **Equilibrio medido, no nivel.** Con el original subido a la misma sonoridad que el master (+9,9 dB), la desviación por bandas sigue separada **3,59 dB RMS** y el **58,7 %** de la energía comparada es material que en el original no existe (armónicos de la saturación, compresión y aire). Las bandas que más se mueven son las que el plano promete: caen 5,3–5,7 dB entre 20 y 40 Hz y suben 5,2 dB entre 2,5 y 3,15 kHz. Reproducible con `node scripts/ab-delta.mjs`.
5. **Transparencia verificable.** Cada cifra de la interfaz sale del audio entregado: LUFS y LRA recalculados sobre el WAV final y cruzados con FFmpeg (0,02 LU y 0,00 dB de margen), true peak con el interpolador corregido, umbral del glue medido sobre la señal real, y `achievable=false` cuando el nivel pedido no cabe sin pasar el techo o el tope de reducción.

## Se oye la diferencia

El A/B de la app suena **sin compensar el nivel** (y «Igualar nivel» lo compensa cuando quieres comparar solo el color). Es la decisión de producto: la señal maestra más clara para quien no es ingeniero es el nivel, y restarla dejaba el master y el original sonando casi idénticos. Medido sobre la demo de 12 s (original −19,9 LUFS):

| Medida | Valor |
| --- | --- |
| Nivel entregado | **−10,02 LUFS** · −1,40 dBTP |
| Ventaja sobre el original en el A/B | **+9,9 dB** |
| Balance separado a sonoridad igualada | 3,59 dB RMS |
| Energía distinta | 58,7 % |
| RMS de la diferencia | 0,8 dB |

La primera fila es lo que oye quien pulsa *Escuchar master* y luego *Escuchar original*. Las de abajo son la prueba de que no es solo volumen: con el original subido a la misma sonoridad del master, el balance por bandas sigue separado **3,59 dB RMS** y el **58,7 % de la energía comparada es material que en el original no existe** (armónicos de la saturación, compresión y aire). Las bandas que más se mueven son las que el plano promete: caen 5,7 · 5,5 · 5,5 · 5,3 dB entre 25, 40, 31,5 y 20 Hz, y suben 5,2 dB en 3150 Hz y 2500 Hz.

Medición reproducible con `node scripts/ab-delta.mjs` sobre la misma demo del README (44,1 kHz, 12 s, seed 777): encadena EQ → control de resonancia → M/S → kick → glue → saturación → limitador y compara contra el original igualado de LUFS. Esa herramienta aplica el objetivo directo sin bajarlo cuando la pista exige más reducción de la que el motor considera estable, así que su pasada sale **−10,0 LUFS** frente a los −10,02 del master exportado; la diferencia no mueve los porcentajes de la tabla.

## Sin chasquidos ni clics

Cinco mecanismos producen clics en una cadena maestra y los cinco están cerrados con medida. El detector `js/dsp/clicks.js` es parte del motor: recorre las dos pistas con primera diferencia signada, compara cada salto contra la media móvil de |Δ| de 40 ms y clasifica **pico** (la señal invierte dirección: |s[i]+s[i+1]| < 0,35·salto) y **escalón** (el nivel cambia de plano: ambos vecinos < 0,25·salto), con suelo absoluto de 0,002 (−54 dBFS) y refractario de 3 ms. Sobre un tono puro marca 0; a un impulso de 0,6 inyectado a 1 s lo encuentra en 1000 ms; a un cambio de nivel lo ve como escalón.

| Causa | Qué se hizo | Antes | Después |
| --- | --- | --- | --- |
| Arranque del filtro | Pre-enfriamiento de 30 ms: el biquad se asienta repitiendo la primera muestra antes del índice 0, sin retrasar ni recortar la pista. | salto máximo 0,00445 | salto máximo 0,00006 |
| Corte del kick | Filtro fijo y solo se mezcla la vía seca: no hay coeficientes que salten con cada golpe, así que no hay cremallera. | — | 0 cambios de coeficientes |
| Saltos de ganancia del limitador | Rampa de ataque de 0,8 ms hacia la ganancia objetivo y arranque ya con la ganancia que exige la ventana de lookahead. | peor salto 0,1806 (92 saltos >1 %) | peor salto **0,0083** (0,9 % de ganancia) · **0 saltos** en la demo; en el lote de tres, 0 / 0 / 13 con peor salto 0,014 (1,4 %) |
| Alineación de armónicos de la saturación | `tanh` a 4× con kernel paso-banda de Blackman centrado (retardo de grupo cero) antes de volver a 1×; si no, los armónicos por encima de Nyquist se pliegan a la banda audible y crepitan. | aliasing 0–5 kHz a 12 kHz: −19,83 dB | −37,05 dB (17,2 dB menos) |
| Corte a mitad de onda en los bordes | Rampa coseno elevada al cuadrado: 2 ms de entrada y 8 ms de salida, medida después del guardián de true peak. | primer y último sample a mitad de onda | **0,0000000** en ambos extremos |

En la demo de 12 s, que lleva clics sintéticos propios en el kick y el clap, el total de eventos señalados baja con la cadena completa: **98 → 59** (picos 39 → 35, escalones 59 → 24). El criterio duro es que la cadena **no añada escalones** respecto al material: los escalones bajan 35. Los picos que quedan (35) son los ataques del material subiendo de nivel; al trabajar la pista 9,9 dB más alta, transitorios que antes estaban por debajo del suelo absoluto del detector (−54 dBFS) ahora lo cruzan y se cuentan, aunque sigan siendo el golpe del kick y del clap. Seguir recortándolos sería trocear el transitorio, no quitar un chasquido. La escucha A/B también va en rampa: `js/app/playback.js` sube y baja el volumen en 12 ms alrededor de `start()` y `stop()` del `AudioBufferSourceNode`, que era el chasquido al saltar de A a B. Al cambiar de original a master (o al revés) la reproducción **sigue en el mismo punto**: el reproductor guarda la posición del hilo de audio y arranca la otra versión con ese offset, así que la comparación se hace sobre el mismo compás; *Parar* vuelve al principio y repetir la versión que ya suena no corta nada.

## Pruebas

```
npm test
```

**129/129 en verde**, ~23 s, con `node:test`. Incluyen FFT contra DFT directa, LUFS y true peak contra FFmpeg `ebur128`, WAV 24 bits ida y vuelta, corrección por referencia, glue, limitador, subgraves M/S, un solo plano normalizado y sin caracteres de sonido, corrección de perfil medida con cinco etapas, separación kick/808 con kick intacto, control de aspereza que encuentra un timbre inyectado a 6,3 kHz y no dispara sobre ruido liso, flujo rap automático completo con verificación externa del WAV exportado, nivel común de varias pistas, objetivo común que baja cuando una pista no aguanta el nivel, paridad numérica entre el pipeline del worker y la cadena clásica, ZIP de lote válido (firmas, CRC, nombres y contenido), resumen de la base de uso (conteo, desgloses, medias de mastering y lista vacía) y reglas del muro de comentarios (texto en una línea, filtro de enlaces y fechas relativas) y la edición del muro sobre la función real con base simulada (`tests/comments-edit.test.mjs`, 7 casos: el dueño cambia un comentario ajeno conservando autor y fecha, el autor solo toca el suyo sin sesión, 404 para el ajeno, las mismas validaciones de texto que al publicar y `can_edit` solo donde corresponde) y sobre un DOM sintético (`tests/comments-ui.test.mjs`, 5 casos: **Editar** solo aparece donde el servidor lo afirma, el cuadro reemplaza el texto y Cancelar lo devuelve, Guardar manda `{visitor_id, id, body}` y pinta lo que responde el servidor, un texto corto o con enlace no sale del navegador y si rechazan el cambio el cuadro queda abierto con lo escrito), reglas del catálogo (mismo tope de título y de artista que el servidor, la misma lista blanca de dominios de Spotify y YouTube con enlaces normalizados por dominio y rechazados si llevan puerto, credenciales o `http`, las 16 medidas admitidas y ninguna inventada, lista local sin duplicados y con tope de 60 y eventos declarados en la función), interfaz del catálogo sobre un DOM sintético (artista y chips de enlaces pintados con `rel="noopener noreferrer nofollow"`, perfil recordado para la pista siguiente, botón bloqueado cuando el enlace no vale, buscador que filtra sin tocar el almacenamiento y alta que manda exactamente el contrato del servidor, la pregunta de pertenecer a la red con servidor simulado —se pregunta antes de publicar, aceptar une y publica la canción pendiente en el mismo clic, negarse se recuerda y no envía nada, salir borra las filas propias, un 403 reabre la pregunta y en la copia local nunca se pregunta—, la sala de escucha sobre el mismo DOM sintético (la ficha publicada trae su plano y reproductor A/B, reproducir prepara los dos lados con las URL exactas y cambiar conserva el punto —6,4 s de avance y 64 % de la barra—, la copia local no ofrece reproductor, publicar captura y sube los dos lados en el orden `catalog_add` → media → media → `catalog_media`, y si el fragmento no sube la ficha sale con las medidas y sin audio), la sugerencia automática tras el master (`tests/catalog-nudge.test.mjs`, 8 casos: sin servidor la ventana nunca sale sola y su copia vendida cambia la redacción sin «sala de escucha», al entregar una tanda de 4 se abre con los chips `Uno · Dos · Tres · +1`, una pista suelta se nombra por su archivo, lo ya publicado y el motor ocupado no la disparan, dos «Ahora no» la callan y publicar la reactiva, se cuenta `catalog_nudge`/`catalog_nudge_later` sin un solo POST, `processing.js` llama a `suggestAfterMaster()` solo si la corrida sigue vigente y un candado exige que **cada nudo que escribe el catálogo exista en `index.html`** —el aviso llevaba desde el primer commit escribiéndose en un elemento inexistente—) y dos suites que **ejecutan código real en lugar de mirar el texto**: `tests/catalog-media.test.mjs` (8 casos) monta la función del sitio con una base de datos tipo PostgREST simulada y comprueba el 403 sin consentimiento, el guardado de los dos lados, cada validación, el rechazo de base64 inválido y de cuerpo de 600 KB, que un dueño distinto no pueda escribir la fila, las cabeceras del GET público y que la lista no revele clips; `tests/abclip.test.mjs` (8 casos) corre el captor con `AudioContext` y `MediaRecorder` falsos y fija los 10 s, la ventana de mayor energía, el recorte del `lead-in`, el índice de muestreo del buffer, que el base64 decodifique a los bytes exactos y todas las rutas `null`. Añade un candado cruzado en `tests/catalog.test.mjs`: 10 s a 96 kbps son 120 000 bytes, caben en los 409 600 del servidor, `AB_SECONDS` no pasa de `AB_SECONDS_MAX` y cada contenedor que el cliente propone está en `AB_MIMES`. y continuidad del A/B sobre un `AudioContext` simulado (arranque en el punto de la otra versión, retorno al principio tras *Parar*, ninguna interrupción al repetir la misma, ganancia 1 sin igualar, la ganancia del salto de LUFS con **«Igualar nivel»** activo y esa ganancia recortada cuando chocaría con el techo de la pista, con el aviso citando el valor aplicado y no el teórico). En `tests/clicks.test.mjs` se añade la parte de chasquidos: el detector no ve nada en un tono puro y encuentra el impulso y el escalón inyectados, el limitador mantiene el techo con la ganancia en rampa, la saturación a 4× baja el aliasing más de 12 dB, el pre-enfriamiento recorta el transitorio de arranque por 20, los bordes salen en cero sin tocar el centro y la cadena completa no añade escalones. Si FFmpeg no está en la ruta esperada, las pruebas que lo usan se omiten y el resto corre igual.

## Muro de comentarios

Dentro de **Apoya el proyecto** hay un apartado de comentarios: quien usa la app deja cómo le fue y el muro se lo muestra a los demás. No hay cuentas: cada comentario se firma con el mismo UUID anónimo del registro de uso, así que **Borrar mis datos** elimina también sus comentarios del servidor y del equipo.

Reglas que aplica la función del sitio (`site/functions/routes.mjs`) y que el cliente replica para avisar antes de enviar:

| Regla | Valor |
| --- | --- |
| Largo del comentario | 4–400 caracteres, en una sola línea |
| Largo del nombre | hasta 24 caracteres, opcional |
| Enlaces, correos y usuarios de redes | rechazados |
| Frecuencia | 60 s entre comentarios del mismo visitante |
| Tope diario | 5 comentarios por visitante en 24 h |
| Lista pública | últimas 40, orden descendente |
| Edición | el dueño verificado (`ctx.user.id === OWNER_ID`) sobre cualquier comentario; el autor solo el suyo |
| Borrado | solo el autor, probando su `visitor_id` |

El texto se pinta siempre con `textContent`, nunca como HTML, y la tabla `site_comments` queda cerrada al público: únicamente la función del sitio (política `function_backend`) puede leerla o escribirse. Rutas: `GET /functions/v1/app/api/comments`, `POST /functions/v1/app/api/comments`, `POST /functions/v1/app/api/comments/delete` y `POST /functions/v1/app/api/comments/edit`, que solo cambia el cuerpo del comentario (el `author` y el `created_at` quedan intactos). `GET` devuelve `can_edit` por ficha y el muro solo dibuja **Editar** donde el servidor lo afirma; un desconocido que POSTee la ruta contra una fila ajena recibe 404. En Vercel, `api/comments.mjs`, `api/comments/delete.mjs` y `api/comments/edit.mjs` reenvían con el `Origin` del sitio porque la pasarela de Qoder rechaza peticiones de otro origen, y ese reenvío no lleva sesión de Qoder: desde `vercel.app` la edición queda limitada al autor del comentario, mientras que moderar comentarios ajenos exige abrir el muro en el origen `*.qoder.website` con la cuenta de dueño.

En la copia que se vende no hay muro: `scripts/package.mjs` borra el bloque y el Endpoint y falla si algo de eso sobrevive al empaquetado, y `initComments()` no muestra nada si no hay Endpoint configurado (tampoco en `localhost`).

## Sala de escucha (catálogo)

El catálogo **no es un listado de canciones ni una galería de logs**: es una sala de escucha. Cada ficha enseña **con qué plano se masterizó** (`MASTER`, o `Referencia` cuando el objetivo vino de una pista propia) y deja **oír el A/B** de 10 segundos entre el original y el master, en la ventana con más energía de la pista. Eso es lo que la gente viene a escuchar: se entra por el oído, no por una tabla de LUFS. Nadie sube su canción completa: del navegador salen solo los dos fragmentos, y solo de quien aceptó aparecer.

Al entregar un master, debajo de los botones de descarga, aparece **«Añadir al catálogo»**, que abre la ventana con **«Publicar con A/B en la sala»** y tres cuadros opcionales: **Tu artista**, el **enlace de Spotify** y el **enlace de YouTube**. Es opcional: si se activa, la canción entra con su artista, su título, su plano y sus medidas reales (LUFS de entrada y de salida, dBTP, LRA, duración, muestreo, bit depth, canales, carácter, si hubo referencia, si el nivel tuvo que adaptarse y cuánto trabajaron limitador, kick y glue), además de los enlaces que se hayan puesto y su fragmento A/B. **La pista completa nunca se guarda** ni la ruta del archivo. Volver a pulsar la quita. Con un lote, el botón actúa sobre la pista que se está viendo y cada fila puede añadirse por separado.

La ventana **se abre sola** al terminar el procesamiento: en cuanto el motor entrega la tanda, `processing.js` llama a `suggestAfterMaster()` y sale una sugerencia de red social —avatar de la marca, la línea «The Blunt Tapes · Sala de escucha», un cuerpo que dice exactamente qué se publica y los chips con los nombres de las pistas recién masterizadas (tres y `+N`, sin extensiones)— sobre el mismo formulario, con **Publicar con A/B en la sala** y **Ahora no**. No hay una segunda ventana ni un segundo camino de publicación: la sugerencia pinta dentro de `<dialog id="catalogDialog">` y su botón hace lo mismo que si el cuadro se abrió a mano. No aparece si no hay servidor configurado (la copia vendida y `localhost` no pueden ofrecer una sala que no existe: allí el cuerpo cambia de copia —«Guarda … en tu catálogo»— y la línea queda en «Catálogo de este equipo»), si la pista que se está viendo ya está publicada, si el motor sigue ocupado o si la corrida fue sustituida por otra (`runId === state.runId`). **Dos «Ahora no» consecutivos la callan** (`tbt.catalog.nudge.v1`, umbral `NUDGE_QUIET = 2`) y publicar pone el contador en cero, así que se ofrece con la pista siguiente. Cada sugerencia y cada rechazo se anotan en la bitácora como `catalog_nudge` y `catalog_nudge_later`; la sugerencia **no escribe nada** en el servidor: cero peticiones hasta que se pulsa publicar. Los avisos del catálogo (`message()`) tienen dos casas: **`#catalogDialogHint`** dentro de la ventana, para que se lea la grabación del A/B y el error mientras está abierta, y **`#catalogHint`** en la sección, para todo lo demás; abrir la ventana limpia el aviso anterior.

El cuadro de artista y los dos enlaces se recuerdan en `tbt.artist.profile.v1`, así que en la siguiente pista ya vienen escritos: se rellenan una vez y cada master sale publicado con su perfil. Un enlace que no sea de Spotify o de YouTube **bloquea el botón** y explica en el aviso qué formato sí sirve; no se envía nada a medias.

La lista que ve el sitio publicado es la de **usuarios de todo el mundo**, así que nadie entra ahí sin haberlo dicho. Al cargar, la app pregunta a `/api/network` por el `visitor_id` anónimo y, si no hay respuesta, aparece la tarjeta **«¿Quieres pertenecer?»** en la sección **Sala de escucha**: dice en concreto qué se publica (nombre de artista, título, **plano**, medidas y enlaces) y **un fragmento de 10 s del original y del master**, que **la canción completa nunca sale del equipo**, y que uno puede salirse cuando quiera. Si se pulsa **«Publicar con A/B en la sala»** sin haber decidido, la misma tarjeta se abre encima con el título de la canción pendiente. **«Sí, quiero aparecer»** manda el alta y, si la pregunta venía de un intento de publicar, **sube esa misma canción con su A/B en el mismo clic**: no queda ningún paso suelto para el usuario. **«No, gracias»** guarda la negativa (`/api/network/leave`, estado `out` en `tbt.network.membership.v1`) y no envía nada: el master se entrega igual. Quien ya se negó ve **«Unirme a la sala de escucha»**; quien pertenece ve **«Salir de la sala y borrar mis canciones»**, que borra sus filas y deja el estado en `out`. El servidor no se fía del navegador: **un `POST /api/catalog` sin membresía `in` responde 403 `consent_required`** y la tarjeta se reabre. En la copia vendida y en `localhost` no hay red pública, así que no se pregunta nada.

El orden de un alta real es: **capturar los dos fragmentos** (el motor ya tiene los canales en memoria, así que no hay que volver a procesar) → **mandar la ficha** con el plano, medidas y enlaces → **subir el lado `original` y el lado `master`** a `/api/catalog/media` → **repintar la ficha con el reproductor listo**. Si la subida del audio falla, la ficha sale igualmente con su plano y sus medidas y sin reproductor: la sala se degrada a datos, nunca deja una ficha a medias ni un botón que no suene.

La sección **Sala de escucha** («Escucha el antes y el después») lista las canciones que ya entraron: el artista en la primera línea, el **plano como etiqueta visible** (`MASTER`, o `Referencia` cuando el objetivo vino de una pista propia; las fichas publicadas antes de unificar el motor siguen mostrando `Grave · antigua`, `Clara · antigua` o `Brillo · antigua`, porque ese nombre quedó guardado en su fila y ya no existe selector de presets), sus medidas, los chips **Spotify** y **YouTube** abriendo en pestaña nueva con `rel="noopener noreferrer nofollow"`, y —solo en la lista compartida y solo si la ficha tiene fragmento— el **reproductor A/B**: botón **«Escuchar A/B»**, conmutador **Original ↔ Master**, barra de progreso y reloj `0:06 / 0:10`. El buscador de la cabecera filtra por artista o título. En el sitio publicado son las de todo el mundo (las últimas 60, con «Quitar» solo en las propias); en la copia vendida y en `localhost` es la lista de ese equipo, guardada en `localStorage` bajo `tbt.catalog.v1`, con el título «Masterizados en este equipo», sin reproductor y sin una sola petición de red: nada sale del navegador.

La primera vez que se pulsa **«Escuchar A/B»** se preparan los **dos** lados, así que cambiar de Original a Master **conserva el punto exacto** de reproducción y no recarga nada: la comparación se oye sin saltos. Cada `paint()` detiene lo que estuviera sonando, de modo que **nunca hay dos fichas a la vez**, y el botón queda deshabilitado hasta que el navegador confirma los metadatos, con el estado escrito encima: Preparando… / Pausar / Seguir escuchando / Volver a escuchar / No se pudo cargar. Un fragmento que no llega en 20 s se declara fallido y libera el botón (el temporizador se cancela al resolver, para no dejar la cola de eventos colgada).

Reglas que aplica la función del sitio (`site/functions/routes.mjs`) y que el cliente replica:

| Regla | Valor |
| --- | --- |
| Pertenencia | obligatoria: sin `site_members.state = 'in'` el alta responde `consent_required` 403 |
| Estados de membresía | `none` (nunca respondió), `in`, `out`; origen de la decisión: `deliver` o `section` |
| Salida de la red | `POST /api/network/leave` pone `out` y **borra** las canciones de ese visitante |
| Título | hasta 90 caracteres, en una sola línea |
| Artista | hasta 60 caracteres, en una sola línea |
| Enlaces en título y artista | rechazados |
| Enlaces de perfil | solo `https`, como máximo 200 caracteres y sin puerto ni credenciales |
| Dominios admitidos | `open.spotify.com`, `music.spotify.com`, `youtube.com`, `www.youtube.com`, `m.youtube.com`, `music.youtube.com`, `youtu.be` |
| Enlace mal colocado | se guarda según su dominio, no según el cuadro donde se pegó |
| Enlace de otro sitio | `invalid_link` 400 y el botón queda bloqueado |
| Medidas | 16 claves admitidas, números redondeados a 2 decimales |
| Frecuencia | 15 s entre altas del mismo visitante |
| Tope diario | 30 canciones por visitante en 24 h |
| Lados del fragmento | solo `original` y `master`; cualquier otro `side` es `invalid_input` 400 |
| Contenedores | `audio/webm`, `audio/ogg`, `audio/mp4` (el cliente manda el contenedor, no el códec); otro vale `invalid_media_type` 400 |
| Duración del fragmento | hasta 30 s (`AB_SECONDS_MAX`); el cliente captura 10 s |
| Tamaño del fragmento | 409 600 bytes reales = 546 136 caracteres base64 (`AB_MAX_BASE64`), cuerpo hasta `AB_MAX_BASE64 + 8192`; base64 inválido es `invalid_clip` 400 y cuerpo gigante `payload_too_large` 413 |
| Dueño de la fila | `POST /api/catalog/media` busca con `.eq('id').eq('visitor_id')`: si la fila es de otra persona responde 404 y **no toca nada** |
| Escucha | `GET /api/catalog/media?id=…&side=…` es público y sin identidad: `content-type` del contenedor, `content-length`, `cache-control: public, max-age=86400, immutable`, `x-content-type-options: nosniff`, `referrer-policy: no-referrer` |
| Lista pública | últimas 60, orden descendente, **sin clips ni `visitor_id`**: proyecta y añade `mine` |
| Borrado | solo el autor, probando su `visitor_id`; **Borrar mis datos** limpia también la red, la membresía y la cache local de la decisión |

El título, el artista, el plano y las medidas se pintan siempre con `textContent`; los enlaces salen de `cleanLink()` antes de convertirse en `href`, tanto al escribirlos como al pintarlos, y la URL del reproductor se arma con `encodeURIComponent` sobre el `id` y el `side`, así que un `localStorage` ajeno o una fila manipulada no pueden colar `javascript:` ni un dominio fuera de la lista. La tabla `site_tracks` (**12 columnas**: `id`, `visitor_id`, `title`, `artist`, `preset`, `tone`, `links`, `stats`, `ab`, `original_clip`, `master_clip`, `created_at`; `links` y `ab` son `jsonb` y las tres columnas del fragmento admiten `null`) y la tabla `site_members` (**6 columnas**: `id`, `visitor_id`, `state`, `source`, `decided_at`, `created_at`) quedan cerradas al público: únicamente la función del sitio (política `function_backend`) las lee y escribe, con índices por `created_at` y `visitor_id`. El fragmento vive **dentro de la fila** en base64, no en Storage: las URL firmadas de Storage rompen el reenvío entre orígenes y el equipo de backend no asignó cubo. Rutas: `GET /functions/v1/app/api/catalog`, `POST /functions/v1/app/api/catalog`, `POST /functions/v1/app/api/catalog/delete` y `POST`/`GET /functions/v1/app/api/catalog/media`, más `GET /functions/v1/app/api/network`, `POST /functions/v1/app/api/network/join` y `POST /functions/v1/app/api/network/leave`; en Vercel las reenvían `api/catalog.mjs`, `api/catalog/delete.mjs`, `api/catalog/media.mjs`, `api/network.mjs`, `api/network/join.mjs` y `api/network/leave.mjs` con el `Origin` del sitio, y el mapa está en `vercel.json`. De la captura se encarga `js/app/abclip.js`: `MediaRecorder` sobre `createMediaStreamDestination()` —**nunca** hacia `ctx.destination`, así que se graba en silencio y no interrumpe lo que se esté oyendo—, Opus a 96 kbps, los dos lados a la vez, y elige la **ventana con más energía** de la pista con 1,5 s de entrada (barrido cada 16 muestras para no tardar minutos en una pista larga). El módulo no importa nada: `playback.js` y `ui.js` se referencian entre sí y un ciclo rompería el bundle.

En la copia que se vende el Endpoint se borra del HTML y el empaquetador falla si `TBT_CATALOG_ENDPOINT`, `TBT_NETWORK_ENDPOINT` o cualquier `/functions/v1` sobrevive; la tarjeta de pertenencia y el botón de salir se quitan del HTML vendido, `catalog.js` no pinta reproductor sin Endpoint y `captureAb()` no encuentra con qué capturar, así que `abclip.js` queda inerte: la copia local **no graba, no sube y no ofrece escuchar** fichas ajenas.

## Motor en vivo (web worker)

Todo el audio se procesa en un **web worker**, nunca en el hilo principal: la página no se congela y el usuario ve el proceso mientras ocurre. El worker recibe los `Float32Array` por transferencia (sin copias) y devuelve los canales originales y los masterizados; si el navegador no puede crearlo, la app cae al hilo principal sin perder el audio.

El motor emite eventos con etapa, porcentaje y banda de frecuencia en trabajo. La interfaz los pinta en un panel en vivo: espectro medido contra la curva objetivo en eje logarítmico (20 Hz–20 kHz), una banda que se desplaza sobre la zona que el motor está tocando y la lista de etapas con su detalle real (umbral del glue, golpes de kick detectados, GR y LUFS de cada candidato del limitador).

| Archivo | Rol |
| --- | --- |
| `js/dsp/pipeline.js` | Cadena del worker: análisis, plan, EQ → M/S → kick → glue → saturación → limitador y nivel común, con eventos de progreso. |
| `js/dsp/worker.js` | Worker: analiza, sintetiza la demo y masteriza, devolviendo el audio por transferencia. |
| `js/app/engine.js` | Cliente del worker: handshake, trabajos en cola y respaldo en el hilo principal. |
| `js/app/livescope.js` | Panel en vivo: espectro, banda de foco y lista de etapas. |

Medido en Chrome con una pista de 90 s: hueco máximo del hilo principal **0,9–1,5 s** (antes de este cambio, 35–40 s de bloqueo con el diálogo de «esta página no responde»), **11 transiciones de etapa** en vivo y 0 errores de consola. La demo sintética, que antes se armaba en la página y la congelaba casi 11 s, también se genera en el worker: hueco máximo **0,5 s** con el mismo resultado (−10,0 LUFS · −1,4 dBTP · LRA 0,2).

## Estructura

Cada archivo tiene una responsabilidad única y depende solo de las capas inferiores: estado → formato → UI/espectro → reproducción → procesamiento → medios/archivos → informes → arranque. El motor DSP no conoce el DOM; la interfaz no conoce la cadena de audio.

| Archivo | Rol |
| --- | --- |
| `js/dsp.js` | Fachada que reexporta el motor DSP puro. |
| `js/dsp/core.js` | Constantes, biquads RBJ, Butterworth con pre-enfriamiento, FFT radix-2, ventana Hann, rampa de bordes y utilidades numéricas. |
| `js/dsp/spectrum.js` | Welch, tercios de octava, desviación por zonas, resonancia aguda y corrección espectral. |
| `js/dsp/plane.js` | El plano sonoro único `MASTER`: curva objetivo normalizada, resumen, duck de kick y corrección de perfil en dominio de energía. |
| `js/dsp/loudness.js` | LUFS BS.1770-4, LRA EBU Tech 3342, true peak por sobremuestreo 4× con kernel sinc de 32 taps evaluado a ±fracción, picos, DC, correlación y clipping. |
| `js/dsp/dynamics.js` | Mono M/S de graves, separación kick/808, glue, saturación sobremuestreada y limitador con lookahead y rampa de ganancia. |
| `js/dsp/clicks.js` | Detector de chasquidos (picos y escalones de ganancia) y salto máximo entre muestras. |
| `js/dsp/master.js` | Cadena maestra, objetivo adaptativo, nivel común del lote y análisis final. |
| `js/dsp/pipeline.js` | Cadena del worker con eventos de progreso por etapa y banda de frecuencia. |
| `js/dsp/worker.js` | Worker de audio: análisis, demo sintética y masterizado por transferencia. |
| `js/dsp/wav.js` | Lectura y escritura WAV PCM 16/24/32f. |
| `js/dsp/demo.js` | Demos sintéticas deterministas. |
| `js/app.js` | Punto de entrada; delega el arranque en `js/app/main.js`. |
| `js/app/state.js` | Estado único de la sesión y parámetros declarados de la cadena. |
| `js/app/format.js` | Utilidades de formato numérico, nombres y DOM. |
| `js/app/ui.js` | Paneles, progreso, avisos, resultado, lote y detalle aplicado. |
| `js/app/spectrum.js` | Dibujo de las curvas y la desviación frente al objetivo. |
| `js/app/playback.js` | Contexto Web Audio, A/B al nivel real con «Igualar nivel» opcional compensado por LUFS y techo de true peak, punto de escucha compartido entre las dos versiones y parada. |
| `js/app/processing.js` | Análisis, plan, cadena, objetivo adaptativo y nivel común. |
| `js/app/engine.js` | Cliente del worker de audio, con respaldo en el hilo principal. |
| `js/app/livescope.js` | Panel en vivo: espectro medido, banda de foco y lista de etapas. |
| `js/app/theme.js` | Puente entre la hoja de estilos y el canvas: lee los tokens `--chart-*` una vez con `getComputedStyle` para que las gráficas sigan la paleta. |
| `js/app/media.js` | Carga, decodificación, referencia, demo y reinicio. |
| `js/app/files.js` | Descarga de blobs y exportación WAV. |
| `js/app/report.js` | Informes JSON y ZIP del lote. |
| `js/app/comments.js` | Muro de comentarios: carga el listado, publica, quita el propio y pinta todo con `textContent`; sin Endpoint el bloque queda oculto. |
| `js/app/catalog.js` | Sala de escucha: sella cada pista, guarda artista, plano, enlaces validados y medidas, añade y quita, filtra por búsqueda, pinta la lista con su reproductor A/B y sube los dos fragmentos. Con Endpoint usa la tabla compartida; sin él (copia vendida o `localhost`) guarda hasta 60 entradas en `localStorage`, sin reproductor y sin red. |
| `js/app/abclip.js` | Captor del fragmento A/B: ventana de mayor energía, `MediaRecorder` en silencio sobre `createMediaStreamDestination()`, los dos lados a la vez y base64 listo para `/api/catalog/media`. Sin dependencias. |
| `js/app/telemetry.js` | Registro local de uso, consentimiento, envío anónimo, descarga y borrado de los datos del visitante. |
| `js/app/main.js` | Enlace de eventos y arranque. |
| `js/app/hero.js` | Hero decorativo: trazado espectral generado en el navegador y control de ambiente. |
| `js/zip.js` | Escritor ZIP sin compresión y sin dependencias (CRC32, cabeceras locales y centrales, EOCD) para el lote y para los datos de uso. |
| `fonts/` | Manrope, Space Grotesk e IBM Plex Mono en woff2 con sus licencias OFL; se sirven en local. |
| `index.html`, `styles.css` | Interfaz en español: hero, pasos, carga, botón **MASTER** único, panel de motor en vivo (espectro y etapas), resultado con lista del lote, opción de sala de escucha al entregar, sección de sala de escucha con reproductor A/B, sección de donaciones con muro de comentarios y panel de datos de uso. El encabezado lleva solo la marca: sin botones de código ni de análisis. |
| `brand/` | El logotipo oficial y sus variantes servidas en local: `the-blunt-tapes-logo.webp` (303 796 B, el master), `logo-lockup.webp` (67 828 B, hero), `logo-mark-square.webp` (11 130 B, cabecera, pie y `apple-touch-icon`), `favicon-64.webp` (692 B) y `og-image.png` (146 860 B, portada social). |
| `server.mjs` | Servidor estático local en el puerto 8787 con guarda de traversal. |
| `api/usage.mjs`, `api/usage/delete.mjs` | Funciones de Vercel que reenvían las métricas anónimas opt-in a la función del sitio principal. |
| `api/comments.mjs`, `api/comments/delete.mjs`, `api/comments/edit.mjs` | Funciones de Vercel que reenvían el muro de comentarios (GET, alta, borrado y edición) a la función del sitio principal. |
| `api/catalog.mjs`, `api/catalog/delete.mjs`, `api/catalog/media.mjs` | Funciones de Vercel que reenvían el catálogo (GET, POST, baja y **subida/bajada del fragmento A/B**) a la función del sitio principal. |
| `scripts/package.mjs` | Empaquetador sin dependencias: agrupa los módulos ES en un HTML de un archivo (incluido el worker, embebido para que funcione con doble clic) y borra del paquete comercial el script que fija los endpoints de datos de uso, del muro, de la red y del catálogo, el bloque del muro, la tarjeta de pertenencia y cualquier ruta `/functions/v1`, en el HTML y en los bundles que se incrustan. Cada activo de marca acaba incrustado como `data:` en la versión de un archivo y copiado como carpeta en la versión con código, y el build **falla** si queda alguna ruta `brand/` sin incrustar, si sobrevive `vercel.app` o `qoder.website` (la portada social se reescribe a la ruta local y, en el archivo único, se quita: no hay nada que previsualizar) o si falta alguno de los cuatro activos que usa la interfaz. |
| `scripts/usage-summary.mjs` | Resumen de la base de datos de uso (conteos, desgloses y medias de mastering) a partir de una exportación. |
| `scripts/measure-report.mjs` | Informe de verificación de la demo con el plano MASTER: valores de las tablas del README, chasquidos antes y después, saltos de ganancia, muestras al techo y cruce con FFmpeg. |
| `scripts/ab-delta.mjs` | Cuánto cambia el master frente al original con los dos a la misma sonoridad: ganancia del salto de LUFS, desviación de bandas y porcentaje de energía distinta. |
| `scripts/batch-check.mjs` | Nivel real de un lote de tres pistas con la cadena en vigor: objetivo común, dispersión, LUFS/true peak/reducción por pista y comparación del tope de reducción entre 6 y 8 dB. |
| `scripts/doctrina_audit.mjs` | Auditoría de las cinco reglas del motor sobre la misma demo: pegada con ventanas fijas, movimiento macro, crest, distancia tonal frente al original, bandas por zona y cruce de LUFS/true peak con FFmpeg. |
| `scripts/pegada_aspereza.mjs` | Relación ataque/cuerpo de 40–130 Hz con los onsets fijados en el original y banda dominante de cada evento señalado por el detector de chasquidos. |
| `scripts/aspereza.mjs` | Cuanto aire añade el master por encima de la fuente y cuanto de ese aire son puntazos sueltos (eses, plats), en dB relativos, más LUFS/true peak del master. |
| `scripts/dinamica_curva.mjs` | Curva tope de reducción → nivel entregado → dinámica macro (movimiento K-weighted, LRA, ataque/cuerpo) en función del tope. |
| `tests/dsp.test.mjs`, `tests/clicks.test.mjs`, `tests/playback.test.mjs`, `tests/zip.test.mjs`, `tests/usage-summary.test.mjs`, `tests/comments.test.mjs`, `tests/catalog.test.mjs`, `tests/catalog-ui.test.mjs`, `tests/catalog-nudge.test.mjs`, `tests/catalog-media.test.mjs`, `tests/abclip.test.mjs`, `tests/ab-fakes.mjs` | Verificación numérica, de flujo completo, nivel común, ausencia de chasquidos, continuidad y compensación del A/B, ZIP, resumen de uso, reglas del muro de comentarios y sala de escucha: título, artista y medidas contra las constantes del servidor, lista local con tope, botón que solo se activa con master entregado, alta compartida que manda el contrato exacto, **las rutas de medios ejecutadas contra la función real**, la captura del fragmento con `AudioContext`/`MediaRecorder` simulados y el reproductor A/B sobre DOM sintético, incluida la sugerencia que se abre sola al terminar el master. |

## Alcance

Incluido: análisis automático por tercios de octava, **un solo plano declarado (`MASTER`)** o referencia propia, EQ de cinco etapas con topes, control de resonancia aguda antes de abrir el techo, separación dinámica kick/808, HPF/LPF, subgraves a mono, glue 3:1 con 3,6 dB medidos, saturación tanh al 16 % sobremuestreada 4×, limitador con true peak, objetivo de LUFS adaptativo, lotes de varias pistas nivelados a un LUFS común, A/B por pista al nivel real con playhead compartido y «Igualar nivel» opcional, WAV 24/16 bits, informe JSON y ZIP del lote con informe, y en la copia web una **sala de escucha** opcional donde cada ficha publica su plano, sus medidas y un fragmento de 10 s del A/B solo si la persona aceptó aparecer.

No incluido y declarado como tal aquí: compresión multibanda, curvas objetivo exactas por género y controles manuales de cadena. `MASTER` es un plano declarado de esta implementación; la referencia propia define el objetivo real cuando se carga. La nivelación de lote es una política de esta app.

## Identidad visual

El **logotipo oficial de The Blunt Tapes** manda en la interfaz y entra como imagen real, no como texto disfrazado. Los archivos viven en `brand/` y se sirven en local, sin CDN. Todo lo que aparece en pantalla es **transparente y sin fondo horneado**: emblema en oro profundo, logotipo en tinta `--site-fg` y la línea «MASTERING» en oro parejo, adaptados al lienzo claro de la página. `tools/brand-light.py` los regenera desde el master cuando haga falta.

| Archivo | Bytes | Dónde se usa |
| --- | --- | --- |
| `the-blunt-tapes-logo.webp` | 303 796 | El master entregado, tal cual: bytes y cabecera intactos, sin redimensionar ni recomprimir. Es la fuente de la que salen los demás; vive en el repositorio y viaja en el ZIP, no en la página. |
| `logo-lockup.webp` | 66 918 | El hero: `<h2 class="hero-title hero-title-logo">` con el lockup de 640×403 sobre transparencia, limitado a `min(100%, 336px)` de ancho. `.hero-title-logo` ya no pinta placa: sin degradado, sin borde, sin sombra. |
| `logo-mark-square.webp` | 12 480 | Marca de la cabecera (`.brand-mark`, 176×176 intrínseco dentro de un hueco de 46 px) y del pie (38 px, repetido con `aria-hidden="true"` para no leerlo dos veces), y `apple-touch-icon`. `.brand-emblem` perdió la placa oscura, el borde y la sombra: el emblema va directo sobre el fondo. |
| `favicon-64.webp` | 1 840 | `<link rel="icon">`, con el trazo engrosado un píxel para que el oro fino no desaparezca a 16 px en la pestaña. |
| `og-image.png` | 146 860 | `og:image` y `twitter:image`, apuntando a la URL pública del archivo. Es la única pieza opaca: una tarjeta social se compone sobre fondo oscuro por contrato. |

En la copia vendida, los tres activos que aparecen en pantalla quedan **incrustados como `data:image/webp`** dentro del HTML de un archivo (5 ocurrencias) y el ZIP lleva además la carpeta `brand/` completa (5 archivos). El build **falla** si sobrevive cualquier ruta `brand/` sin incrustar o si falta alguno de los cuatro activos que consume la interfaz, y la portada social se reescribe a `brand/og-image.png` en la versión con carpetas y se **elimina** en la de un archivo: un HTML que se abre desde el disco no tiene nada que previsualizar en una red social, y no se le meten 196 KB de base64 dentro por una etiqueta muerta. El `title`, la `meta description`, `color-scheme` y `theme-color` siguen siendo los de TBT Mastering Bot; donde el texto decía «The Blunt Tapes» ahora lo dice el logotipo.

## Autoría y marca

El código, el plano sonoro, la interfaz y el motor DSP de **TBT Mastering Bot** pertenecen a Mr. Pablunt. La aplicación es una implementación propia: no reproduce material de pago, curvas propietarias ni tablas de ecualización de terceros, y no está afiliada a ninguna marca o curso externo.
