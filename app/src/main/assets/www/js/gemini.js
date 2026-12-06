/**
 * Lector opcional con Google Gemini Vision (capa gratuita de Google AI Studio).
 * - Cualquier usuario con cuenta gratuita de Google puede generar su propia API key sin tarjeta.
 * - Soporta imágenes, fotos a otra pantalla y archivos PDF directamente.
 * - Descubre automáticamente el modelo Flash activo disponible para la clave del usuario.
 */
(function (global) {
  'use strict';

  const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
  const FALLBACK_MODELS = [
    'gemini-flash-latest',
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-flash-lite-latest'
  ];

  let cachedAutoModel = '';
  let cachedAutoModelKey = '';

  function scoreFlashModel(modelName) {
    const n = String(modelName || '').toLowerCase();
    // Excluir modelos que no son de texto/visión general
    if (/(embedding|imagen|veo|tts|audio|live|aqa|robotics|computer-use|learnlm)/.test(n)) return -100;
    if (!n.includes('gemini')) return -50;
    if (n === 'gemini-flash-latest') return 120;
    if (n.includes('flash') && !n.includes('lite') && !n.includes('exp') && !n.includes('thinking')) {
      // Dar mayor puntaje a versiones más nuevas (ej. 3.x > 2.5 > 2.0)
      const verMatch = n.match(/gemini-(\d+(?:\.\d+)?)/);
      const ver = verMatch ? parseFloat(verMatch[1]) : 2.0;
      return 90 + ver * 5;
    }
    if (n.includes('flash-lite') && !n.includes('exp')) return 80;
    if (n.includes('flash')) return 70;
    if (n.includes('pro') && !n.includes('exp')) return 40;
    return 10;
  }

  async function discoverBestModel(apiKey) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) throw new Error('Ingresa una clave API de Gemini.');

    if (cachedAutoModel && cachedAutoModelKey === cleanKey) {
      return cachedAutoModel;
    }

    try {
      const resp = await fetch(`${API_BASE}/models?key=${encodeURIComponent(cleanKey)}`);
      if (!resp.ok) {
        if (resp.status === 400 || resp.status === 403) {
          throw new Error('La clave API de Gemini no es válida o no tiene permisos.');
        }
        return FALLBACK_MODELS[0];
      }
      const data = await resp.json();
      const models = Array.isArray(data.models) ? data.models : [];
      const candidates = models
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map((m) => String(m.name || '').replace(/^models\//, ''))
        .map((name) => ({ name, score: scoreFlashModel(name) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score);

      if (candidates.length > 0) {
        cachedAutoModel = candidates[0].name;
        cachedAutoModelKey = cleanKey;
        return cachedAutoModel;
      }
    } catch (err) {
      if (err && /no es válida/i.test(err.message)) throw err;
    }

    return FALLBACK_MODELS[0];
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

  async function callGenerateContent(apiKey, modelName, body) {
    const url = `${API_BASE}/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const apiMsg = (json && json.error && json.error.message) || `HTTP ${resp.status}`;
      const err = new Error(apiMsg);
      err.status = resp.status;
      throw err;
    }
    return json;
  }

  async function testConnection(apiKey, preferredModel) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) throw new Error('Escribe primero tu clave API de Google AI Studio.');

    const model = preferredModel && preferredModel !== 'auto'
      ? preferredModel
      : await discoverBestModel(cleanKey);

    await callGenerateContent(cleanKey, model, {
      contents: [{ parts: [{ text: 'Responde únicamente: OK' }] }],
      generationConfig: { maxOutputTokens: 8, temperature: 0 }
    });

    return { ok: true, model };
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

  async function analyzeReceipt(file, receiverAccount, apiKey, preferredModel, onProgress) {
    const cleanKey = String(apiKey || '').trim();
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
      inlineData = { mime_type: 'application/pdf', data: b64 };
      thumbnail = previews.thumbnail;
      fullPreview = previews.fullPreview;
    } else {
      const comp = await compressImageToBase64(file, 1440);
      inlineData = { mime_type: comp.mimeType, data: comp.base64 };
      thumbnail = comp.thumbnail;
      fullPreview = comp.fullPreview;
    }

    if (onProgress) onProgress('Conectando con Gemini Vision...', 40);
    const model =
      preferredModel && preferredModel !== 'auto'
        ? preferredModel
        : await discoverBestModel(cleanKey);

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

    if (onProgress) onProgress(`Analizando comprobante con ${model}...`, 68);

    const body = {
      contents: [
        {
          parts: [{ text: prompt }, { inline_data: inlineData }]
        }
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json'
      }
    };

    let responseJson;
    let usedModel = model;
    try {
      responseJson = await callGenerateContent(cleanKey, model, body);
    } catch (err) {
      // Si el modelo seleccionado dio 404/deprecated, probar fallback automático
      if (err && (err.status === 404 || err.status === 400)) {
        cachedAutoModel = '';
        const alt = await discoverBestModel(cleanKey);
        if (alt && alt !== model) {
          usedModel = alt;
          responseJson = await callGenerateContent(cleanKey, alt, body);
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    if (onProgress) onProgress('Estructurando datos SPEI...', 94);
    const ai = extractJsonFromGeminiResponse(responseJson);

    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(ai.fecha || '').trim())
      ? String(ai.fecha).trim()
      : '';
    const cleanMontoNum = Number(String(ai.monto || '').replace(/[^\d.]/g, ''));
    const cleanMonto = Number.isFinite(cleanMontoNum) && cleanMontoNum > 0 ? cleanMontoNum.toFixed(2) : '';
    const cleanClave = String(ai.clave_rastreo || '').replace(/[^A-Za-z0-9\-_]/g, '').toUpperCase().slice(0, 30);
    const cleanRef = BanxicoBanks.onlyDigits(ai.referencia || '').slice(0, 7);
    const senderBank = BanxicoBanks.findByBanxicoName(ai.banco_emisor || '');

    const rawSummary = [
      `[Leído con Gemini IA · ${usedModel}]`,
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
      engine: `Gemini IA (${usedModel})`,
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
    discoverBestModel,
    testConnection,
    analyzeReceipt
  };
})(window);
