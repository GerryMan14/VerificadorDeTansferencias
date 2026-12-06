# Cómo generar e instalar tu APK de ValidaSPEI ($0, sin instalar Android Studio)

Esta carpeta (**`ValidaSPEI_Android`**) contiene tu app nativa de Android completa, ya con:
- Tu app web **ValidaSPEI** incluida internamente (con **OCR local gratis** + **lector opcional con Gemini gratis**).
- Soporte nativo de **cámara, galería, PDFs y descargas** en Android.
- **Prellenado automático en Banxico CEP ($0):** al tocar **"🚀 Abrir Banxico prellenado"** abre la página oficial de Banxico con tus **6 campos ya llenados automáticamente** (sin copiar ni pegar nada), para que tú solo pongas el código de seguridad (captcha) y toques **"Consultar pago"** o **"Descargar CEP"**.

---

## Opción más fácil (100% gratis en la nube, sin instalar nada en tu PC)

1. Crea una cuenta gratuita en **[github.com](https://github.com/)** (si ya tienes, inicia sesión).
2. Crea un repositorio nuevo (puede ser **Privado**), por ejemplo llamado `ValidaSPEI-Android`.
3. Sube todo el contenido de esta carpeta **`ValidaSPEI_Android`** al repositorio *(incluyendo la carpeta oculta `.github/workflows/build-apk.yml` — si subes desde la web de GitHub o GitHub Desktop asegúrate de incluir `.github`)*.
4. Entra a la pestaña **Actions** de tu repositorio en GitHub:
   - Verás ejecutándose automáticamente **"Compilar ValidaSPEI Android APK"** (o haz clic en **"Run workflow"**).
   - Espera ~2 minutos hasta que aparezca la palomita verde ✅.
5. Entra al resultado de la compilación y, abajo en **Artifacts**, haz clic en **`ValidaSPEI-Android-APK`** para descargar el `.zip` con **`ValidaSPEI-Android.apk`**.
6. Pasa `ValidaSPEI-Android.apk` a tu celular Android (por WhatsApp, Drive o cable), tócalo para instalarlo *(acepta "Instalar apps desconocidas" la primera vez)* ¡y listo!

---

## Opción alternativa (si alguna vez instalas Android Studio en tu PC)

1. Abre **Android Studio** → **Open** → selecciona la carpeta `ValidaSPEI_Android`.
2. Espera a que termine de sincronizar Gradle.
3. Ve a **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
4. El archivo se generará en `app/build/outputs/apk/debug/app-debug.apk`.

---

## Si después actualizas la versión web

Solo haz doble clic en **`sincronizar_web.bat`** para copiar automáticamente los cambios desde `ValidaSPEI` a esta carpeta de Android antes de volver a compilar.
