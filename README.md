<div align="center">
  <img src="docs/assets/logo-64.png" alt="Logo LookOut-Mily" width="76">
  <h1>LookOut-Mily 3.7 · Aurora</h1>
  <p><strong>De winmail.dat a tus documentos, sin alterar el correo original.</strong></p>
  <a href="https://lordmanuel.github.io/LookOut-Mily/"><img alt="Web" src="https://img.shields.io/badge/Web-LookOut--Mily-3157d8?style=for-the-badge"></a>
  <img alt="Edición ATN: 83 checks sin hallazgos" src="https://img.shields.io/badge/ATN%20linter-83%20checks-008477?style=for-the-badge">
  <img alt="Thunderbird 162 verificado" src="https://img.shields.io/badge/Thunderbird-162%20QA-f4d58b?style=for-the-badge">
</div>

## Descargas 3.7.0

| Edición | Uso | Enlace |
|---|---|---|
| GitHub | Instalación manual, canal autohospedado | [Descargar XPI](https://raw.githubusercontent.com/LORDMANUEL/LookOut-Mily/main/lookout-mily-3.7.0.xpi) |
| ATN | Candidata para revisión de Thunderbird Add-ons, sin actualización externa | [Descargar XPI ATN](https://raw.githubusercontent.com/LORDMANUEL/LookOut-Mily/main/lookout-mily-3.7.0-atn.xpi) |
| Integridad | Comparar SHA-256 antes de instalar | [SHA256SUMS-3.7.0.txt](SHA256SUMS-3.7.0.txt) |

**Distribución gradual:** la 3.7.0 está disponible para instalación manual; el canal automático conserva la 3.6.0 hasta completar el piloto. La edición ATN aprobó el linter, pero no implica aprobación ni publicación en el catálogo. Usa [GitHub Releases](https://github.com/LORDMANUEL/LookOut-Mily/releases) para consultar las versiones.

## Experiencia Aurora

- Zafiro, menta, blanco y dorado; modo oscuro adaptable y botón de guardado visible.
- Convierte automáticamente **al abrir el mensaje** si se habilita crear copia. No escanea todas las bandejas.
- TNEF corrupto: recupera grupos íntegros anteriores al primer daño verificado; no reinterpreta datos corruptos. Crea una copia **[TNEF parcial]** con los archivos recuperados y el winmail.dat original; si no recupera ninguno, crea **[TNEF no convertido]**.
- El texto del mensaje nunca recibe avisos añadidos. El diagnóstico aparece en una notificación discreta opcional y en el panel.
- Original intacto, con control de duplicados incluso al abrir el mismo correo en dos pestañas; sin permiso de eliminación de mensajes.
- Mensajes firmados o cifrados quedan protegidos y no se reescriben. El cifrado requiere su clave legítima.

### Capturas reales de Thunderbird 162 · Windows 11

<p align="center"><img src="docs/screenshots/v3.7/01-configuracion.png" alt="LookOut-Mily 3.7 Aurora, opciones y configuración guardada" width="830"></p>
<p align="center"><img src="docs/screenshots/v3.7/02-correo-parcial.png" alt="Copia parcial con texto original, winmail.dat y dos archivos recuperados" width="830"></p>
<p align="center"><img src="docs/screenshots/v3.7/03-conversion-completa.png" alt="Cuatro originales y cuatro copias; adjuntos válidos incluidos archivos vacíos" width="830"></p>

## Uso diario

1. Instala el XPI elegido desde Complementos y temas → engranaje → Instalar complemento desde archivo. Reinicia Thunderbird si es necesario.
2. En opciones, activa **Convertir al abrir el correo** y **Crear una copia convertida (conservar original)**; pulsa Guardar configuración.
3. Abre un correo con winmail.dat. Thunderbird presenta la copia con adjuntos normales directamente; consulta el asunto si es parcial o no convertido.
4. Si quieres, activa notificaciones o guarda archivos manualmente desde el panel. El original nunca se elimina.
5. Usa una copia de seguridad y prueba primero en un perfil de laboratorio antes de instalar en todas las PC.

## Verificación 3.7.0 · 23/12/2026

| Control | Resultado |
|---|---|
| Thunderbird 162.0 real, perfil offline Windows | 4 originales + 4 copias; 1 completa, 2 parciales, 1 no convertible |
| Integridad | Cuerpo de cada copia idéntico en el caso de texto plano; SHA-256 de adjuntos coincidente |
| Corpus TNEF | 12/12 muestras públicas y regresiones sintéticas |
| Duplicación | Regresión concurrente y reapertura aprobadas |
| Linter ATN oficial | 83 comprobaciones, 0 errores, 0 holds, 0 advertencias |
| Compilación | Reproducible con Python 3; dos canales separados |

[Manual técnico y pruebas](v3.7/README.md) · [Evidencia del linter](v3.7/ATN-lint-summary.json) · [Historial de cambios](CHANGELOG.md)

Los correos y personas de las capturas son ficticios; no se usaron cuentas reales. La instalación masiva y revisión ATN no se certifican con estas pruebas.

---

## Historial de la versión 3.6.0


[![LookOut-Mily 3.6.0](https://img.shields.io/badge/LookOut--Mily-3.6.0-13ad9c?style=for-the-badge)](https://github.com/LORDMANUEL/LookOut-Mily/releases/tag/v3.6.0)
[![Website](https://img.shields.io/badge/Website-GitHub_Pages-236393?style=for-the-badge)](https://lordmanuel.github.io/LookOut-Mily/)
[![Thunderbird](https://img.shields.io/badge/Thunderbird-128%2B-3c74c5?style=for-the-badge)](https://www.thunderbird.net/)

**LookOut-Mily 3.6.0** ayuda a recuperar documentos, hojas de cálculo, imágenes y otros adjuntos enviados desde Microsoft Outlook en un contenedor **`winmail.dat` / TNEF**, para trabajar con ellos directamente en Mozilla Thunderbird.

## Versión pública 3.6.0

| Canal | Versión | Estado |
| --- | --- | --- |
| [GitHub Releases: 3.6.0](https://github.com/LORDMANUEL/LookOut-Mily/releases/tag/v3.6.0) | **3.6.0** | **Versión pública autohospedada en GitHub**, compatible con Thunderbird 128+ |
| [Manifiesto de actualizaciones](./updates.json) | **3.6.0** | Se actualiza después de publicar y verificar el XPI de GitHub |

**[Descargar XPI 3.6.0](https://github.com/LORDMANUEL/LookOut-Mily/releases/download/v3.6.0/lookout-mily-3.6.0.xpi)** · **[Ver nueva web con explicación y guía](https://lordmanuel.github.io/LookOut-Mily/)**

La 3.6.0 es la **versión pública de GitHub**, aprobada para distribución por el mantenedor y probada mediante una batería automatizada. La instalación en Thunderbird ya fue confirmada. La validación seguirá ampliándose con correos reales y pruebas de migración; la revisión en el catálogo ATN es independiente y no acepta la variante con update_url externo. Thunderbird no exige firma ATN para instalar el XPI.

## Verificación independiente · 23/12/2026

| Evidencia | Resultado |
|---|---|
| XPI oficial y compilación independiente | ✅ Idénticos, 48 140 bytes |
| SHA-256 | `9a98915aa502f0b1b9e0a73284b882c41d75981bbb0f0e3f5d4ae1959b7db860` |
| Corpus público TNEF | ✅ 12/12 nombres y conteos |
| Fixtures sintéticos, preservación, S/MIME y actualización | ✅ Pruebas aprobadas |
| Thunderbird real en laptop HW | ⏳ Prueba de instalación, extracción, reinicio y migración pendiente |

La versión 3.6.0 no se recompiló ni reetiquetó durante esta auditoría: el XPI publicado ya coincidía byte por byte. Para QA, utilizar un perfil aislado, correos sintéticos y verificar que el original nunca se modifica. Las capturas reales de esa instalación se incorporarán después de la prueba en HW.

## Qué mejora la versión 3.6

- **Nueva interfaz:** panel de adjuntos y opciones más simples, tema claro/oscuro y diseño adaptable.
- **Motor TNEF optimizado:** compatibilidad mejorada con adjuntos múltiples, nombres Unicode, objetos MAPI, atributos vacíos y el caso en que los datos llegan antes del nombre.
- **Seguridad:** valida el contenedor, checksums y truncamientos; no da por correcta una extracción parcial.
- **Correo original conservado:** la creación de una copia MIME es opcional y no elimina el mensaje original.
- **Cifrado protegido:** no reescribe mensajes S/MIME ni OpenPGP cifrados o firmados. Un correo cifrado, incluso sin firma digital, necesita la clave privada autorizada.
- **Actualizaciones desde GitHub:** consulta nuevas versiones compatibles y avisa sin instalarlas silenciosamente.
- **Registros locales:** diagnóstico exportable para soporte.

## Cómo funciona

1. Abre en Thunderbird un mensaje que contenga un adjunto `winmail.dat`.
2. Abre el panel de LookOut-Mily y revisa los archivos extraídos.
3. Guarda los adjuntos individualmente o en conjunto.
4. Opcionalmente, crea una copia MIME con adjuntos convencionales: **el mensaje original permanece intacto**.

No se procesan de forma masiva todos los correos de la cuenta.

## Pruebas y compatibilidad

| Comprobación | Resultado de la 3.6.0 |
| --- | --- |
| 12 muestras públicas reales de TNEF | **12/12**, nombres y cantidades de adjuntos esperados |
| Categorías de pruebas TNEF sintéticas | **11**, incluidos datos binarios y archivos vacíos |
| Protección de mensajes originales | **8** escenarios automatizados |
| Linter oficial de Thunderbird | **0 errores inesperados y 0 advertencias; excepción explícita para update_url externo, que ATN no permite listar** |
| Compatibilidad de APIs | **Simulada** para Thunderbird 128, 140, 153 y 158 |
| Instalación/migración 3.5.9 → 3.6.0 en Thunderbird | Validación de migración ampliada pendiente |
| Firma oficial ATN | Opcional para figurar en el catálogo ATN |

La compatibilidad declarada es **Thunderbird 128 o superior** mediante MailExtensions / Manifest V2. No se anuncia compatibilidad de la versión 3.6 con Thunderbird 115.

## Cómo probarla

Descarga el [XPI 3.6.0 público de GitHub Releases](https://github.com/LORDMANUEL/LookOut-Mily/releases/download/v3.6.0/lookout-mily-3.6.0.xpi). Para validarlo en un perfil de Thunderbird:

1. Haz una copia de seguridad del perfil y abre **Complementos y temas**.
2. Abre el menú del engranaje y selecciona **Instalar complemento desde archivo**.
3. Selecciona el XPI. Thunderbird admite extensiones autohospedadas sin firma obligatoria de ATN; no se necesitan modificaciones de seguridad.
4. Abre un correo de prueba con `winmail.dat`, comprueba la extracción y la descarga.
5. Verifica que el mensaje original permanezca intacto, sin duplicaciones.

## Seguridad, privacidad y límites

**TNEF no equivale a cifrado criptográfico.** La extensión recupera archivos de un formato de encapsulado, no intenta eludir el cifrado S/MIME/OpenPGP. Los avisos de GitHub consultan metadatos públicos de versión, no el cuerpo de tus mensajes ni sus adjuntos.

Las pruebas automáticas no garantizan compatibilidad universal con todos los correos de Outlook. Para despliegues amplios, continúa validando con mensajes Outlook reales y prueba una actualización controlada. La firma ATN no es un requisito de instalación de Thunderbird.

## Código, documentación y soporte

- [Sitio oficial con instrucciones, funcionalidades y preguntas frecuentes](https://lordmanuel.github.io/LookOut-Mily/)
- [Versión pública 3.6.0](https://github.com/LORDMANUEL/LookOut-Mily/releases/tag/v3.6.0)
- [Rama de desarrollo 3.6, código y pruebas](https://github.com/LORDMANUEL/LookOut-Mily/tree/feature/lookout-mily-v3.6)
- [Informe técnico de QA](https://github.com/LORDMANUEL/LookOut-Mily/blob/feature/lookout-mily-v3.6/v3.6/QA_REPORT_2026-10-26.md)
- [Seguimiento de pruebas y futuras mejoras](https://github.com/LORDMANUEL/LookOut-Mily/issues/5)
- [Reporte de problemas](https://github.com/LORDMANUEL/LookOut-Mily/issues)
- [Thunderbird Add-ons](https://addons.thunderbird.net/es/thunderbird/addon/lookout-mily/) — consultar las versiones distribuidas mediante el catálogo ATN; la edición de GitHub es independiente.

## Créditos y licencia

Basado en LookOut v1.2.15 por **Aron Rubin**. Continuación, adaptación y mantenimiento: **Luis Manuel Fajardo Rivera**. Consulta la licencia del repositorio y el archivo `NOTICE` antes de redistribuirlo.
