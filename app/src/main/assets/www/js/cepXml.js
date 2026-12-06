/**
 * Lector local de Comprobante Electrónico de Pago (CEP) oficial de Banxico en formato XML
 * + Generador local opcional de resumen PDF usando jsPDF.
 */
(function (global) {
  'use strict';

  function getAttrAny(el, names) {
    if (!el) return '';
    for (const name of names) {
      const val = el.getAttribute(name);
      if (val !== null && val !== '') return val.trim();
    }
    // Búsqueda insensible a mayúsculas
    const lowerMap = {};
    for (const attr of Array.from(el.attributes || [])) {
      lowerMap[attr.name.toLowerCase()] = attr.value;
    }
    for (const name of names) {
      const hit = lowerMap[name.toLowerCase()];
      if (hit !== undefined && hit !== '') return hit.trim();
    }
    return '';
  }

  function findFirstEl(doc, tagNames) {
    for (const tag of tagNames) {
      const list = doc.getElementsByTagName(tag);
      if (list && list.length > 0) return list[0];
    }
    // Búsqueda sin namespace
    const all = doc.getElementsByTagName('*');
    const targets = tagNames.map((t) => t.toLowerCase());
    for (const node of all) {
      const local = (node.localName || node.tagName || '').toLowerCase();
      if (targets.includes(local)) return node;
    }
    return null;
  }

  function formatBanxicoDateStr(raw) {
    const s = String(raw || '').trim();
    // YYYYMMDD -> DD/MM/YYYY
    if (/^\d{8}$/.test(s)) {
      return `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}`;
    }
    return s;
  }

  function formatBanxicoTimeStr(raw) {
    const s = String(raw || '').trim();
    if (/^\d{6}$/.test(s)) {
      return `${s.slice(0, 2)}:${s.slice(2, 4)}:${s.slice(4, 6)}`;
    }
    return s;
  }

  function parseCepXml(xmlString) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(xmlString || ''), 'application/xml');
    const parseErr = doc.getElementsByTagName('parsererror');
    if (parseErr && parseErr.length > 0) {
      throw new Error('El archivo no es un XML válido.');
    }

    const root = findFirstEl(doc, ['SPEI_Tercero', 'CEP', 'Comprobante']) || doc.documentElement;
    const ordenante = findFirstEl(doc, ['Ordenante']);
    const beneficiario = findFirstEl(doc, ['Beneficiario']);

    if (!root) {
      throw new Error('No se encontró estructura de comprobante CEP en el XML.');
    }

    const data = {
      fechaOperacion: formatBanxicoDateStr(getAttrAny(root, ['FechaOperacion', 'fechaOperacion'])),
      hora: formatBanxicoTimeStr(getAttrAny(root, ['Hora', 'hora'])),
      fechaAbono: formatBanxicoDateStr(getAttrAny(root, ['FechaAbono', 'fechaAbono'])),
      claveRastreo: getAttrAny(root, ['ClaveRastreo', 'claveRastreo']),
      claveSPEI: getAttrAny(root, ['ClaveSPEI', 'claveSPEI']),
      numeroCertificado: getAttrAny(root, ['numeroCertificado', 'NumeroCertificado']),
      cadenaCDA: getAttrAny(root, ['cadenaCDA', 'CadenaCDA']),
      sello: getAttrAny(root, ['sello', 'Sello']),
      ordenanteBanco: getAttrAny(ordenante, ['BancoEmisor', 'bancoEmisor']) || getAttrAny(root, ['BancoEmisor']),
      ordenanteNombre: getAttrAny(ordenante, ['Nombre', 'nombre']),
      ordenanteCuenta: getAttrAny(ordenante, ['Cuenta', 'cuenta']),
      ordenanteRfc: getAttrAny(ordenante, ['RFC', 'rfc']),
      beneficiarioBanco: getAttrAny(beneficiario, ['BancoReceptor', 'bancoReceptor']) || getAttrAny(root, ['BancoReceptor']),
      beneficiarioNombre: getAttrAny(beneficiario, ['Nombre', 'nombre']),
      beneficiarioCuenta: getAttrAny(beneficiario, ['Cuenta', 'cuenta']),
      beneficiarioRfc: getAttrAny(beneficiario, ['RFC', 'rfc']),
      concepto: getAttrAny(beneficiario, ['Concepto', 'concepto']) || getAttrAny(root, ['Concepto']),
      montoPago: getAttrAny(beneficiario, ['MontoPago', 'montoPago']) || getAttrAny(root, ['MontoPago', 'Monto']),
      iva: getAttrAny(beneficiario, ['IVA', 'iva']),
      referencia: getAttrAny(beneficiario, ['NumeroReferencia', 'Referencia']) || getAttrAny(root, ['NumeroReferencia'])
    };

    if (!data.claveRastreo && !data.montoPago && !data.beneficiarioCuenta) {
      throw new Error('El XML no parece ser un Comprobante Electrónico de Pago (CEP) de Banxico.');
    }

    return data;
  }

  function downloadSummaryPdf(record) {
    if (!global.jspdf || !global.jspdf.jsPDF) {
      throw new Error('La librería jsPDF no está disponible.');
    }
    const { jsPDF } = global.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

    const statusLabels = {
      liquidado: 'LIQUIDADO (Confirmado en Banxico)',
      pendiente: 'PENDIENTE DE CONFIRMACIÓN',
      no_encontrado: 'NO ENCONTRADO / REVISAR',
      revisar: 'POR REVISAR'
    };

    // Encabezado
    doc.setFillColor(11, 110, 79);
    doc.rect(0, 0, 210, 28, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.text('ValidaSPEI — Resumen de Verificación SPEI', 14, 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Generado el ${new Date().toLocaleString('es-MX')} · Fuente: Portal Banxico CEP`, 14, 21);

    doc.setTextColor(15, 23, 42);
    let y = 38;

    const addRow = (label, value) => {
      if (!value) return;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(71, 85, 105);
      doc.text(label, 14, y);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      const split = doc.splitTextToSize(String(value), 122);
      doc.text(split, 74, y);
      y += Math.max(7, split.length * 5.5 + 2);
    };

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('Datos de la Transferencia', 14, y);
    y += 8;

    addRow('Estado:', statusLabels[record.status] || record.status);
    addRow('Monto:', record.monto ? `$${Number(record.monto).toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN` : '—');
    addRow('Fecha de pago:', record.fecha || '—');
    addRow('Clave de rastreo:', record.claveRastreo || '—');
    if (record.referencia) addRow('Número de referencia:', record.referencia);
    addRow('Banco emisor:', record.bancoEmisorName || '—');
    addRow('Banco receptor:', record.bancoReceptorName || '—');
    addRow('Cuenta beneficiaria:', record.cuentaBeneficiaria || '—');
    if (record.notas) addRow('Nota / Referencia:', record.notas);
    addRow('Consultas / refrescos:', `${record.refreshCount || 1} (última: ${new Date(record.lastCheckedAt || Date.now()).toLocaleString('es-MX')})`);

    if (record.cepXmlData) {
      const cep = record.cepXmlData;
      y += 4;
      doc.setDrawColor(16, 185, 129);
      doc.line(14, y, 196, y);
      y += 8;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(11, 110, 79);
      doc.text('Datos del Comprobante Electrónico de Pago (CEP XML Banxico)', 14, y);
      y += 8;

      addRow('Fecha / Hora CEP:', [cep.fechaOperacion, cep.hora].filter(Boolean).join(' · '));
      addRow('Ordenante:', cep.ordenanteNombre);
      addRow('Banco / Cuenta ordenante:', [cep.ordenanteBanco, cep.ordenanteCuenta].filter(Boolean).join(' · '));
      addRow('Beneficiario:', cep.beneficiarioNombre);
      addRow('Banco / Cuenta destino:', [cep.beneficiarioBanco, cep.beneficiarioCuenta].filter(Boolean).join(' · '));
      addRow('Concepto de pago:', cep.concepto);
      addRow('Monto CEP:', cep.montoPago ? `$${cep.montoPago} MXN` : '');
      addRow('Certificado Banxico:', cep.numeroCertificado);
      if (cep.sello) {
        addRow('Sello digital:', cep.sello.slice(0, 96) + (cep.sello.length > 96 ? '...' : ''));
      }
    }

    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Este resumen fue generado localmente por ValidaSPEI. La validez fiscal y oficial corresponde al CEP emitido por Banxico (banxico.org.mx/cep).',
      14,
      284
    );

    const safeKey = (record.claveRastreo || record.referencia || 'SPEI').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20);
    doc.save(`ValidaSPEI_${safeKey}_${record.fecha || 'resumen'}.pdf`);
  }

  global.CepXmlTools = {
    parseCepXml,
    downloadSummaryPdf
  };
})(window);
