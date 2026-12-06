package com.validaspei.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.concurrent.thread

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraPhotoUri: Uri? = null
    private var pendingCaptureAfterPermission = false

    private val cameraPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted && pendingCaptureAfterPermission) {
                pendingCaptureAfterPermission = false
                launchCameraCapture()
            } else {
                pendingCaptureAfterPermission = false
                cancelPendingFileChooser()
                Toast.makeText(
                    this,
                    "Permiso de cámara requerido para tomar foto del comprobante.",
                    Toast.LENGTH_LONG
                ).show()
            }
        }

    private val cameraCaptureLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = filePathCallback
            filePathCallback = null
            if (result.resultCode == Activity.RESULT_OK && pendingCameraPhotoUri != null) {
                callback?.onReceiveValue(arrayOf(pendingCameraPhotoUri!!))
            } else {
                callback?.onReceiveValue(null)
            }
            pendingCameraPhotoUri = null
        }

    private val filePickerLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = filePathCallback
            filePathCallback = null
            if (result.resultCode == Activity.RESULT_OK && result.data != null) {
                val data = result.data!!
                val uri = data.data
                if (uri != null) {
                    callback?.onReceiveValue(arrayOf(uri))
                } else {
                    val clip = data.clipData
                    if (clip != null && clip.itemCount > 0) {
                        val uris = Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
                        callback?.onReceiveValue(uris)
                    } else {
                        callback?.onReceiveValue(null)
                    }
                }
            } else {
                callback?.onReceiveValue(null)
            }
        }

    private val banxicoLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == Activity.RESULT_OK && result.data != null) {
                val status = result.data!!.getStringExtra(BanxicoActivity.EXTRA_RESULT_STATUS)
                if (!status.isNullOrBlank()) {
                    val safe = status.replace(Regex("[^a-z_]"), "")
                    webView.post {
                        webView.evaluateJavascript(
                            "window.onAndroidBanxicoStatus && window.onAndroidBanxicoStatus('$safe');",
                            null
                        )
                    }
                }
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.mainWebView)

        val defaultAssetsHandler = WebViewAssetLoader.AssetsPathHandler(this)
        val rawAwareAssetsHandler = WebViewAssetLoader.PathHandler { path ->
            if (path.endsWith(".gz", ignoreCase = true)) {
                // Servir .traineddata.gz en crudo (sin que AndroidX lo descomprima antes de Tesseract.js)
                try {
                    val stream = assets.open(path)
                    WebResourceResponse("application/octet-stream", null, stream).apply {
                        responseHeaders = mapOf(
                            "Access-Control-Allow-Origin" to "*",
                            "Cache-Control" to "public, max-age=31536000"
                        )
                    }
                } catch (_: Exception) {
                    null
                }
            } else {
                val res = defaultAssetsHandler.handle(path)
                if (res != null) {
                    val headers = HashMap<String, String>(res.responseHeaders ?: emptyMap())
                    headers["Access-Control-Allow-Origin"] = "*"
                    res.responseHeaders = headers
                }
                res
            }
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", rawAwareAssetsHandler)
            .build()

        // Blindaje extra: si algún Service Worker previo intercepta peticiones a appassets,
        // redirigirlas también a nuestro assetLoader local (evita que spa.traineddata.gz se trabe en 22%)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE)) {
            try {
                ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(
                    object : ServiceWorkerClientCompat() {
                        override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? {
                            return assetLoader.shouldInterceptRequest(request.url)
                        }
                    }
                )
            } catch (_: Exception) {
            }
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        }

        webView.addJavascriptInterface(AndroidBanxicoBridge(), "AndroidBanxico")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val url = request.url
                if (url.host == "appassets.androidplatform.net") {
                    return false
                }
                // Abrir enlaces externos (ej. aistudio.google.com) en el navegador del teléfono
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                    true
                } catch (_: Exception) {
                    false
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                cancelPendingFileChooser()
                this@MainActivity.filePathCallback = filePathCallback

                val isCapture = fileChooserParams?.isCaptureEnabled == true
                val acceptTypes = fileChooserParams?.acceptTypes?.filter { it.isNotBlank() } ?: emptyList()

                if (isCapture) {
                    val hasCam = ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.CAMERA
                    ) == PackageManager.PERMISSION_GRANTED
                    if (hasCam) {
                        launchCameraCapture()
                    } else {
                        pendingCaptureAfterPermission = true
                        cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                    }
                    return true
                }

                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    when {
                        acceptTypes.any { it.contains("pdf", ignoreCase = true) } -> {
                            type = "application/pdf"
                        }
                        acceptTypes.any { it.contains("image", ignoreCase = true) } -> {
                            type = "image/*"
                        }
                        acceptTypes.any { it.contains("xml", ignoreCase = true) } -> {
                            type = "*/*"
                            putExtra(
                                Intent.EXTRA_MIME_TYPES,
                                arrayOf("text/xml", "application/xml", "application/octet-stream", "*/*")
                            )
                        }
                        acceptTypes.any { it.contains("json", ignoreCase = true) } -> {
                            type = "*/*"
                            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain", "*/*"))
                        }
                        else -> {
                            type = "*/*"
                        }
                    }
                }

                return try {
                    filePickerLauncher.launch(Intent.createChooser(intent, "Seleccionar archivo"))
                    true
                } catch (_: Exception) {
                    cancelPendingFileChooser()
                    false
                }
            }
        }

        // Soporte para descargas (PDF resumen / XML / Respaldo JSON)
        webView.setDownloadListener { url, _, contentDisposition, mimeType, _ ->
            if (url.startsWith("blob:")) {
                val safeName = guessFileName(contentDisposition, mimeType)
                val js = """
                    (function(){
                      fetch('$url').then(function(r){ return r.blob(); }).then(function(b){
                        var rd = new FileReader();
                        rd.onloadend = function(){
                          var b64 = String(rd.result || '').split(',')[1] || '';
                          window.AndroidBanxico.saveBase64File(b64, '$safeName');
                        };
                        rd.readAsDataURL(b);
                      });
                    })();
                """.trimIndent()
                webView.evaluateJavascript(js, null)
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
    }

    private fun launchCameraCapture() {
        try {
            val photoDir = File(cacheDir, "photos").apply { mkdirs() }
            val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
            val photoFile = File(photoDir, "SPEI_$stamp.jpg")
            val photoUri = FileProvider.getUriForFile(
                this,
                "$packageName.fileprovider",
                photoFile
            )
            pendingCameraPhotoUri = photoUri
            val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, photoUri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            cameraCaptureLauncher.launch(intent)
        } catch (e: Exception) {
            cancelPendingFileChooser()
            Toast.makeText(this, "No se pudo abrir la cámara.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun cancelPendingFileChooser() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
    }

    private fun guessFileName(contentDisposition: String?, mimeType: String?): String {
        val ext = when {
            mimeType?.contains("pdf", true) == true -> "pdf"
            mimeType?.contains("xml", true) == true -> "xml"
            mimeType?.contains("json", true) == true -> "json"
            else -> "bin"
        }
        val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        return "ValidaSPEI_$stamp.$ext"
    }

    inner class AndroidBanxicoBridge {
        @JavascriptInterface
        fun openPrefilledBanxico(jsonData: String) {
            runOnUiThread {
                val intent = Intent(this@MainActivity, BanxicoActivity::class.java).apply {
                    putExtra(BanxicoActivity.EXTRA_TRANSFER_JSON, jsonData)
                }
                banxicoLauncher.launch(intent)
            }
        }

        @JavascriptInterface
        fun saveBase64File(base64Data: String, fileName: String) {
            runOnUiThread {
                try {
                    val bytes = android.util.Base64.decode(base64Data, android.util.Base64.DEFAULT)
                    val safeName = fileName.replace(Regex("[^A-Za-z0-9._-]"), "_")
                    val mime = when {
                        safeName.endsWith(".pdf", true) -> "application/pdf"
                        safeName.endsWith(".xml", true) -> "application/xml"
                        safeName.endsWith(".json", true) -> "application/json"
                        else -> "application/octet-stream"
                    }

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        val values = ContentValues().apply {
                            put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                            put(MediaStore.Downloads.MIME_TYPE, mime)
                            put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                        }
                        val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                            ?: throw IllegalStateException("No se pudo crear el archivo en Descargas.")
                        contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                    } else {
                        @Suppress("DEPRECATION")
                        val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                        val target = File(downloads, safeName)
                        target.writeBytes(bytes)
                    }

                    Toast.makeText(
                        this@MainActivity,
                        "Guardado en Descargas: $safeName ✓",
                        Toast.LENGTH_LONG
                    ).show()
                } catch (e: Exception) {
                    Toast.makeText(
                        this@MainActivity,
                        "No se pudo guardar el archivo en Descargas.",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }

        /**
         * Ejecuta peticiones HTTPS oficiales a Google Gemini API / Vertex AI Express
         * desde código nativo (sin bloqueos CORS para claves AQ. y AIza.).
         */
        @JavascriptInterface
        fun googleApiRequest(
            reqId: String,
            method: String,
            url: String,
            apiKey: String,
            bodyJson: String
        ) {
            thread(start = true) {
                val result = JSONObject()
                try {
                    val parsed = URL(url)
                    val host = parsed.host.lowercase(Locale.US)
                    if (parsed.protocol != "https" ||
                        (host != "generativelanguage.googleapis.com" && host != "aiplatform.googleapis.com")
                    ) {
                        result.put("ok", false)
                        result.put("status", 0)
                        result.put("error", "Destino no permitido.")
                        deliverGoogleApiResult(reqId, result)
                        return@thread
                    }

                    val conn = (parsed.openConnection() as HttpURLConnection).apply {
                        requestMethod = if (method.equals("GET", true)) "GET" else "POST"
                        connectTimeout = 15000
                        readTimeout = 25000
                        setRequestProperty("x-goog-api-key", apiKey.replace(Regex("\\s+"), ""))
                        setRequestProperty("Accept", "application/json")
                        if (requestMethod == "POST") {
                            setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                            doOutput = true
                        }
                    }

                    if (conn.requestMethod == "POST" && bodyJson.isNotEmpty()) {
                        conn.outputStream.use { os ->
                            os.write(bodyJson.toByteArray(Charsets.UTF_8))
                            os.flush()
                        }
                    }

                    val code = conn.responseCode
                    val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                    val responseText = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                    conn.disconnect()

                    result.put("ok", code in 200..299)
                    result.put("status", code)
                    result.put("body", responseText)
                } catch (e: Exception) {
                    result.put("ok", false)
                    result.put("status", 0)
                    result.put("error", e.message ?: "Error de conexión con Google Gemini.")
                }
                deliverGoogleApiResult(reqId, result)
            }
        }
    }

    private fun deliverGoogleApiResult(reqId: String, payload: JSONObject) {
        val safeId = reqId.replace(Regex("[^A-Za-z0-9_-]"), "")
        val b64 = android.util.Base64.encodeToString(
            payload.toString().toByteArray(Charsets.UTF_8),
            android.util.Base64.NO_WRAP
        )
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__onAndroidGoogleApiResult && window.__onAndroidGoogleApiResult('$safeId', '$b64', true);",
                null
            )
        }
    }
}
