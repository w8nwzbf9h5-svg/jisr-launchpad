# Landing Pad: Libro blanco

Versión 0.1 · 22 de noviembre de 2026 · Etapa de red de pruebas

Landing Pad es una plataforma de lanzamiento de meme coins en la que cada moneda tiene un precio mínimo respaldado por dinero guardado en un contrato del que nadie puede retirar. Este documento explica cómo funciona, de qué protege, de qué no protege y qué está construido hoy.

## 1. El problema

La mayoría de los lanzamientos de meme coins terminan igual. Los primeros compradores y el creador tienen monedas que casi no les costaron nada y las venden a quienes llegan después. En una curva de vinculación clásica, el dinero del fondo es solo una fracción del valor de mercado, así que el precio no tiene nada debajo cuando empiezan las ventas. Las defensas habituales (bloqueos, liberación gradual, impuestos de venta) dependen de que alguien cumpla una promesa o de una regla que se puede cambiar.

Landing Pad elimina las monedas baratas del inicio y pone dinero real debajo de cada moneda.

## 2. Cómo funciona una moneda

Todas las monedas lanzadas en Landing Pad tienen las mismas condiciones. El creador solo elige el nombre, el símbolo, la imagen, la descripción y los enlaces.

| Condición | Valor |
|---|---|
| Suministro total | 1,000,000,000 monedas, creadas una sola vez |
| Venta | Las primeras 800,000,000 monedas a un único precio fijo |
| Precio de venta (reserva en dólares) | $0.0001 por moneda, una capitalización de $100,000 |
| Por encima del mínimo | Las últimas 200,000,000 monedas, con precio en una curva ascendente |
| Comisión de operación | 1.25% de cada compra y de cada venta |
| Límite por billetera | 2.5% del suministro (25,000,000 monedas) por billetera |
| Monedas entregadas al creador | Ninguna |

### 2.1 Un solo precio para todos

Las primeras 800 millones de monedas se venden al mismo precio a todo el mundo, incluido el creador. No hay ronda inicial barata, así que nadie tiene monedas que le hayan costado menos que a ti.

### 2.2 El mínimo cubierto

Cada moneda que sale del mercado deposita un precio mínimo en la **reserva del mínimo** de esa moneda. Por eso la reserva siempre tiene lo suficiente para recomprar todas las monedas en circulación al precio mínimo. Cualquier titular puede vender al mercado en cualquier momento y recibir el precio mínimo, menos la comisión del 1.25%.

Ejemplo con reserva en dólares:

| Paso | Importe |
|---|---|
| Pagas | $1,000.00 |
| Comisión de la compra (1.25%) | $12.50 |
| Monedas que recibes | 9,875,000 |
| Las vendes todas al precio mínimo | $987.50 antes de la comisión |
| Comisión de la venta (1.25%) | $12.34 |
| Recibes | $975.16 |

Comprar y luego vender al precio mínimo cuesta un 2.48% en comisiones. Eso es lo máximo que un comprador al precio mínimo puede perder por el mecanismo en sí. Los riesgos de la sección 6 son aparte.

### 2.3 Graduación y mínimo ascendente

Cuando se han vendido las 800 millones de monedas de la venta, la moneda se ha **graduado**. A partir de ahí, el 0.45% de cada operación que se queda en la reserva la hace mayor de lo necesario, y el precio mínimo se sube para igualarla:

> precio mínimo = reserva del mínimo ÷ el mayor entre (monedas en circulación, 800,000,000)

El precio mínimo nunca baja. En la graduación la reserva tiene unos $80,365 para una moneda de $100,000, así que el mínimo empieza alrededor de un 0.46% por encima del precio de venta y sube con el volumen de operaciones.

### 2.4 Por encima del mínimo

Las últimas 200 millones de monedas cuestan el precio mínimo más una prima que crece a medida que se agotan. La prima se guarda en una **reserva de primas** separada y se devuelve cuando las monedas se venden recorriendo la misma línea.

| Monedas de la curva vendidas | Precio de la siguiente moneda | Valor de mercado a ese precio |
|---|---|---|
| 0 | $0.0001 | $100,000 |
| 100,000,000 | aprox. $0.0004 | aprox. $400,000 |
| 150,000,000 | aprox. $0.0016 | aprox. $1,600,000 |
| 190,000,000 (fin de la curva) | aprox. $0.04 | aprox. $40,000,000 |

El mínimo cubre solo el precio mínimo. Quien paga una prima por encima del mínimo puede perder esa prima si otros venden antes.

### 2.5 A dónde va el 1.25%

| Parte | Destino | Finalidad |
|---|---|---|
| 0.30% | El creador de la moneda | Se paga solo cuando la gente opera con la moneda |
| 0.45% | La reserva del mínimo de la moneda | Sube el mínimo para todos los titulares tras la graduación |
| 0.50% | La billetera de la plataforma | Mantiene la plataforma |

### 2.6 El límite por billetera

Ninguna billetera puede tener más del 2.5% del suministro de una moneda. Se aplica a todas las billeteras, incluida la del creador. Limita cuánto puede vender de golpe una dirección. No puede impedir que una persona use varias billeteras: una blockchain no sabe que dos direcciones pertenecen a la misma persona.

### 2.7 En las redes de prueba: tres planes

El plan 1 es la moneda descrita arriba. Dos cambios funcionan solo en las redes de prueba (Sepolia y Solana devnet), con dinero de prueba sin valor, para que cualquiera los pruebe y vote sobre ellos. Ninguno funciona en una red real.

**Plan 2: protección opcional.** Antes de una compra por encima de la venta, el comprador puede apartar a su nombre el 0%, 30%, 50% o 70% del dinero. Esa parte no compra monedas ni mueve el precio. Cuando vende, se le devuelve sin comisión, en proporción a las monedas vendidas, y una cartera que lo ha vendido todo puede recuperar lo que quede. Una compra protegida no tiene límite por cartera; las demás compras mantienen el límite del 2,5%. La protección reduce la pérdida de quien vende último. No la elimina.

**Plan 3: una curva en dos fases.** En la primera fase, los primeros 100 millones de monedas de la curva suben rápido, hasta un valor de mercado cercano a 100 millones de dólares. En la segunda fase, los últimos 100 millones se negocian como un fondo de producto constante que empieza con unos 10 millones de dólares de profundidad, así que el precio se mueve despacio, hasta unos 112.000 millones de dólares cuando se han vendido 197 millones de monedas de la curva.

| Valor de mercado | Monedas de la curva vendidas | Dinero pagado, aprox. |
|---|---|---|
| 100 millones $ | 100 millones | 0,4 millones $ |
| 1.000 millones $ | 168 millones | 22 millones $ |
| 10.000 millones $ | 190 millones | 90 millones $ |
| 100.000 millones $ | 196,8 millones | 307 millones $ |

En la segunda fase, mover el precio un 1% requiere unos 50.000 $ de compras a 100 millones y unos 160.000 $ a 1.000 millones, y las ventas lo bajan con la misma suavidad. Por debajo de 100 millones la curva sube más rápido que en el plan 1. En todos los planes, quien paga por encima del suelo y vende después que otros puede perder lo pagado por encima del suelo; el suelo cubre solo el precio del suelo.

## 3. Quién controla qué

| Elemento | Quién puede mover sus fondos o cambiarlo |
|---|---|
| Las reservas de una moneda | Nadie. El dinero sale solo hacia un vendedor según la fórmula, hacia el creador como comisión del 0.30% o hacia la billetera de la plataforma como comisión del 0.50% |
| Una moneda | Solo sus titulares. Sin nuevas emisiones, sin pausa, sin lista negra, sin comisión por encima del 2% |
| La billetera de la plataforma | El equipo de la plataforma. Recibe la comisión del 0.50% |
| El propietario de la fábrica | Puede cambiar la billetera de la plataforma y fijar la comisión de trading y su reparto, nunca por encima del 2% en total, incluidas promociones de hasta 90 días. Nada más: sin pausa, sin congelación, sin acceso a las reservas. Las correcciones de seguridad salen como una versión nueva |

Los contratos de la moneda y del mercado no tienen propietario, ni actualización, ni pausa, ni función de retiro. El creador no tiene derechos especiales después del lanzamiento. Las pruebas fijan la lista completa de funciones que pueden cambiar el estado, de modo que añadir una función de administración hace fallar la compilación.

El coste de este diseño: si se encuentra un error después del lanzamiento, nadie puede pausar ni corregir un mercado en marcha.

**Reglas contra los ataques sándwich.** Un sándwich es un bot que compra justo antes que un trader y vende justo después, quedándose con la diferencia. Las versiones de prueba más nuevas rechazan su forma rápida. En las redes EVM una cartera no puede vender ni enviar una moneda en el mismo bloque en que la compró (fábrica `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac` en Sepolia). En Solana una moneda debe mantenerse 10 slots, unos 4 segundos, antes de venderse o enviarse; el transfer hook de Token-2022 lo comprueba en cada transferencia entre carteras. Una prueba de ataque de 718 transacciones en Solana devnet no rompió ninguna de las dos reglas. Un sándwich más lento, que espera a que pase el plazo, todavía puede ganar a costa de un trader que acepta un deslizamiento de precio amplio. Eliminarlo del todo requiere liquidación por lotes, que es lo que hace PoEF (sección 7).

## 4. Para creadores

- Lanzar cuesta una transacción de red. No hay comisión de listado.
- El creador no recibe monedas. Para tener la moneda, compra al precio de venta como todos, dentro del mismo límite del 2.5%; con compras protegidas (plan 2) la billetera del creador se detiene en el 5%.
- El creador gana el 0.30% de cada operación con su moneda, y se le paga automáticamente en su billetera a medida que la moneda se negocia.
- Reglas de lanzamiento para la billetera del propio creador, impuestas por los contratos: no vende nada durante 30 días tras el lanzamiento; desde entonces se libera cada día el 3% de las monedas que compró (99% el día 63, todas el día 64); y no puede mover monedas a otra billetera hasta el día 64. Las reglas atan a una billetera. Un creador que compra con otras billeteras no queda frenado por ellas; el informe de los primeros 100 compradores en la página de cada moneda muestra las billeteras vinculadas al creador.

## 5. Redes y monedas de reserva

- **Redes.** Los contratos funcionan en cualquier red EVM: Ethereum, BNB Chain, Base, Arbitrum, Optimism, Polygon, Avalanche, Robinhood Chain y otras. Una moneda vive en la red en la que se lanzó.
- **Moneda de reserva.** Cada despliegue de la plataforma valora y respalda sus monedas en un solo token: una stablecoin en dólares (USDT o USDC) u otro token estándar, como una acción tokenizada. Con una acción tokenizada, el mínimo es un número de acciones, así que su valor en dólares se mueve con la acción.
- **Pagar con la moneda propia de la red.** Donde hay un enrutador de intercambio conectado, los compradores pueden pagar y cobrar en ETH o BNB. El pago se convierte al entrar y al salir; la reserva solo contiene el token de reserva.
- **Recibir en otra red.** En una plataforma respaldada por USDC, quien vende puede vender en la red de la moneda y recibir los dólares en otra red. La transferencia pasa por el puente de USDC de la propia Circle (CCTP), y la plataforma no guarda nada por el camino. Circle cobra su propia comisión del importe. No está disponible en una plataforma respaldada por USDT o por una acción tokenizada, ni en BNB Chain y Robinhood Chain, a las que el puente de Circle no da servicio.

## 6. Riesgos

Lee esta sección antes de usar la plataforma con algo de valor.

- **Sin auditoría.** Los contratos han superado sus propias pruebas, incluidas operaciones aleatorias y simulaciones de ataques. No han sido revisados por un auditor de seguridad independiente. Un error podría causar pérdida de fondos. Una revisión interna hecha por IA, con los métodos y las herramientas libres de las firmas de auditoría (Slither, fuzzing con estado, cargo-audit, listas de OWASP y de Solana), no encontró ningún problema crítico, alto o medio abierto; no es una auditoría externa (SECURITY-REVIEW.md, 3 de diciembre de 2026).
- **Sin rescate.** Nadie puede pausar ni arreglar un mercado en marcha. Esto protege la reserva de las personas y elimina la red de seguridad frente a errores.
- **Comisiones.** Comprar y vender al precio mínimo cuesta un 2.48% en total.
- **Riesgo de la prima.** El mínimo protege el precio mínimo. El dinero pagado por encima del mínimo no está protegido.
- **Riesgo del token de reserva.** Una stablecoin puede perder su paridad y su emisor puede congelar una dirección. Una acción tokenizada sigue a su acción y puede restringir quién puede tenerla. Los contratos no pueden defender contra nada de esto.
- **Riesgo de intercambio.** Pagar con la moneda propia de la red depende del enrutador y de su liquidez, y puede costar más que pagar con el token de reserva.
- **Riesgo del puente.** Una venta que se paga en otra red depende de que el puente de Circle entregue allí los dólares. Si Circle se retrasa o se detiene, la entrega espera. Los contratos no pueden acelerarla ni deshacer la venta.
- **Billeteras vinculadas.** El límite del 2.5% es por dirección.
- **Las monedas enviadas al mercado por transferencia simple**, en lugar de mediante una venta, se pierden para quien las envía.
- **El mínimo es un mecanismo.** Es el importe que el contrato pagará, en el token de reserva, por una moneda. No es una promesa de ganancia y no es un seguro.

## 7. PoEF: Prueba de Equidad Económica

PoEF es el protocolo de investigación de Landing Pad para mercados que se pueden comprobar. Tiene dos partes: un mercado por lotes cuyas reglas de liquidación están escritas en el contrato, y un conjunto de comprobaciones que cualquiera puede ejecutar sobre cada lote liquidado. Las monedas de Landing Pad todavía no se negocian a través de PoEF; funciona en sus propios mercados de prueba y su integración en Landing Pad está en desarrollo.

**Un solo precio por lote.** Las órdenes se reúnen durante una ventana fija (cinco minutos en el mercado de prueba de Sepolia), con su dinero o sus monedas en depósito. Al cerrarse la ventana, cualquiera puede enviar la liquidación; el contrato la vuelve a calcular a partir de las órdenes y rechaza todo lo que difiera. Todas las órdenes del lote se ejecutan a un único precio de compensación, el precio al que más monedas cambian de manos. Si un lado tiene más que el otro a ese precio, el lado corto se reparte en proporción al tamaño. Llegar primero no da un precio mejor, y un bot no tiene delante de quién ponerse. El contrato del mercado no tiene dueño, ni vía de actualización, ni función de administración, y guarda el hash del texto de sus reglas para poder compararlas con las publicadas.

**Ocho motores.** Cada lote liquidado lo comprueban ocho motores. Cada uno dice qué comprobó y qué no cubre.

| Motor | Qué comprueba |
|---|---|
| Fair Genesis | El contrato es la versión publicada, con los parámetros publicados y sin dueño, y empezó vacío |
| Fair Inclusion | Toda orden que el contrato aceptó está en el lote, y ninguna llegó fuera de la ventana |
| Fair Execution | El precio y cada ejecución son lo que dan las reglas públicas para las órdenes aceptadas |
| Fair Exit | Si no hay suficiente para todos los vendedores, cada uno recibe la misma parte y nadie vende por debajo de su límite |
| Solvency | Lo que tiene el mercado cubre todo lo que debe a órdenes no reclamadas, más las comisiones |
| Anti-Extraction | Dentro de un lote llegar primero no gana nada: un precio y las mismas ejecuciones en cualquier orden de llegada |
| Economic Integrity | Cada unidad que entra es igual a cada unidad que sale, hasta la última |
| Accountability | Un lote dejado caducar se demuestra con el propio estado del mercado y se paga con la fianza del operador |

En el mercado de prueba de Sepolia, el lote 8 pasó siete motores; Accountability no aplicaba, porque un lote liquidado no tiene nada que compensar. Fair Genesis y Solvency también se ejecutan sobre los mercados de las monedas de Landing Pad: suministro fijo, contratos de moneda y mercado que son copias de las plantillas publicadas, cada moneda fuera del mercado comprada en él, y el creador dentro del 5%.

**Registros que cualquiera puede recalcular.** Un lote liquidado se convierte en un registro: las órdenes, el precio, cada ejecución y los resultados de los motores, con una repetición independiente. Cuando el lote es final, su registro se guarda con el hash SHA-256 de su texto, y la lista de hashes se publica en el repositorio público cada seis horas. El navegador de un visitante puede descargar un registro, calcular su hash y compararlo; cambiar una sola unidad hace fallar la comprobación.

**Dónde funciona.**

- Ethereum Sepolia: mercado por lotes `0xC3fDE2dE316849cD1Acf5F07bbCC978f5589Cd8b`, hash de las reglas `0x40dd5e91…2c4477`.
- Solana devnet: programa por lotes `FLRUDiWr8DfhZEz9cfpSdqzupFRpV8EquxRQZq6TKwxB`, mercado `BKd5Fm52SezRKEPBeJVsRnDAXfx5VuNPW96uLhGRhaSt`, negociado desde la página de PoEF con Phantom. Una copia en JavaScript de las reglas de liquidación da las mismas ejecuciones que el motor de referencia en 400 de 400 casos de prueba.
- Otros mercados: cualquiera puede desplegar en Sepolia la versión publicada del mercado por lotes (`poef-market-0.2.json`: código de creación, ABI y constructor) con sus propios tokens y parámetros, y registrarla en `landingpad.fun/poef-api/v1/registrations`. Cualquier otro código se rechaza. Sus lotes se leen, se repiten y se registran del mismo modo. El registro no es un aval.
- Para desarrolladores: un cliente de solo lectura, `poef.js`, y una descripción OpenAPI en `landingpad.fun/poef-api/v1/openapi.json`.

**Límites.** PoEF cubre las órdenes que llegaron al contrato. Una orden bloqueada antes de llegar no deja rastro. Anti-Extraction habla de un lote, no de estrategias a lo largo de varios. Los contratos no están auditados y ningún registro se marca como VERIFIED; ese estado requiere una auditoría y una red real. Las reglas de liquidación son públicas en los contratos. El estudio de investigación, el laboratorio de simulación y el código del servicio son propietarios; no se permite copiarlos ni reutilizarlos sin permiso por escrito.

## 8. Estado

| Parte | Estado |
|---|---|
| Contratos EVM | Construidos y probados (95 pruebas de contratos) |
| Aplicación web y página de despliegue | Construidas y probadas (26 pruebas en navegador), en línea |
| Despliegue de prueba | En línea en la red de pruebas Sepolia, con dinero de prueba sin valor |
| Auditoría de seguridad independiente | No realizada |
| Despliegue en redes reales | No realizado. Pronto, después de la revisión de seguridad interna |
| Solana | Programa y página construidos y probados juntos. En línea en Solana devnet, una red de pruebas con dinero de prueba, y desplegado de forma que nunca se puede cambiar. No está en la red real |
| Vender en una red y recibir en otra (puente) | Construido y probado con sustitutos de los contratos de Circle. Aún no se ha ejecutado en el puente real de Circle |
| Reglas contra los ataques sándwich | Activas en las redes de prueba: regla del mismo bloque en Sepolia, espera de 10 slots en Solana devnet |
| Mercados por lotes PoEF | Activos en Sepolia y Solana devnet con tokens de prueba. Ocho motores, registros guardados, hashes publicados. Sin auditar |
| Negociación de monedas de Landing Pad con PoEF | En desarrollo |

Despliegue de prueba en Sepolia:

- Fábrica de la plataforma: `0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6` (plan 2), `0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19` (plan 3), `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac` (la más nueva, con la regla del mismo bloque)
- Solana devnet: `GA9iZ7pTKbZCb15WzjpmoBu45zGEPUxRWFJD3zAKSk5W` (plan 2), `DLADaheHNKzh8fnXX7893u8r6c3qAcByLqVEahbBJ4JZ` (plan 3), `9Ns5zaDEQDESF2r1ZkxGTxUkicviLHaQvToqnXQYzzww` (la más nueva: Token-2022 con la espera de 10 slots)
- Sitio: https://landingpad.fun/
- Código: https://github.com/w8nwzbf9h5-svg/jisr-launchpad

## 9. Aviso

Este documento describe un software. No es una oferta de ninguna moneda ni asesoramiento financiero. Las monedas lanzadas en Landing Pad las crean sus creadores, no la plataforma. Quien use la plataforma es responsable de sus propias decisiones.

Esta es una traducción. La versión en inglés es la de referencia; si hay alguna diferencia, vale el texto en inglés.
