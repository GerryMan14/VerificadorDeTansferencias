package com.validaspei.app

import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject

/**
 * Abre la página oficial y visible de Banxico CEP (https://www.banxico.org.mx/cep/)
 * y prellena únicamente los 6 campos de la transferencia (fecha, criterio, banco emisor,
 * banco receptor, cuenta beneficiaria y monto) para evitar copiar y pegar.
 *
 * El código de seguridad (CAPTCHA) y el botón Consultar/Descargar SIEMPRE los completa
 * manualmente el usuario en la vista oficial de Banxico.
 */
class BanxicoActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_TRANSFER_JSON = "extra_transfer_json"
        const val EXTRA_RESULT_STATUS = "extra_result_status"
        private const val BANXICO_CEP_URL = "https://www.banxico.org.mx/cep/"
    }

    private lateinit var webView: WebView
    private lateinit var tvBanner: TextView
    private lateinit var progressBar: ProgressBar
    private var transferJson: String = "{}"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_banxico)

        transferJson = intent.getStringExtra(EXTRA_TRANSFER_JSON) ?: "{}"

        webView = findViewById(R.id.banxicoWebView)
        tvBanner = findViewById(R.id.tvPrefillBanner)
        progressBar = findViewById(R.id.progressBar)

        findViewById<Button>(R.id.btnBack).setOnClickListener { finish() }
        findViewById<Button>(R.id.btnRefreshBanxico).setOnClickListener {
            tvBanner.text = "🔄 Refrescando portal oficial de Banxico CEP..."
            webView.loadUrl(BANXICO_CEP_URL)
        }

        findViewById<Button>(R.id.btnMarkPaid).setOnClickListener { finishWithStatus("liquidado") }
        findViewById<Button>(R.id.btnMarkPending).setOnClickListener { finishWithStatus("pendiente") }
        findViewById<Button>(R.id.btnMarkNotFound).setOnClickListener { finishWithStatus("no_encontrado") }

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            builtInZoomControls = true
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            cacheMode = WebSettings.LOAD_DEFAULT
        }

        webView.addJavascriptInterface(PrefillCallbackBridge(), "ValidaPrefillBridge")

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                progressBar.progress = newProgress
                progressBar.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (url != null && url.contains("banxico.org.mx/cep", ignoreCase = true)) {
                    injectTransferPrefill()
                }
            }
        }

        // Permitir descargar el CEP oficial (PDF o XML) directamente desde Banxico a Descargas
        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            try {
                val request = DownloadManager.Request(Uri.parse(url))
                val cookies = CookieManager.getInstance().getCookie(url)
                if (!cookies.isNullOrBlank()) {
                    request.addRequestHeader("Cookie", cookies)
                }
                request.addRequestHeader("User-Agent", userAgent)
                val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
                request.setTitle(fileName)
                request.setDescription("Descargando CEP oficial de Banxico")
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)

                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(request)
                Toast.makeText(this, "Descargando $fileName en Descargas...", Toast.LENGTH_LONG).show()
            } catch (e: Exception) {
                Toast.makeText(this, "No se pudo iniciar la descarga del CEP.", Toast.LENGTH_SHORT).show()
            }
        }

        webView.loadUrl(BANXICO_CEP_URL)
    }

    private fun finishWithStatus(status: String) {
        val data = Intent().putExtra(EXTRA_RESULT_STATUS, status)
        setResult(Activity.RESULT_OK, data)
        finish()
    }

    private fun injectTransferPrefill() {
        val quotedJson = JSONObject.quote(transferJson)
        val js = """
            (function() {
              try {
                var data = JSON.parse($quotedJson);
                function norm(s) {
                  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
                }
                function fireEvents(el) {
                  if (!el) return;
                  try {
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                    el.dispatchEvent(new Event('blur', { bubbles: true }));
                    if (window.jQuery) {
                      window.jQuery(el).trigger('change');
                    }
                  } catch (e) {}
                }
                function findField(selectors, labelHints) {
                  for (var i = 0; i < selectors.length; i++) {
                    var el = document.querySelector(selectors[i]);
                    if (el) return el;
                  }
                  var labels = document.querySelectorAll('label, td, th, span');
                  for (var j = 0; j < labels.length; j++) {
                    var txt = norm(labels[j].textContent);
                    for (var h = 0; h < labelHints.length; h++) {
                      if (txt.indexOf(norm(labelHints[h])) !== -1) {
                        var forId = labels[j].getAttribute && labels[j].getAttribute('for');
                        if (forId) {
                          var byFor = document.getElementById(forId);
                          if (byFor) return byFor;
                        }
                        var container = labels[j].closest('tr, .form-group, .row, div');
                        if (container) {
                          var ctrl = container.querySelector('input:not([type="hidden"]):not([type="button"]):not([type="submit"]), select');
                          if (ctrl) return ctrl;
                        }
                      }
                    }
                  }
                  return null;
                }
                function selectBankOption(sel, code, name) {
                  if (!sel || !sel.options || sel.options.length <= 1) return false;
                  var targetCode = String(code || '').trim();
                  var targetName = norm(name);
                  for (var i = 0; i < sel.options.length; i++) {
                    var opt = sel.options[i];
                    var v = String(opt.value || '').trim();
                    var t = norm(opt.text || opt.textContent);
                    if ((targetCode && v === targetCode) || (targetName && (t === targetName || t.indexOf(targetName) !== -1 || (t.length >= 4 && targetName.indexOf(t) !== -1)))) {
                      sel.selectedIndex = i;
                      sel.value = opt.value;
                      fireEvents(sel);
                      return true;
                    }
                  }
                  return false;
                }

                var attempts = 0;
                function runPass() {
                  attempts++;
                  var filled = 0;

                  // 1. Fecha (DD-MM-YYYY o YYYY-MM-DD según tipo de input)
                  var fechaEl = findField(['#input_fecha', 'input[name="fecha"]', 'input[id*="fecha" i]'], ['Fecha en la que']);
                  if (fechaEl && (data.fechaBanxico || data.fechaIso)) {
                    var valFecha = fechaEl.type === 'date' ? data.fechaIso : (data.fechaBanxico || data.fechaIso);
                    if (fechaEl.value !== valFecha) {
                      fechaEl.value = valFecha;
                      fireEvents(fechaEl);
                    }
                    filled++;
                  }

                  // 2. Tipo de criterio (Clave de rastreo = T, Referencia = R)
                  var tipoEl = findField(['#input_tipoCriterio', 'select[name="tipoCriterio"]', 'select[id*="tipoCriterio" i]', 'select[id*="criterio" i]'], ['Criterio de busqueda']);
                  if (tipoEl && tipoEl.tagName === 'SELECT') {
                    var want = data.tipoCriterio === 'R' ? 'R' : 'T';
                    var wantText = want === 'R' ? 'REFERENCIA' : 'RASTREO';
                    for (var k = 0; k < tipoEl.options.length; k++) {
                      var ov = String(tipoEl.options[k].value || '').toUpperCase();
                      var ot = norm(tipoEl.options[k].text);
                      if (ov === want || ot.indexOf(wantText) !== -1) {
                        if (tipoEl.selectedIndex !== k) {
                          tipoEl.selectedIndex = k;
                          tipoEl.value = tipoEl.options[k].value;
                          fireEvents(tipoEl);
                        }
                        break;
                      }
                    }
                  }

                  // 3. Clave de rastreo o Número de referencia
                  var critEl = findField(['#input_criterio', 'input[name="criterio"]', 'input[id*="criterio" i]'], ['Clave de rastreo', 'Numero de referencia']);
                  if (critEl && data.criterioValor) {
                    if (critEl.value !== data.criterioValor) {
                      critEl.value = data.criterioValor;
                      fireEvents(critEl);
                    }
                    filled++;
                  }

                  // 4. Institución emisora
                  var emisorEl = findField(['#input_emisor', 'select[name="emisor"]', 'select[id*="emisor" i]'], ['Institucion emisora']);
                  var emisorOk = selectBankOption(emisorEl, data.emisorCode, data.emisorName);
                  if (emisorOk) filled++;

                  // 5. Institución receptora
                  var receptorEl = findField(['#input_receptor', 'select[name="receptor"]', 'select[id*="receptor" i]'], ['Institucion receptora']);
                  var receptorOk = selectBankOption(receptorEl, data.receptorCode, data.receptorName);
                  if (receptorOk) filled++;

                  // 6. Cuenta beneficiaria
                  var cuentaEl = findField(['#input_cuenta', 'input[name="cuenta"]', 'input[id*="cuenta" i]'], ['Cuenta Beneficiaria']);
                  if (cuentaEl && data.cuenta) {
                    if (cuentaEl.value !== data.cuenta) {
                      cuentaEl.value = data.cuenta;
                      fireEvents(cuentaEl);
                    }
                    filled++;
                  }

                  // 7. Monto exacto
                  var montoEl = findField(['#input_monto', 'input[name="monto"]', 'input[id*="monto" i]'], ['Monto del pago']);
                  if (montoEl && data.monto) {
                    if (montoEl.value !== data.monto) {
                      montoEl.value = data.monto;
                      fireEvents(montoEl);
                    }
                    filled++;
                  }

                  if (window.ValidaPrefillBridge) {
                    window.ValidaPrefillBridge.onPrefillStatus(filled, 6);
                  }

                  // Reintentar si los catálogos de bancos aún cargaban por AJAX (máx ~5s)
                  if ((!emisorOk || !receptorOk) && attempts < 12) {
                    setTimeout(runPass, 450);
                  }
                }
                setTimeout(runPass, 350);
              } catch (err) {
                if (window.ValidaPrefillBridge) {
                  window.ValidaPrefillBridge.onPrefillStatus(0, 6);
                }
              }
            })();
        """.trimIndent()

        webView.evaluateJavascript(js, null)
    }

    inner class PrefillCallbackBridge {
        @JavascriptInterface
        fun onPrefillStatus(filledCount: Int, totalExpected: Int) {
            runOnUiThread {
                tvBanner.text = when {
                    filledCount >= 5 -> "✅ $filledCount/$totalExpected campos prellenados — escribe el captcha y toca Consultar"
                    filledCount >= 1 -> "⚠️ $filledCount/$totalExpected campos prellenados — verifica los faltantes y pon el captcha"
                    else -> "ℹ️ Portal de Banxico abierto — verifica tus datos y completa el captcha"
                }
            }
        }
    }
}
