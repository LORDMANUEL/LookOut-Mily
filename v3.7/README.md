# LookOut-Mily 3.7.0 · Aurora

## Build reproducible

Origen: XPI oficial 3.6.0 (SHA-256 9a98915aa502f0b1b9e0a73284b882c41d75981bbb0f0e3f5d4ae1959b7db860), fuente completa extraída y mantenida en `extension/`. Las licencias y atribuciones originales se conservan. No se incluyen correos reales.

```bash
python3 v3.7/build_xpi.py
python3 v3.7/build_xpi.py --channel atn
sha256sum lookout-mily-3.7.0*.xpi
node v3.7/tests/test_tnef_fixtures.js
node v3.7/tests/test_mixed_integrity.js
node v3.7/tests/test_partial_copy.js
node v3.7/tests/test_duplicate_display.js
node v3.7/tests/test_safe_replace.js
node v3.7/tests/test_thunderbird_compat.js
node v3.7/tests/test_updates.js
```

La variante ATN excluye el actualizador GitHub, su permiso de host y el permiso de alarmas. La distribución GitHub conserva su canal autohospedado. ATN no está publicada: la revisión humana es independiente.

## Diseño y seguridad

- `tnef_decoder.js`: valida límite de tamaño, estructura y checksum de cada atributo, incluidos los vacíos. Recupera exclusivamente grupos anteriores completos al primer daño; no resincroniza bytes arbitrarios.
- `background.js`: evalúa MIME protegido antes de copiar; importa mediante API Thunderbird. Copia parcial identificada por asunto y cabecera, conserva winmail.dat y adjuntos convencionales. No añade diagnóstico al contenido. Registra bloqueo por huella y serializa registro de conversiones.
- `popup/`, `options/`, `ui/`: interfaz Aurora, indicador de guardado y diagnóstico discreto. Descarga y notificaciones opcionales.
- `build_xpi.py`: ZIP determinista.

## QA real y límites

Thunderbird 162.0 Windows, perfil aislado offline. Cuatro correos sintéticos: válido, checksum corrupto, truncado, no recuperable. Exactamente cuatro originales + cuatro copias. En cada copia de prueba el texto coincide con el original; los SHA-256 de archivos recuperados y contenedores conservados coinciden. Prueba concurrente de doble pestaña y reapertura aprobada. Los cuatro casos no usaron correo real. Linter oficial schema 162.0.1 ATN: 83 checks, cero hallazgos.

La conversión completa respeta el cuerpo MIME existente cuando la API lo permite; el fallback conserva el texto/HTML en una reconstrucción MIME, no garantiza identidad de todos los metadatos o formato complejo. No se reescriben mensajes protegidos. Recuperación parcial conservadora: puede haber datos posteriores al primer error que no se recuperan. El original queda disponible. La instalación en otras versiones y despliegue corporativo requieren piloto.

Capturas reales: `docs/screenshots/v3.7/`. Pruebas sintéticas en `tests/` y corpus público descargado por CI (no redistribuido en el repositorio).
