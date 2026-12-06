/**
 * Lector opcional con Google Gemini Vision (Google AI Studio / Vertex AI Express).
 * - Soporta claves `AIza...` (Google AI Studio) y claves nuevas `AQ.Ab8R...` (Vertex AI Express / Auth Keys).
 * - Usa `fetch()` directo con el encabezado oficial `x-goog-api-key` (CORS soportado por ambos endpoints de Google, HTTP/3 rápido).
 * - Limpia espacios/saltos de línea al pegar claves largas y usa timeout de 30s.
 */
(function (global) {
  'use strict';

  const AI_STUDIO_BASE = 'https://generativelanguage.googleapis.com/v1beta';
  const VERTEX_EXPRESS_BASE = 'https://aiplatform.googleapis.com/v1/publishers/google/models';

  const AI_STUDIO_FALLBACK_MODELS = [
    'gemini-flash-latest',
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-flash-lite-latest'
  ];

  const VERTEX_FALLBACK_MODELS = [
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.0-flash-lite'
  ];

  let cachedConfig = null; // { key, provider: 'ai_studio' | 'vertex_express', model }
  const pendingNativeReqs = new Map();
  let nativeReqCounter = 1;

  function decodeBase64Utf8(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8').decode(bytes);
    }
    return bin;
  }

  // Callback de respaldo si alguna vez se usa el puente nativo Android
  global.__onAndroidGoogleApiResult = function (reqId, payloadStr, isBase64) {
    const entry = pendingNativeReqs.get(String(reqId));
    if (!entry) return;
    pendingNativeReqs.delete(String(reqId));
    clearTimeout(entry.timer);
    try {
      const raw = isBase64 ? decodeBase64Utf8(payloadStr) : payloadStr;
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      entry.resolve(parsed);
    } catch (e) {
      entry.reject(new Error('Respuesta inválida del puente nativo Android.'));
    }
  };

  function hasNativeGoogleBridge() {
    return Boolean(
      global.AndroidBanxico && typeof global.AndroidBanxico.googleApiRequest === 'function'
    );
  }

  function cleanApiKey(rawKey) {
    return String(rawKey || '').replace(/\s+/g, '').trim();
  }

  async function requestViaNativeBridge(method, url, apiKey, bodyStr, timeoutMs) {
    return new Promise((resolve, reject) => {
      const reqId = `g_${Date.now()}_${nativeReqCounter++}`;
      const secs = Math.round(timeoutMs / 1000);
      const timer = setTimeout(() => {
        pendingNativeReqs.delete(reqId);
        reject(new Error(`Tiempo de espera agotado (${secs}s) al conectar con Google Gemini.`));
      }, timeoutMs);

      pendingNativeReqs.set(reqId, {
        timer,
        resolve: (res) => {
          if (res && res.error && !res.status) {
            reject(new Error(res.error));
            return;
          }
          let json = {};
          try {
            json = res && res.body ? JSON.parse(res.body) : {};
          } catch (_) {}
          resolve({
            ok: Boolean(res && res.ok),
            status: (res && res.status) || 0,
            json,
            rawBody: (res && res.body) || ''
          });
        },
        reject
      });

      try {
        global.AndroidBanxico.googleApiRequest(reqId, method, url, apiKey, bodyStr);
      } catch (err) {
        clearTimeout(timer);
        pendingNativeReqs.delete(reqId);
        reject(err);
      }
    });
  }

  async function requestGoogleApi(method, url, apiKey, bodyObj, timeoutMs = 30000) {
    const cleanKey = cleanApiKey(apiKey);
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const secs = Math.round(timeoutMs / 1000);

    // 1. Usar siempre fetch() directo primero (HTTP/3 rápido en Chrome/WebView; Google soporta CORS + x-goog-api-key en ambos endpoints)
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => {
      if (controller) controller.abort();
    }, timeoutMs);

    try {
      const headers = { 'x-goog-api-key': cleanKey };
      const opts = {
        method,
        headers,
        signal: controller ? controller.signal : undefined
      };
      if (method === 'POST') {
        headers['Content-Type'] = 'application/json';
        opts.body = bodyStr;
      }
      const resp = await fetch(url, opts);
      const rawBody = await resp.text();
      let json = {};
      try {
        json = rawBody ? JSON.parse(rawBody) : {};
      } catch (_) {}
      return { ok: resp.ok, status: resp.status, json, rawBody };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error(`Tiempo de espera agotado (${secs}s) al conectar con Google Gemini. Revisa tu conexión.`);
      }
      // Si por alguna política del dispositivo fetch() falló con error de red/CORS y estamos en APK, intentar respaldo nativo
      if (hasNativeGoogleBridge()) {
        return requestViaNativeBridge(method, url, cleanKey, bodyStr, timeoutMs);
      }
      const netErr = new Error(err && err.message ? err.message : 'Error de red al conectar con Google Gemini.');
      netErr.isNetworkOrCors = true;
      throw netErr;
    } finally {
      clearTimeout(timer);
    }
  }

  function scoreFlashModel(modelName) {
    const n = String(modelName || '').toLowerCase();
    if (/(embedding|imagen|veo|tts|audio|live|aqa|robotics|computer-use|learnlm)/.test(n)) return -100;
    if (!n.includes('gemini')) return -50;
    if (n === 'gemini-flash-latest') return 120;
    if (n.includes('flash') && !n.includes('lite') && !n.includes('exp') && !n.includes('thinking')) {
      const verMatch = n.match(/gemini-(\d+(?:\.\d+)?)/);
      const ver = verMatch ? parseFloat(verMatch[1]) : 2.0;
      return 90 + ver * 5;
    }
    if (n.includes('flash-lite') && !n.includes('exp')) return 80;
    if (n.includes('flash')) return 70;
    if (n.includes('pro') && !n.includes('exp')) return 40;
    return 10;
  }

  function extractApiError(res) {
    if (res && res.json && res.json.error && res.json.error.message) {
      return res.json.error.message;
    }
    if (res && Array.isArray(res.json) && res.json[0] && res.json[0].error && res.json[0].error.message) {
      return res.json[0].error.message;
    }
    return `HTTP ${(res && res.status) || 'error'}`;
  }

  async function discoverAiStudioModel(apiKey) {
    try {
      const res = await requestGoogleApi('GET', `${AI_STUDIO_BASE}/models`, apiKey, null, 15000);
      if (!res.ok) {
        return { ok: false, status: res.status, message: extractApiError(res) };
      }
      const models = Array.isArray(res.json.models) ? res.json.models : [];
      const candidates = models
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map((m) => String(m.name || '').replace(/^models\//, ''))
        .map((name) => ({ name, score: scoreFlashModel(name) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score);

      return {
        ok: true,
        model: candidates.length > 0 ? candidates[0].name : AI_STUDIO_FALLBACK_MODELS[0]
      };
    } catch (err) {
      return { ok: false, status: 0, message: err.message, isNetworkOrCors: Boolean(err.isNetworkOrCors) };
    }
  }

  function buildGenerateUrl(provider, modelName) {
    if (provider === 'vertex_express') {
      return `${VERTEX_EXPRESS_BASE}/${encodeURIComponent(modelName)}:generateContent`;
    }
    return `${AI_STUDIO_BASE}/models/${encodeURIComponent(modelName)}:generateContent`;
  }

  async function resolveProviderAndModel(apiKey, onStatus) {
    const cleanKey = cleanApiKey(apiKey);
    if (!cleanKey) throw new Error('Escribe primero tu clave API de Google.');

    if (cachedConfig && cachedConfig.key === cleanKey) {
      return cachedConfig;
    }

    const isAQKey = cleanKey.startsWith('AQ.');
    const pingBody = {
      contents: [{ role: 'user', parts: [{ text: 'Responde únicamente: OK' }] }],
      generationConfig: { maxOutputTokens: 16, temperature: 0 }
    };

    if (isAQKey) {
      if (onStatus) onStatus('Detectada clave AQ. · Probando Vertex AI Express...');
      let lastVertexErr = null;
      for (const m of VERTEX_FALLBACK_MODELS) {
        if (onStatus) onStatus(`Clave AQ. · Probando ${m} en Vertex AI Express...`);
        try {
          const res = await requestGoogleApi('POST', buildGenerateUrl('vertex_express', m), cleanKey, pingBody, 30000);
          if (res.ok) {
            cachedConfig = { key: cleanKey, provider: 'vertex_express', model: m };
            return cachedConfig;
          }
          lastVertexErr = new Error(`[Vertex ${res.status}] ${extractApiError(res)}`);
          lastVertexErr.status = res.status;
          if (res.status === 401 || res.status === 403 || res.status === 429) break;
        } catch (err) {
          lastVertexErr = err;
          break;
        }
      }

      if (onStatus) onStatus('Probando también Google AI Studio...');
      const studioDisc = await discoverAiStudioModel(cleanKey);
      if (studioDisc.ok) {
        const res = await requestGoogleApi('POST', buildGenerateUrl('ai_studio', studioDisc.model), cleanKey, pingBody, 30000);
        if (res.ok) {
          cachedConfig = { key: cleanKey, provider: 'ai_studio', model: studioDisc.model };
          return cachedConfig;
        }
      }

      throw new Error(
        (lastVertexErr && lastVertexErr.message) ||
          'No se pudo validar la clave AQ. Verifica que esté completa y activa en Google Cloud / AI Studio.'
      );
    }

    // Clave estándar AIza... -> Google AI Studio
    if (onStatus) onStatus('Buscando modelo Gemini Flash gratuito...');
    const disc = await discoverAiStudioModel(cleanKey);
    if (!disc.ok && (disc.status === 400 || disc.status === 401 || disc.status === 403)) {
      throw new Error(`Clave rechazada por Google (${disc.status}): ${disc.message}`);
    }

    const candidates = disc.ok
      ? [disc.model, ...AI_STUDIO_FALLBACK_MODELS.filter((m) => m !== disc.model)]
      : AI_STUDIO_FALLBACK_MODELS;

    let lastErr = null;
    for (const m of candidates) {
      if (onStatus) onStatus(`Probando modelo ${m}...`);
      const res = await requestGoogleApi('POST', buildGenerateUrl('ai_studio', m), cleanKey, pingBody, 30000);
      if (res.ok) {
        cachedConfig = { key: cleanKey, provider: 'ai_studio', model: m };
        return cachedConfig;
      }
      lastErr = new Error(`[${res.status}] ${extractApiError(res)}`);
      lastErr.status = res.status;
      if (res.status === 401 || res.status === 403 || res.status === 429) break;
    }

    throw lastErr || new Error('No se encontró un modelo Gemini disponible para esta clave.');
  }

  async function testConnection(apiKey, onStatus) {
    cachedConfig = null;
    const cfg = await resolveProviderAndModel(apiKey, onStatus);
    return {
      ok: true,
      model: cfg.model,
      provider: cfg.provider === 'vertex_express' ? 'Vertex AI Express' : 'Google AI Studio'
    };
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const commaIdx = res.indexOf(',');
        resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
      };
      reader.onerror = () => reject(new Error('No se pudo leer el archivo para enviarlo a Gemini.'));
      reader.readAsDataURL(file);
    });
  }

  function compressImageToBase64(file, maxWidth = 1440) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, maxWidth / Math.max(img.naturalWidth || 1, 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);

        const thumbCanvas = document.createElement('canvas');
        const tScale = Math.min(1, 440 / Math.max(img.naturalWidth || 1, 1));
        thumbCanvas.width = Math.max(1, Math.round(img.naturalWidth * tScale));
        thumbCanvas.height = Math.max(1, Math.round(img.naturalHeight * tScale));
        thumbCanvas.getContext('2d').drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);

        resolve({
          base64: dataUrl.slice(dataUrl.indexOf(',') + 1),
          mimeType: 'image/jpeg',
          thumbnail: thumbCanvas.toDataURL('image/jpeg', 0.78),
          fullPreview: dataUrl
        });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('No se pudo procesar la imagen.'));
      };
      img.src = url;
    });
  }

  async function renderPdfPreviewThumb(file) {
    try {
      if (!global.pdfjsLib) return { thumbnail: '', fullPreview: '' };
      global.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
        './libs/pdfjs/pdf.worker.min.js',
        global.location.href
      ).href;
      const buf = await file.arrayBuffer();
      const pdfDoc = await global.pdfjsLib.getDocument({ data: buf }).promise;
      const page = await pdfDoc.getPage(1);
      const vp = page.getViewport({ scale: 1.5 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      const fullPreview = canvas.toDataURL('image/jpeg', 0.82);
      const tCanvas = document.createElement('canvas');
      const s = Math.min(1, 440 / Math.max(canvas.width, 1));
      tCanvas.width = Math.max(1, Math.round(canvas.width * s));
      tCanvas.height = Math.max(1, Math.round(canvas.height * s));
      tCanvas.getContext('2d').drawImage(canvas, 0, 0, tCanvas.width, tCanvas.height);
      return { thumbnail: tCanvas.toDataURL('image/jpeg', 0.76), fullPreview };
    } catch (_) {
      return { thumbnail: '', fullPreview: '' };
    }
  }

  function extractJsonFromGeminiResponse(json) {
    const parts =
      json &&
      json.candidates &&
      json.candidates[0] &&
      json.candidates[0].content &&
      json.candidates[0].content.parts;
    if (!Array.isArray(parts)) throw new Error('Gemini no devolvió contenido legible.');
    const raw = parts.map((p) => p.text || '').join('\n').trim();
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    return JSON.parse(cleaned);
  }

  async function analyzeReceipt(file, receiverAccount, apiKey, _preferredModel, onProgress) {
    const cleanKey = cleanApiKey(apiKey);
    if (!cleanKey) throw new Error('No hay clave API de Gemini configurada.');

    const isPdf =
      file.type === 'application/pdf' ||
      String(file.name || '').toLowerCase().endsWith('.pdf');

    if (onProgress) onProgress('Preparando comprobante para Gemini IA...', 18);

    let inlineData;
    let thumbnail = '';
    let fullPreview = '';

    if (isPdf) {
      const [b64, previews] = await Promise.all([fileToBase64(file), renderPdfPreviewThumb(file)]);
      inlineData = { mimeType: 'application/pdf', data: b64 };
      thumbnail = previews.thumbnail;
      fullPreview = previews.fullPreview;
    } else {
      const comp = await compressImageToBase64(file, 1440);
      inlineData = { mimeType: comp.mimeType, data: comp.base64 };
      thumbnail = comp.thumbnail;
      fullPreview = comp.fullPreview;
    }

    if (onProgress) onProgress('Conectando con Gemini Vision...', 38);
    const cfg = await resolveProviderAndModel(cleanKey, (st) => {
      if (onProgress) onProgress(st, 48);
    });

    const prompt = [
      'Eres un experto leyendo comprobantes de transferencias bancarias SPEI en México (incluyendo fotos a otra pantalla, capturas en modo oscuro o PDFs).',
      'Extrae con máxima exactitud los datos visibles en este comprobante y responde ÚNICAMENTE un JSON válido con esta estructura exacta (usa "" si un dato no aparece):',
      '{',
      '  "fecha": "YYYY-MM-DD (fecha de la transferencia; si el recibo no muestra fecha pero hay marca de agua de fecha en la foto como 02/12/2026 úsala y marca fecha_desde_foto=true; si no hay ninguna deja vacío)",',
      '  "fecha_desde_foto": false,',
      '  "monto": "número decimal sin signo $ ni comas, ej. 200.00 (ignora comisiones $0.00)",',
      '  "clave_rastreo": "clave de rastreo SPEI exacta alfanumérica si aparece (no confundir con folio de operación ni CLABE)",',
      '  "referencia": "número de referencia numérico de hasta 7 dígitos si aparece, ej. 1711260",',
      '  "banco_emisor": "nombre oficial del banco que envía el dinero, ej. BBVA MEXICO, BANAMEX, SANTANDER, BANORTE, MERCADO PAGO W, NU MEXICO, AZTECA, BANCOPPEL, HSBC, SCOTIABANK, STP, SPIN BY OXXO (detecta también por logos o notificaciones visibles)",',
      '  "banco_receptor": "nombre del banco destino si aparece",',
      '  "cuenta_destino": "CLABE, tarjeta o últimos 4 dígitos visibles de la cuenta destino (solo dígitos)",',
      '  "concepto": "concepto o motivo del pago si aparece",',
      '  "texto_leido": "transcripción corta y clara de los datos leídos del comprobante"',
      '}'
    ].join('\n');

    if (onProgress) onProgress(`Analizando comprobante con ${cfg.model}...`, 68);

    const body = {
      contents: [
        {
          role: 'user',
          parts: [{ text: prompt }, { inlineData }]
        }
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json'
      }
    };

    const res = await requestGoogleApi('POST', buildGenerateUrl(cfg.provider, cfg.model), cleanKey, body, 35000);
    if (!res.ok) {
      const err = new Error(extractApiError(res));
      err.status = res.status;
      throw err;
    }

    if (onProgress) onProgress('Estructurando datos SPEI...', 94);
    const ai = extractJsonFromGeminiResponse(res.json);

    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(ai.fecha || '').trim())
      ? String(ai.fecha).trim()
      : '';
    const cleanMontoNum = Number(String(ai.monto || '').replace(/[^\d.]/g, ''));
    const cleanMonto = Number.isFinite(cleanMontoNum) && cleanMontoNum > 0 ? cleanMontoNum.toFixed(2) : '';
    const cleanClave = String(ai.clave_rastreo || '').replace(/[^A-Za-z0-9\-_]/g, '').toUpperCase().slice(0, 30);
    const cleanRef = BanxicoBanks.onlyDigits(ai.referencia || '').slice(0, 7);
    const senderBank = BanxicoBanks.findByBanxicoName(ai.banco_emisor || '');

    const rawSummary = [
      `[Leído con Gemini IA · ${cfg.model}]`,
      ai.texto_leido || '',
      ai.banco_emisor ? `Banco emisor: ${ai.banco_emisor}` : '',
      ai.banco_receptor ? `Banco destino: ${ai.banco_receptor}` : '',
      ai.cuenta_destino ? `Cuenta destino: ${ai.cuenta_destino}` : '',
      cleanMonto ? `Monto: $${cleanMonto}` : '',
      cleanDate ? `Fecha: ${cleanDate}${ai.fecha_desde_foto ? ' (marca de foto)' : ''}` : '',
      cleanClave ? `Clave de rastreo: ${cleanClave}` : '',
      cleanRef ? `Referencia: ${cleanRef}` : '',
      ai.concepto ? `Concepto: ${ai.concepto}` : ''
    ]
      .filter(Boolean)
      .join('\n');

    const matchCheck = ReceiptParser.checkAccountMatch(rawSummary, receiverAccount);
    const criterio = cleanClave ? 'clave_rastreo' : cleanRef ? 'referencia' : 'clave_rastreo';

    let detectedFields = 0;
    if (cleanDate) detectedFields++;
    if (cleanMonto) detectedFields++;
    if (cleanClave || cleanRef) detectedFields++;
    if (senderBank) detectedFields++;

    if (onProgress) onProgress('¡Listo!', 100);

    return {
      thumbnail,
      fullPreview,
      engine: `Gemini IA (${cfg.model})`,
      rawText: rawSummary,
      parsed: {
        fecha: cleanDate || ReceiptParser.todayIso(),
        fechaDetected: Boolean(cleanDate),
        monto: cleanMonto,
        montoDetected: Boolean(cleanMonto),
        criterio,
        claveRastreo: cleanClave,
        claveDetected: Boolean(cleanClave),
        referencia: cleanRef,
        referenciaDetected: Boolean(cleanRef),
        bancoEmisorCode: senderBank ? senderBank.code : '',
        bancoEmisorName: senderBank ? senderBank.banxicoName : '',
        emisorDetected: Boolean(senderBank),
        matchCheck,
        detectedFields,
        rawText: rawSummary
      }
    };
  }

  global.GeminiReceiptReader = {
    testConnection,
    analyzeReceipt
  };
})(window);
