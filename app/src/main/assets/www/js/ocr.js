/**
 * Motor 100% local y gratuito para leer comprobantes:
 * - PDF digital: extracción directa de texto con PDF.js (+ vista previa en canvas).
 * - PDF escaneado / imagen / fotos de otra pantalla:
 *   1) Preprocesamiento adaptativo local con imagen integral (elimina reflejos y maneja modo oscuro/claro).
 *   2) OCR principal en español con Tesseract.js local.
 *   3) Micro-lecturas dirigidas (solo dígitos con enderezado automático en Referencia y franja de fecha)
 *      para rescatar números cuando la foto está inclinada o borrosa.
 */
(function (global) {
  'use strict';

  let tesseractWorkerPromise = null;
  let activeProgressCb = null;

  function configurePdfJs() {
    if (global.pdfjsLib && global.pdfjsLib.GlobalWorkerOptions) {
      global.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
        './libs/pdfjs/pdf.worker.min.js',
        global.location.href
      ).href;
    }
  }

  async function getTesseractWorker(onProgress) {
    activeProgressCb = onProgress || null;
    if (tesseractWorkerPromise) {
      return tesseractWorkerPromise;
    }
    if (!global.Tesseract || typeof global.Tesseract.createWorker !== 'function') {
      throw new Error('La librería local de OCR (Tesseract.js) no está disponible.');
    }

    const baseDir = new URL('./libs/tesseract', global.location.href).href.replace(/\/$/, '');
    const workerPath = `${baseDir}/worker.min.js`;

    tesseractWorkerPromise = global.Tesseract.createWorker('spa', 1, {
      workerPath,
      workerBlobURL: false,
      corePath: baseDir,
      langPath: baseDir,
      cacheMethod: 'none',
      errorHandler: (err) => {
        console.error('Tesseract worker error:', err);
      },
      logger: (msg) => {
        if (!activeProgressCb || !msg) return;
        const pct = typeof msg.progress === 'number' ? Math.round(msg.progress * 100) : null;
        let label = 'Analizando imagen...';
        if (msg.status === 'loading tesseract core') label = 'Cargando motor OCR local...';
        else if (msg.status === 'loading language traineddata') label = 'Cargando idioma español...';
        else if (msg.status === 'initializing api') label = 'Preparando lector...';
        else if (msg.status === 'recognizing text') label = 'Leyendo texto del comprobante...';
        activeProgressCb(label, pct);
      }
    }).catch((err) => {
      tesseractWorkerPromise = null;
      throw err;
    });

    return tesseractWorkerPromise;
  }

  function withTimeout(promise, ms, message) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      })
    ]).finally(() => clearTimeout(timer));
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('No se pudo abrir la imagen seleccionada.'));
      };
      img.src = url;
    });
  }

  function buildThumbnailDataUrl(sourceCanvasOrImg, maxWidth = 440) {
    const sw = sourceCanvasOrImg.naturalWidth || sourceCanvasOrImg.width;
    const sh = sourceCanvasOrImg.naturalHeight || sourceCanvasOrImg.height;
    const scale = Math.min(1, maxWidth / Math.max(sw, 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(sourceCanvasOrImg, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.78);
  }

  /**
   * Normalización adaptativa local usando Integral Image (O(W*H)).
   * - Si la pantalla central es oscura (isDarkMode): extrae texto blanco/brillante sobre fondo local
   *   en TODA la imagen (incluyendo sellos blancos de fecha en bordes claros).
   * - Si el recibo es claro: usa polaridad por región para leer tanto encabezados oscuros (ej. logo BBVA)
   *   como cuerpo negro sobre blanco.
   */
  function preprocessForOcr(source) {
    const sw = source.naturalWidth || source.width;
    const sh = source.naturalHeight || source.height;
    const targetMax = 1400;
    const targetMin = 1100;

    let scale = 1;
    if (sw > targetMax) scale = targetMax / sw;
    else if (sw < targetMin && sw > 0) scale = Math.min(2.4, targetMin / sw);

    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const totalPixels = w * h;
    const gray = new Uint8Array(totalPixels);

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      gray[p] = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] + 0.5) | 0;
    }

    // 1. Detectar si la pantalla/comprobante central está en modo oscuro (ignorando manos/mesa alrededor)
    const cx0 = Math.floor(w * 0.2);
    const cx1 = Math.ceil(w * 0.8);
    const cy0 = Math.floor(h * 0.15);
    const cy1 = Math.ceil(h * 0.85);
    let centerDark = 0;
    let centerTotal = 0;
    let centerSum = 0;
    for (let y = cy0; y < cy1; y++) {
      const row = y * w;
      for (let x = cx0; x < cx1; x++) {
        const v = gray[row + x];
        centerSum += v;
        if (v < 118) centerDark++;
        centerTotal++;
      }
    }
    const centerDarkRatio = centerDark / Math.max(centerTotal, 1);
    const centerAvg = centerSum / Math.max(centerTotal, 1);
    const isDarkMode = centerDarkRatio > 0.52 || centerAvg < 112;

    // 2. Integral Image (Summed-Area Table)
    const W1 = w + 1;
    const integral = new Float64Array(W1 * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      const srcRow = y * w;
      const prevRow = y * W1;
      const curRow = (y + 1) * W1;
      for (let x = 0; x < w; x++) {
        rowSum += gray[srcRow + x];
        integral[curRow + x + 1] = integral[prevRow + x + 1] + rowSum;
      }
    }

    const rad = Math.max(26, Math.min(54, Math.round(w * 0.042)));

    for (let y = 0; y < h; y++) {
      const y1 = y - rad > 0 ? y - rad : 0;
      const y2 = y + rad < h - 1 ? y + rad : h - 1;
      const r1 = y1 * W1;
      const r2 = (y2 + 1) * W1;
      const srcRow = y * w;
      const boxH = y2 - y1 + 1;

      for (let x = 0; x < w; x++) {
        const x1 = x - rad > 0 ? x - rad : 0;
        const x2 = x + rad < w - 1 ? x + rad : w - 1;
        const area = (x2 - x1 + 1) * boxH;
        const mean = (integral[r2 + x2 + 1] - integral[r1 + x2 + 1] - integral[r2 + x1] + integral[r1 + x1]) / area;

        const v = gray[srcRow + x];
        let diff;
        let floor;
        if (isDarkMode) {
          // En pantalla oscura extraemos siempre trazos más brillantes que su fondo local
          // (funciona para letras blancas en pantalla oscura Y para fecha blanca de cámara en borde inferior)
          diff = v - mean;
          floor = mean > 145 ? 18 : 30;
        } else {
          // En recibo claro: detectar también texto blanco dentro de encabezados oscuros (ej. banda azul BBVA)
          const isDarkHeader = mean < 108;
          diff = isDarkHeader ? v - mean : mean - v;
          floor = isDarkHeader ? 18 : 15;
        }

        let ink = (diff - floor) * 4.1;
        if (ink < 0) ink = 0;
        else if (ink > 255) ink = 255;
        const outVal = 255 - (ink | 0);

        const idx = (srcRow + x) * 4;
        data[idx] = outVal;
        data[idx + 1] = outVal;
        data[idx + 2] = outVal;
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return { canvas, isDarkMode };
  }

  /**
   * Crea un recorte ampliado, con margen blanco y enderezado (deskew) para micro-OCR de dígitos.
   */
  function createDeskewedCrop(sourceCanvas, box, angleRad, zoom = 2.4, sharpenDigits = false) {
    const padX = Math.max(18, Math.round((box.x1 - box.x0) * 0.14));
    const padY = Math.max(18, Math.round((box.y1 - box.y0) * 0.45));

    const sx = Math.max(0, Math.floor(box.x0 - padX));
    const sy = Math.max(0, Math.floor(box.y0 - padY));
    const sw = Math.min(sourceCanvas.width - sx, Math.ceil(box.x1 - box.x0 + padX * 2));
    const sh = Math.min(sourceCanvas.height - sy, Math.ceil(box.y1 - box.y0 + padY * 2));
    if (sw < 8 || sh < 8) return null;

    const margin = 28;
    const outW = Math.round(sw * zoom) + margin * 2;
    const outH = Math.round(sh * zoom) + margin * 2;
    const crop = document.createElement('canvas');
    crop.width = outW;
    crop.height = outH;
    const ctx = crop.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    if (angleRad && Math.abs(angleRad) < 0.28) {
      ctx.rotate(-angleRad);
    }
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, -(sw * zoom) / 2, -(sh * zoom) / 2, sw * zoom, sh * zoom);
    ctx.restore();

    if (sharpenDigits) {
      // Adelgazamiento muy ligero del halo oscuro para separar dígitos juntos (ej. "1711")
      const imgData = ctx.getImageData(0, 0, outW, outH);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = d[i] < 135 ? 0 : 255;
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
        d[i + 3] = 255;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    return crop;
  }

  async function runTargetedRefinements(worker, canvas, firstResult, rawText) {
    let augmentedText = rawText || '';
    const parsedNow = global.ReceiptParser ? global.ReceiptParser.parseReceiptText(augmentedText, null) : null;
    const lines = (firstResult && firstResult.data && firstResult.data.lines) || [];

    // Micro-pase A: Si se detectó la etiqueta "Referencia" pero sus dígitos salieron confusos (ej. "wu260"),
    // recortar y enderezar el valor exacto y releerlo en modo estrictamente numérico (0-9).
    if (parsedNow && !parsedNow.claveDetected && !parsedNow.referenciaDetected && lines.length > 0) {
      const refLine = lines.find((ln) => /referenc[ií1l]a/i.test(ln.text || ''));
      if (refLine && Array.isArray(refLine.words) && refLine.words.length > 0) {
        const refIdx = refLine.words.findIndex((wd) => /referenc[ií1l]a/i.test(wd.text || ''));
        if (refIdx >= 0) {
          const refWord = refLine.words[refIdx];
          const valWords = refLine.words.slice(refIdx + 1).filter((wd) => (wd.text || '').trim().length > 0);

          let targetBox = null;
          let angleRad = 0;

          if (valWords.length > 0) {
            const x0 = Math.min(...valWords.map((w) => w.bbox.x0));
            const y0 = Math.min(...valWords.map((w) => w.bbox.y0));
            const x1 = Math.max(...valWords.map((w) => w.bbox.x1));
            const y1 = Math.max(...valWords.map((w) => w.bbox.y1));
            targetBox = { x0, y0, x1, y1 };

            const refCx = (refWord.bbox.x0 + refWord.bbox.x1) / 2;
            const refCy = (refWord.bbox.y0 + refWord.bbox.y1) / 2;
            const valCx = (x0 + x1) / 2;
            const valCy = (y0 + y1) / 2;
            if (valCx - refCx > 40) {
              angleRad = Math.atan2(valCy - refCy, valCx - refCx);
            }
          } else {
            // Si Tesseract no devolvió palabras a la derecha, tomar la banda derecha de esa misma altura
            const hWord = Math.max(24, refWord.bbox.y1 - refWord.bbox.y0);
            targetBox = {
              x0: Math.min(canvas.width - 40, refWord.bbox.x1 + 20),
              y0: Math.max(0, refWord.bbox.y0 - hWord),
              x1: Math.round(canvas.width * 0.94),
              y1: Math.min(canvas.height, refWord.bbox.y1 + hWord)
            };
          }

          if (targetBox) {
            try {
              await worker.setParameters({
                tessedit_pageseg_mode: '7',
                tessedit_char_whitelist: '0123456789'
              });

              // Probar primero suave y si no da 4-7 dígitos, probar con binarización estricta para separar dígitos pegados
              let bestDigits = '';
              for (const sharp of [false, true]) {
                const crop = createDeskewedCrop(canvas, targetBox, angleRad, 2.6, sharp);
                if (!crop) continue;
                const sub = await worker.recognize(crop);
                const digits = String((sub && sub.data && sub.data.text) || '').replace(/\D+/g, '');
                if (digits.length >= 1 && digits.length <= 7) {
                  if (digits.length > bestDigits.length) bestDigits = digits;
                  if (digits.length >= 6) break;
                }
              }

              if (bestDigits) {
                augmentedText += `\nReferencia: ${bestDigits}`;
              }
            } catch (_) {
              // Ignorar si falla micro-pase
            } finally {
              await worker.setParameters({
                tessedit_pageseg_mode: '3',
                tessedit_char_whitelist: ''
              }).catch(() => {});
            }
          }
        }
      }
    }

    // Micro-pase B: Si no se encontró ninguna fecha en el cuerpo, revisar la franja inferior (marca de agua de cámara ej. 02/12/2026)
    const parsedAfterRef = global.ReceiptParser ? global.ReceiptParser.parseReceiptText(augmentedText, null) : null;
    if (parsedAfterRef && !parsedAfterRef.fechaDetected) {
      const stripBox = {
        x0: Math.round(canvas.width * 0.45),
        y0: Math.round(canvas.height * 0.90),
        x1: canvas.width,
        y1: canvas.height
      };
      const stripCrop = createDeskewedCrop(canvas, stripBox, 0, 2.0, false);
      if (stripCrop) {
        try {
          await worker.setParameters({
            tessedit_pageseg_mode: '6',
            tessedit_char_whitelist: '0123456789/-.: '
          });
          const subDate = await worker.recognize(stripCrop);
          const dateTxt = String((subDate && subDate.data && subDate.data.text) || '').trim();
          if (dateTxt) {
            augmentedText += `\nFecha detectada en foto: ${dateTxt}`;
          }
        } catch (_) {
          // Ignorar si falla
        } finally {
          await worker.setParameters({
            tessedit_pageseg_mode: '3',
            tessedit_char_whitelist: ''
          }).catch(() => {});
        }
      }
    }

    return augmentedText;
  }

  async function runOcrOnCanvas(canvas, onProgress) {
    const worker = await withTimeout(
      getTesseractWorker(onProgress),
      35000,
      'El motor OCR local tardó demasiado en iniciar. Reintenta o activa Gemini IA en Ajustes.'
    );
    activeProgressCb = onProgress || null;
    const result = await withTimeout(
      worker.recognize(canvas),
      40000,
      'La lectura local tardó demasiado. Intenta con una foto más nítida o usa Gemini IA.'
    );
    const rawText = result && result.data && result.data.text ? result.data.text : '';

    // Silenciar barra durante micro-pases rápidos (< 0.3s)
    activeProgressCb = null;
    if (onProgress) onProgress('Afinando lectura de números y fecha...', 94);
    const refinedText = await runTargetedRefinements(worker, canvas, result, rawText);
    return refinedText;
  }

  async function analyzeImageFile(file, onProgress) {
    if (onProgress) onProgress('Preparando imagen...', 10);
    const img = await loadImageFromFile(file);
    const thumbnail = buildThumbnailDataUrl(img, 440);
    const fullPreview = buildThumbnailDataUrl(img, 1280);

    if (onProgress) onProgress('Eliminando reflejos y optimizando contraste...', 20);
    const { canvas, isDarkMode } = preprocessForOcr(img);

    const text = await runOcrOnCanvas(canvas, (label, pct) => {
      if (onProgress) {
        const mapped = pct != null ? Math.min(96, 22 + Math.round(pct * 0.72)) : 55;
        onProgress(label, mapped);
      }
    });

    if (onProgress) onProgress('Extrayendo datos SPEI...', 100);
    return {
      text,
      thumbnail,
      fullPreview,
      engine: isDarkMode ? 'OCR adaptativo local (pantalla oscura)' : 'OCR adaptativo local (español)'
    };
  }

  /**
   * Reconstruye líneas legibles a partir de los elementos de texto de PDF.js ordenados por Y/X.
   */
  function extractLinesFromPdfTextContent(textContent) {
    const items = (textContent.items || [])
      .filter((it) => it && typeof it.str === 'string' && it.str.trim() !== '')
      .map((it) => ({
        str: it.str,
        x: it.transform ? it.transform[4] : 0,
        y: it.transform ? it.transform[5] : 0
      }));

    items.sort((a, b) => {
      if (Math.abs(b.y - a.y) > 4) return b.y - a.y;
      return a.x - b.x;
    });

    const lines = [];
    let currentLine = [];
    let lastY = null;

    for (const it of items) {
      if (lastY === null || Math.abs(it.y - lastY) <= 4.5) {
        currentLine.push(it.str);
      } else {
        lines.push(currentLine.join(' ').replace(/\s{2,}/g, ' ').trim());
        currentLine = [it.str];
      }
      lastY = it.y;
    }
    if (currentLine.length) {
      lines.push(currentLine.join(' ').replace(/\s{2,}/g, ' ').trim());
    }
    return lines.join('\n');
  }

  async function analyzePdfFile(file, onProgress) {
    configurePdfJs();
    if (!global.pdfjsLib) {
      throw new Error('La librería local de PDF (PDF.js) no está disponible.');
    }

    if (onProgress) onProgress('Abriendo archivo PDF...', 15);
    const arrayBuffer = await file.arrayBuffer();
    const pdfDoc = await global.pdfjsLib.getDocument({ data: arrayBuffer }).promise;

    let combinedText = '';
    const pagesToRead = Math.min(pdfDoc.numPages, 2);

    for (let p = 1; p <= pagesToRead; p++) {
      if (onProgress) onProgress(`Leyendo texto del PDF (pág. ${p}/${pagesToRead})...`, 25 + p * 18);
      const page = await pdfDoc.getPage(p);
      const content = await page.getTextContent();
      combinedText += (combinedText ? '\n' : '') + extractLinesFromPdfTextContent(content);
    }

    if (onProgress) onProgress('Generando vista previa del PDF...', 68);
    const firstPage = await pdfDoc.getPage(1);
    const baseViewport = firstPage.getViewport({ scale: 1 });
    const renderScale = Math.min(2.4, Math.max(1.4, 1500 / Math.max(baseViewport.width, 1)));
    const viewport = firstPage.getViewport({ scale: renderScale });

    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = Math.round(viewport.width);
    pageCanvas.height = Math.round(viewport.height);
    const ctx = pageCanvas.getContext('2d');
    await firstPage.render({ canvasContext: ctx, viewport }).promise;

    const thumbnail = buildThumbnailDataUrl(pageCanvas, 440);
    const fullPreview = buildThumbnailDataUrl(pageCanvas, 1280);

    let engine = 'Lector PDF directo (alta precisión)';

    if (combinedText.replace(/\s+/g, '').length < 30) {
      engine = 'PDF escaneado + OCR adaptativo local';
      if (onProgress) onProgress('PDF sin texto editable; ejecutando OCR local...', 72);
      const { canvas } = preprocessForOcr(pageCanvas);
      combinedText = await runOcrOnCanvas(canvas, (label, pct) => {
        if (onProgress) {
          const mapped = pct != null ? Math.min(98, 72 + Math.round(pct * 0.26)) : 82;
          onProgress(label, mapped);
        }
      });
    }

    if (onProgress) onProgress('Extrayendo datos SPEI...', 100);
    return {
      text: combinedText,
      thumbnail,
      fullPreview,
      engine
    };
  }

  async function analyzeFile(file, onProgress) {
    if (!file) throw new Error('No se seleccionó ningún archivo.');
    const isPdf =
      file.type === 'application/pdf' ||
      String(file.name || '').toLowerCase().endsWith('.pdf');

    if (isPdf) {
      return analyzePdfFile(file, onProgress);
    }
    return analyzeImageFile(file, onProgress);
  }

  global.LocalReceiptAnalyzer = {
    analyzeFile
  };
})(window);
