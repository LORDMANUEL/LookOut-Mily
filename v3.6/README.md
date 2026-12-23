# LookOut-Mily 3.6.0

**Estado:** versión estable 3.6.0 publicada el 26 de octubre de 2026 en [GitHub Releases](https://github.com/LORDMANUEL/LookOut-Mily/releases/tag/v3.6.0), canal autohospedado sin firma ATN. El manifiesto público `updates.json` ya referencia esta versión.

- [Descargar XPI oficial](https://github.com/LORDMANUEL/LookOut-Mily/releases/download/v3.6.0/lookout-mily-3.6.0.xpi) (48 140 bytes).
- SHA-256: `9a98915aa502f0b1b9e0a73284b882c41d75981bbb0f0e3f5d4ae1959b7db860` ([SHA256SUMS.txt](https://github.com/LORDMANUEL/LookOut-Mily/releases/download/v3.6.0/SHA256SUMS.txt)).
- Verificación del 23 de diciembre de 2026: XPI idéntico byte a byte al reconstruir desde la etiqueta `v3.6.0` (`35ee78b29991d1d333a7ee9cdec8c14f6c69c4b7`) y desde `main`. Las pruebas fuera del cliente pasaron; la prueba de instalación y conversión en un perfil aislado de la laptop de pruebas sigue pendiente.

## Funciones
- Decodificación Outlook TNEF/winmail.dat para adjuntos MIME normales, cuerpo RTF/HTML, nombres Unicode y objetos MAPI admitidos.
- Arreglos de atributos vacíos, DATA antes de TITLE, atributo final corto, nombre alternativo unknown.dat y validación del encuadre TNEF completo.
- Mejor rendimiento: fragmentos acumulados y unidos una sola vez por archivo, evitando concatenaciones cuadráticas.
- Sin resultados parciales de atributos corruptos, checksum inválido o truncamiento.
- Si un correo está firmado/cifrado con S/MIME o OpenPGP, el complemento no lo reescribe ni borra. Un mensaje cifrado sin firma necesita igualmente la clave privada autorizada.
- La copia convertida conserva el original; crear copias está desactivado por defecto.
- Popup y opciones rediseñados, tema claro/oscuro, responsive, accesibilidad.
- Actualizaciones GitHub cada 12 horas, consulta manual, avisos sin duplicación, enlaces a Releases; nunca instala XPI silenciosamente.

## Compatibilidad
Manifest V2, Thunderbird **128 o posterior**. La invocación messages.getFull distingue 128 (decrypt) de 140+ (decodeContent/decodeHeaders). Se probaron mediante mocks 128 ESR, 140 ESR, 153 ESR y 158. Thunderbird 115 NO es objetivo de 3.6.0. La publicación registra una instalación previa confirmada por el mantenedor; la verificación independiente de instalación, conversión, descarga y migración en Thunderbird sigue pendiente.

## Arquitectura
- v3.6/scripts/build_xpi.py: genera XPI del código versionado sobre la base 3.5.10.
- v3.6/scripts/safety_overrides.py: parches precisos y auditables al decodificador, opciones y flujo de mensajes.
- v3.6/ui/, popup/, options/, updates/, manifest.json: fuentes de la interfaz y actualización.
- v3.6/tests/: TNEF sintético y corpus público real, S/MIME, preservación de mensaje, compatibilidad y notificaciones.
- .github/workflows/lookout-mily-v36.yml: compila, compara fuentes y XPI, ejecuta pruebas, linter oficial Thunderbird y publica artefacto unsigned-test.

## Reconstruir
En un clon del proyecto, ejecutar:
    python3 v3.6/scripts/build_xpi.py
    python3 v3.6/tests/validate_xpi.py
    python3 v3.6/scripts/build_xpi.py --verify

El XPI oficial se obtiene en GitHub Releases. La reconstrucción del 23 de diciembre coincidió exactamente con el archivo publicado. Resultados independientes: 11 categorías TNEF sintéticas, 12/12 muestras TNEF públicas (nombres y cantidades), cuatro perfiles de APIs simulados, ocho escenarios de conservación de mensajes, nueve grupos de actualización y pruebas S/MIME con claves desechables aprobados.

## QA pendiente en cliente
1. Instalar el XPI publicado en un perfil Thunderbird aislado, sin cuentas ni correo de producción.
2. Abrir mensajes `.eml` sintéticos con winmail.dat válido, truncado y checksum inválido; verificar nombres, contenido, integridad, conservación del original y ausencia de resultados parciales.
3. Probar migración 3.5.9 → 3.6.0 conservando preferencias y sin pérdida de datos, y verificar comportamiento al reiniciar.
4. Mantener el `update_url` y el ID del complemento en el canal autohospedado. La revisión ATN es un proceso separado y opcional; una variante para su catálogo requiere respetar las restricciones de ese canal.

Importante: los avisos de GitHub no sustituyen el mecanismo nativo de instalación y firma de Thunderbird. Los complementos listados en ATN no deben forzar update_url autohospedada.
