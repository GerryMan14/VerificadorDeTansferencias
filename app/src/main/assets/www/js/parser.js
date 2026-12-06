/**
 * Parser especializado en comprobantes de transferencias SPEI en México.
 * Extrae fecha, monto, clave de rastreo, número de referencia, banco emisor
 * y verifica coincidencia contra la cuenta receptora del usuario.
 */
(function (global) {
  'use strict';

  const MONTHS_ES = {
    ene: 1, enero: 1, jan: 1,
    feb: 2, febrero: 2,
    mar: 3, marzo: 3,
    abr: 4, abril: 4, apr: 4,
    may: 5, mayo: 5,
    jun: 6, junio: 6,
    jul: 7, julio: 7,
    ago: 8, agosto: 8, aug: 8,
    sep: 9, sept: 9, septiembre: 9, set: 9,
    oct: 10, octubre: 10,
    nov: 11, noviembre: 11,
    dic: 12, diciembre: 12, dec: 12
  };

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function isValidDateParts(y, m, d) {
    if (y < 2018 || y > 2035) return false;
    if (m < 1 || m > 12) return false;
    if (d < 1 || d > 31) return false;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  function formatIsoDate(y, m, d) {
    return `${y}-${pad2(m)}-${pad2(d)}`;
  }

  function todayIso() {
    const now = new Date();
    return formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
  }

  function extractDate(rawText) {
    const text = String(rawText || '');
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const candidates = [];

    const scanLine = (line, priorityBonus) => {
      const norm = BanxicoBanks.normalizeText(line);
      const hasDateLabel = /(fecha|operacion|liquidacion|aplicacion|pago|realizada|enviado|dia)/.test(norm);
      const bonus = priorityBonus + (hasDateLabel ? 5 : 0);

      // 1. DD/MM/YYYY o DD-MM-YYYY o DD.MM.YYYY
      const reDMY = /\b([0-3]?\d)[\/\-.]([01]?\d)[\/\-.](20\d{2}|\d{2})\b/g;
      let m;
      while ((m = reDMY.exec(line)) !== null) {
        const d = parseInt(m[1], 10);
        const mo = parseInt(m[2], 10);
        let y = parseInt(m[3], 10);
        if (y < 100) y += 2000;
        if (isValidDateParts(y, mo, d)) {
          candidates.push({ iso: formatIsoDate(y, mo, d), score: 10 + bonus });
        }
      }

      // 2. YYYY-MM-DD o YYYY/MM/DD
      const reYMD = /\b(20\d{2})[\/\-.]([01]?\d)[\/\-.]([0-3]?\d)\b/g;
      while ((m = reYMD.exec(line)) !== null) {
        const y = parseInt(m[1], 10);
        const mo = parseInt(m[2], 10);
        const d = parseInt(m[3], 10);
        if (isValidDateParts(y, mo, d)) {
          candidates.push({ iso: formatIsoDate(y, mo, d), score: 9 + bonus });
        }
      }

      // 3. "06 dic 2026", "6 de diciembre de 2026", "06/dic/2026"
      const reEs = /\b([0-3]?\d)\s*(?:de\s+|[\/\-.]\s*)?([a-z]{3,10})\.?\s*(?:de\s+|del\s+|[\/\-.]\s*|,?\s*)?(20\d{2}|\d{2})\b/gi;
      while ((m = reEs.exec(norm)) !== null) {
        const d = parseInt(m[1], 10);
        const monthKey = m[2].replace(/\.$/, '');
        const mo = MONTHS_ES[monthKey];
        let y = parseInt(m[3], 10);
        if (y < 100) y += 2000;
        if (mo && isValidDateParts(y, mo, d)) {
          candidates.push({ iso: formatIsoDate(y, mo, d), score: 11 + bonus });
        }
      }

      // 4. "dic 06, 2026" o "diciembre 6 2026"
      const reEsRev = /\b([a-z]{3,10})\.?\s+([0-3]?\d),?\s+(20\d{2})\b/gi;
      while ((m = reEsRev.exec(norm)) !== null) {
        const mo = MONTHS_ES[m[1].replace(/\.$/, '')];
        const d = parseInt(m[2], 10);
        const y = parseInt(m[3], 10);
        if (mo && isValidDateParts(y, mo, d)) {
          candidates.push({ iso: formatIsoDate(y, mo, d), score: 10 + bonus });
        }
      }
    };

    lines.forEach((line, idx) => scanLine(line, idx < 8 ? 2 : 0));

    if (candidates.length === 0) return { value: '', confidence: 0 };
    candidates.sort((a, b) => b.score - a.score);
    return { value: candidates[0].iso, confidence: candidates[0].score >= 12 ? 0.92 : 0.75 };
  }

  function parseAmountToken(raw) {
    // Limpiar espacios internos por OCR (ej. "$ 200 . 00" -> "200.00")
    let s = String(raw || '').replace(/\s+/g, '').replace(/[^\d.,]/g, '');
    if (!s) return null;
    if (s.includes(',') && s.includes('.')) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (s.includes(',')) {
      const parts = s.split(',');
      if (parts[parts.length - 1].length === 2) {
        s = parts.slice(0, -1).join('') + '.' + parts[parts.length - 1];
      } else {
        s = s.replace(/,/g, '');
      }
    }
    const num = Number(s);
    if (!Number.isFinite(num) || num <= 0 || num > 99999999) return null;
    return num.toFixed(2);
  }

  function extractAmount(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const candidates = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const prevLine = i > 0 ? lines[i - 1] : '';
      const norm = BanxicoBanks.normalizeText(line);
      const prevNorm = BanxicoBanks.normalizeText(prevLine);

      const isNegativeCtx = /(comision|iva\b|saldo|disponible|costo|impuesto)/.test(norm);
      const isPositiveCtx = /(importe|monto|cantidad|total|transferido|enviaste|transferiste|pago|cargo)/.test(
        norm + ' ' + prevNorm
      );

      // 1. Con signo $, S (error común OCR para $), MXN o M.N.
      const reCurrency = /(?:\$|mxn|m\.n\.|pesos)\s*([0-9]{1,3}(?:[,\s][0-9]{3})*(?:\s*\.\s*[0-9]{1,2})?|[0-9]+(?:\s*\.\s*[0-9]{1,2})?)|([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{2})|[0-9]+\.[0-9]{2})\s*(?:mxn|m\.n\.|pesos)/gi;
      let m;
      while ((m = reCurrency.exec(line)) !== null) {
        const val = parseAmountToken(m[1] || m[2]);
        if (!val) continue;
        let score = 12;
        if (isPositiveCtx) score += 6;
        if (isNegativeCtx) score -= 12;
        if (Number(val) === 0) score -= 25;
        if (i < 10) score += 2;
        candidates.push({ value: val, score });
      }

      // 2. Número decimal claro junto o justo debajo de etiqueta de monto/importe (aun si OCR leyó $ como S o lo omitió)
      if (isPositiveCtx && !isNegativeCtx) {
        const rePlain = /(?:^|[\sS5$])([0-9]{1,3}(?:,[0-9]{3})*\.[0-9]{2}|[0-9]+\.[0-9]{2})\b/g;
        while ((m = rePlain.exec(line)) !== null) {
          const val = parseAmountToken(m[1]);
          if (val && Number(val) > 0) {
            candidates.push({ value: val, score: 13 });
          }
        }
      }
    }

    if (candidates.length === 0) return { value: '', confidence: 0 };
    candidates.sort((a, b) => b.score - a.score);
    return {
      value: candidates[0].value,
      confidence: candidates[0].score >= 14 ? 0.92 : 0.75
    };
  }

  function cleanTrackingCandidate(token) {
    const cleaned = String(token || '')
      .replace(/[^A-Za-z0-9\-_]/g, '')
      .toUpperCase();
    if (cleaned.length < 8 || cleaned.length > 30) return '';
    if (/^[A-Z]+$/.test(cleaned)) return '';
    if (/^\d{18}$/.test(cleaned) && BanxicoBanks.validateClabe(cleaned).valid) return '';
    return cleaned;
  }

  function extractTrackingKey(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const labelRegex = /(clave\s*(?:de\s*)?rastreo|cve\.?\s*(?:de\s*)?rastreo|rastreo\s*spei|clave\s*(?:de\s*)?seguimiento|folio\s*(?:de\s*)?rastreo|tracking\s*(?:key|code))/i;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!labelRegex.test(line)) continue;

      const afterLabel = line.replace(labelRegex, '').replace(/^[\s:.\-#]+/, '').trim();
      if (afterLabel) {
        const tokens = afterLabel.split(/\s+/);
        let candidate = cleanTrackingCandidate(tokens[0]);
        if (!candidate && tokens.length >= 2) {
          candidate = cleanTrackingCandidate(tokens[0] + tokens[1]);
        }
        if (candidate && candidate.length >= 8) {
          return { value: candidate, confidence: 0.95 };
        }
      }

      if (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        const compactNext = nextLine.replace(/\s+/g, '');
        if (/^[A-Za-z0-9\-_]{8,30}$/.test(compactNext)) {
          const candidate = cleanTrackingCandidate(compactNext);
          if (candidate) return { value: candidate, confidence: 0.93 };
        }
        const firstNext = cleanTrackingCandidate(nextLine.split(/\s+/)[0]);
        if (firstNext) return { value: firstNext, confidence: 0.9 };
      }
    }

    const knownPatterns = [
      /\b((?:MBAN|BNET|BSMX|HSBC|SCOT|AZTECA|BCPL|BNTE|BREG|BBAJ|INBU|AFIR|SPIN|KLAR|STORI|MPAGO|SPEI|STP|NU|MP)[A-Z0-9]{6,26})\b/g,
      /\b(202[0-9][01][0-9][0-3][0-9][0-9A-Z]{8,22})\b/g
    ];
    const upperText = String(rawText || '').toUpperCase();
    for (const re of knownPatterns) {
      let m;
      while ((m = re.exec(upperText)) !== null) {
        const candidate = cleanTrackingCandidate(m[1]);
        if (candidate && candidate.length >= 12) {
          return { value: candidate, confidence: 0.8 };
        }
      }
    }

    return { value: '', confidence: 0 };
  }

  function extractReference(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const refLabel = /(n[uú]m(?:ero)?\.?\s*(?:de\s*)?referencia|referencia\s*num[eé]rica|referenc[ií1l]a\b)/i;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!refLabel.test(line)) continue;
      const after = line.replace(refLabel, '').replace(/^[\s:.\-#¡!]+/, '').trim();
      // Permitir dígitos separados por un espacio ocasional por OCR (ej. "171 1260")
      const compactDigitsMatch = after.match(/^(\d[\d\s]{0,8}\d|\d)$/);
      if (compactDigitsMatch) {
        const cleanDigits = compactDigitsMatch[1].replace(/\s+/g, '');
        if (cleanDigits.length >= 1 && cleanDigits.length <= 7) {
          return { value: cleanDigits, confidence: 0.9 };
        }
      }
      const matchSame = after.match(/\b(\d{1,7})\b/);
      if (matchSame) return { value: matchSame[1], confidence: 0.88 };

      if (i + 1 < lines.length) {
        const matchNext = lines[i + 1].match(/^\s*(\d{1,7})\s*$/);
        if (matchNext) return { value: matchNext[1], confidence: 0.84 };
      }
    }
    return { value: '', confidence: 0 };
  }

  function detectSenderBank(rawText, trackingKey, receiverAccount) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const receiverCode = receiverAccount ? receiverAccount.bankCode : '';
    const receiverClabe = receiverAccount ? BanxicoBanks.onlyDigits(receiverAccount.clabe) : '';

    // 1. Etiqueta explícita de banco emisor / origen
    const senderLabelRe = /(banco\s*emisor|instituci[oó]n\s*emisora|banco\s*ordenante|banco\s*origen|enviado\s*desde|cuenta\s*origen)/i;
    for (let i = 0; i < lines.length; i++) {
      if (senderLabelRe.test(lines[i])) {
        const chunk = lines[i] + ' ' + (lines[i + 1] || '');
        const found = BanxicoBanks.findByBanxicoName(chunk);
        if (found && found.code !== '99999') {
          return { bank: found, confidence: 0.95 };
        }
      }
    }

    // 2. Prefijo de clave de rastreo
    if (trackingKey) {
      const upperKey = trackingKey.toUpperCase();
      let bestByPrefix = null;
      let bestLen = 0;
      for (const bank of BanxicoBanks.LIST) {
        for (const pref of bank.trackingPrefixes) {
          if (pref.length >= 2 && upperKey.startsWith(pref) && pref.length > bestLen) {
            if (pref === '20') continue;
            bestByPrefix = bank;
            bestLen = pref.length;
          }
        }
      }
      if (bestByPrefix) {
        return { bank: bestByPrefix, confidence: 0.88 };
      }
    }

    // 3. Buscar CLABE origen distinta a la del usuario
    const clabeMatches = String(rawText || '').match(/\b\d{18}\b/g) || [];
    for (const candidateClabe of clabeMatches) {
      if (candidateClabe === receiverClabe) continue;
      if (BanxicoBanks.validateClabe(candidateClabe).valid) {
        const bankFromClabe = BanxicoBanks.findByClabe(candidateClabe);
        if (bankFromClabe && bankFromClabe.code !== receiverCode) {
          return { bank: bankFromClabe, confidence: 0.82 };
        }
      }
    }

    // 4. Puntaje por palabras clave en el comprobante
    const scores = new Map();
    const receiverCtxRe = /(destino|destinatario|beneficiario|receptor|para\b|cuenta\s*destino)/i;
    const totalLines = Math.max(lines.length, 1);

    lines.forEach((line, idx) => {
      const norm = BanxicoBanks.normalizeText(line);
      const isTopHeader = idx < Math.max(5, Math.ceil(totalLines * 0.28));
      const isDestLine =
        receiverCtxRe.test(norm) ||
        (idx > 0 && receiverCtxRe.test(BanxicoBanks.normalizeText(lines[idx - 1])));

      for (const bank of BanxicoBanks.LIST) {
        if (bank.code === '99999') continue;
        const matched = bank.keywords.some((kw) => {
          const k = BanxicoBanks.normalizeText(kw);
          return k.length >= 3 && norm.includes(k);
        });
        if (!matched) continue;

        let pts = isTopHeader ? 8 : 3;
        if (isDestLine) pts -= 6;
        if (bank.code === receiverCode) pts -= 4;
        scores.set(bank.code, (scores.get(bank.code) || 0) + pts);
      }
    });

    // Pista característica de BBVA Móvil cuando el pequeño logo azul sale borroso
    const fullNorm = BanxicoBanks.normalizeText(rawText);
    if (
      /aviso de c[aeo]rgo en tu cuenta/i.test(fullNorm) ||
      (fullNorm.includes('folio de operaci') && fullNorm.includes('transferencia a otros'))
    ) {
      if (receiverCode !== '40012') {
        scores.set('40012', (scores.get('40012') || 0) + 6);
      }
    }

    let bestCode = null;
    let bestScore = -999;
    scores.forEach((sc, code) => {
      if (sc > bestScore) {
        bestScore = sc;
        bestCode = code;
      }
    });

    if (bestCode && bestScore > 0) {
      return { bank: BanxicoBanks.findByCode(bestCode), confidence: bestScore >= 7 ? 0.85 : 0.65 };
    }

    return { bank: null, confidence: 0 };
  }

  function checkAccountMatch(rawText, receiverAccount) {
    if (!receiverAccount) return null;
    const text = String(rawText || '');
    const compactDigits = text.replace(/[\s\-•*·]/g, '');
    const normText = BanxicoBanks.normalizeText(text);

    const identifiers = [
      { label: 'CLABE', digits: BanxicoBanks.onlyDigits(receiverAccount.clabe) },
      { label: 'tarjeta', digits: BanxicoBanks.onlyDigits(receiverAccount.cardNumber) },
      { label: 'cuenta', digits: BanxicoBanks.onlyDigits(receiverAccount.accountNumber) },
      { label: 'celular', digits: BanxicoBanks.onlyDigits(receiverAccount.phoneNumber) }
    ].filter((x) => x.digits.length >= 4);

    for (const id of identifiers) {
      if (id.digits.length >= 10 && compactDigits.includes(id.digits)) {
        return {
          level: 'ok',
          title: 'Cuenta destino confirmada',
          message: `Tu ${id.label} completa aparece en el comprobante.`
        };
      }
    }

    for (const id of identifiers) {
      const last4 = id.digits.slice(-4);
      const reMasked = new RegExp(`(?:\\*{1,}|•{1,}|·{1,}|x{2,}|\\.{2,}|terminaci[oó]n\\s*|destino[^\\n]{0,30}|para[^\\n]{0,25})${last4}\\b`, 'i');
      if (reMasked.test(text) || text.includes(last4)) {
        return {
          level: 'ok',
          title: 'Coincidencia por terminación',
          message: `El comprobante coincide con los últimos 4 dígitos (••••${last4}) de tu ${id.label}.`
        };
      }
    }

    const foundClabes = (text.match(/\b\d{18}\b/g) || []).filter((c) => BanxicoBanks.validateClabe(c).valid);
    const myClabe = BanxicoBanks.onlyDigits(receiverAccount.clabe);
    if (foundClabes.length > 0 && myClabe) {
      const otherClabe = foundClabes.find((c) => c !== myClabe);
      if (otherClabe) {
        return {
          level: 'warn',
          title: 'Revisa la cuenta destino',
          message: `El comprobante muestra la CLABE terminación ••••${otherClabe.slice(-4)}, que no coincide con tu cuenta seleccionada (••••${myClabe.slice(-4)}).`
        };
      }
    }

    const bank = BanxicoBanks.findByCode(receiverAccount.bankCode);
    const bankHit = bank && bank.keywords.some((kw) => normText.includes(BanxicoBanks.normalizeText(kw)));
    if (bankHit) {
      return {
        level: 'info',
        title: 'Banco receptor detectado',
        message: `El comprobante menciona a ${receiverAccount.bankName}, pero no se leyeron completos los dígitos de tu cuenta. Verifica antes de confirmar.`
      };
    }

    return {
      level: 'warn',
      title: 'No se detectó tu cuenta en la imagen',
      message: 'Confirma visualmente que el comprobante realmente corresponda a tu cuenta seleccionada.'
    };
  }

  function parseReceiptText(rawText, receiverAccount) {
    const dateRes = extractDate(rawText);
    const amountRes = extractAmount(rawText);
    const trackingRes = extractTrackingKey(rawText);
    const refRes = extractReference(rawText);
    const senderRes = detectSenderBank(rawText, trackingRes.value, receiverAccount);
    const matchCheck = checkAccountMatch(rawText, receiverAccount);

    const criterio = trackingRes.value ? 'clave_rastreo' : refRes.value ? 'referencia' : 'clave_rastreo';

    let detectedFields = 0;
    if (dateRes.value) detectedFields++;
    if (amountRes.value) detectedFields++;
    if (trackingRes.value || refRes.value) detectedFields++;
    if (senderRes.bank) detectedFields++;

    return {
      fecha: dateRes.value || todayIso(),
      fechaDetected: Boolean(dateRes.value),
      monto: amountRes.value,
      montoDetected: Boolean(amountRes.value),
      criterio,
      claveRastreo: trackingRes.value,
      claveDetected: Boolean(trackingRes.value),
      referencia: refRes.value,
      referenciaDetected: Boolean(refRes.value),
      bancoEmisorCode: senderRes.bank ? senderRes.bank.code : '',
      bancoEmisorName: senderRes.bank ? senderRes.bank.banxicoName : '',
      emisorDetected: Boolean(senderRes.bank),
      matchCheck,
      detectedFields,
      rawText: String(rawText || '').trim()
    };
  }

  global.ReceiptParser = {
    parseReceiptText,
    checkAccountMatch,
    todayIso
  };
})(window);
