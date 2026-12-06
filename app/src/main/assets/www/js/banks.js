/**
 * Catálogo de instituciones participantes en SPEI (Banxico)
 * Incluye nombres oficiales de Banxico, códigos SPEI, prefijos CLABE (3 dígitos),
 * sinónimos comunes en comprobantes bancarios y prefijos frecuentes de clave de rastreo.
 */
(function (global) {
  'use strict';

  const BANKS = [
    {
      code: '40012',
      banxicoName: 'BBVA MEXICO',
      displayName: 'BBVA México',
      clabePrefixes: ['012'],
      keywords: ['bbva', 'bancomer', 'bbva mexico', 'bbva bancomer'],
      trackingPrefixes: ['MBAN', 'BBVA', 'BNETBBVA']
    },
    {
      code: '40002',
      banxicoName: 'BANAMEX',
      displayName: 'Banamex / Citibanamex',
      clabePrefixes: ['002'],
      keywords: ['banamex', 'citibanamex', 'banco nacional de mexico', 'citi banamex'],
      trackingPrefixes: ['BNET', 'BNMX', 'CITI']
    },
    {
      code: '40014',
      banxicoName: 'SANTANDER',
      displayName: 'Santander',
      clabePrefixes: ['014'],
      keywords: ['santander', 'banco santander', 'supermovil', 'supernet'],
      trackingPrefixes: ['BSMX', 'SANT', '20']
    },
    {
      code: '40072',
      banxicoName: 'BANORTE',
      displayName: 'Banorte',
      clabePrefixes: ['072'],
      keywords: ['banorte', 'banco mercantil del norte', 'banorte movil'],
      trackingPrefixes: ['BNTE', 'BNOT']
    },
    {
      code: '40021',
      banxicoName: 'HSBC',
      displayName: 'HSBC México',
      clabePrefixes: ['021'],
      keywords: ['hsbc', 'hsbc mexico'],
      trackingPrefixes: ['HSBC']
    },
    {
      code: '40044',
      banxicoName: 'SCOTIABANK',
      displayName: 'Scotiabank',
      clabePrefixes: ['044'],
      keywords: ['scotiabank', 'scotia', 'inverlat'],
      trackingPrefixes: ['SCOT', 'MBSC']
    },
    {
      code: '40036',
      banxicoName: 'INBURSA',
      displayName: 'Inbursa',
      clabePrefixes: ['036'],
      keywords: ['inbursa', 'banco inbursa'],
      trackingPrefixes: ['INBU']
    },
    {
      code: '40127',
      banxicoName: 'AZTECA',
      displayName: 'Banco Azteca',
      clabePrefixes: ['127'],
      keywords: ['banco azteca', 'azteca', 'baz'],
      trackingPrefixes: ['AZTECA', 'BAZ', 'BAZT']
    },
    {
      code: '40137',
      banxicoName: 'BANCOPPEL',
      displayName: 'BanCoppel',
      clabePrefixes: ['137'],
      keywords: ['bancoppel', 'coppel'],
      trackingPrefixes: ['BCPL', 'COPP']
    },
    {
      code: '90722',
      banxicoName: 'MERCADO PAGO W',
      displayName: 'Mercado Pago',
      clabePrefixes: ['722'],
      keywords: ['mercado pago', 'mercadopago', 'mercado pago w', 'mpago'],
      trackingPrefixes: ['MP', 'MPAGO']
    },
    {
      code: '90638',
      banxicoName: 'NU MEXICO',
      displayName: 'Nu México',
      clabePrefixes: ['638'],
      keywords: ['nu mexico', 'nu financiera', 'cuenta nu', 'nubank', 'nu bank'],
      trackingPrefixes: ['NU', 'NUBK']
    },
    {
      code: '90646',
      banxicoName: 'STP',
      displayName: 'STP (Sistema de Transferencias y Pagos)',
      clabePrefixes: ['646'],
      keywords: ['stp', 'sistema de transferencias y pagos', 'fondeadora', 'albo', 'cuenca', 'dinn', 'clip'],
      trackingPrefixes: ['STP', 'SPEI']
    },
    {
      code: '90728',
      banxicoName: 'SPIN BY OXXO',
      displayName: 'Spin by OXXO',
      clabePrefixes: ['728'],
      keywords: ['spin by oxxo', 'spin oxxo', 'compropago', 'oxxo spin'],
      trackingPrefixes: ['SPIN']
    },
    {
      code: '40058',
      banxicoName: 'BANREGIO',
      displayName: 'Banregio / Hey Banco',
      clabePrefixes: ['058'],
      keywords: ['banregio', 'hey banco', 'heybanco', 'banco regional'],
      trackingPrefixes: ['BREG', 'HEY']
    },
    {
      code: '40030',
      banxicoName: 'BAJIO',
      displayName: 'BanBajío',
      clabePrefixes: ['030'],
      keywords: ['banbajio', 'bajio', 'banco del bajio'],
      trackingPrefixes: ['BBAJ', 'BAJI']
    },
    {
      code: '40062',
      banxicoName: 'AFIRME',
      displayName: 'Afirme',
      clabePrefixes: ['062'],
      keywords: ['afirme', 'banca afirme'],
      trackingPrefixes: ['AFIR']
    },
    {
      code: '40019',
      banxicoName: 'BANJERCITO',
      displayName: 'Banjército',
      clabePrefixes: ['019'],
      keywords: ['banjercito', 'ejercito', 'fuerza aerea y armada'],
      trackingPrefixes: ['BJRC']
    },
    {
      code: '40138',
      banxicoName: 'ABC CAPITAL',
      displayName: 'Ualá / ABC Capital',
      clabePrefixes: ['138'],
      keywords: ['uala', 'ualá', 'abc capital'],
      trackingPrefixes: ['UALA', 'ABCC']
    },
    {
      code: '90730',
      banxicoName: 'KLAR',
      displayName: 'Klar',
      clabePrefixes: ['730', '661'],
      keywords: ['klar', 'servicios financieros alternativos'],
      trackingPrefixes: ['KLAR']
    },
    {
      code: '90732',
      banxicoName: 'STORI',
      displayName: 'Stori',
      clabePrefixes: ['732'],
      keywords: ['stori', 'stori cuenta'],
      trackingPrefixes: ['STORI']
    },
    {
      code: '40130',
      banxicoName: 'COMPARTAMOS',
      displayName: 'Compartamos Banco',
      clabePrefixes: ['130'],
      keywords: ['compartamos', 'banco compartamos'],
      trackingPrefixes: ['COMP']
    },
    {
      code: '40166',
      banxicoName: 'BABIEN',
      displayName: 'Banco del Bienestar',
      clabePrefixes: ['166'],
      keywords: ['bienestar', 'banco del bienestar', 'bansefi', 'babien'],
      trackingPrefixes: ['BIEN', 'BABI']
    },
    {
      code: '40042',
      banxicoName: 'MIFEL',
      displayName: 'Banca Mifel',
      clabePrefixes: ['042'],
      keywords: ['mifel', 'banca mifel'],
      trackingPrefixes: ['MIFE']
    },
    {
      code: '40059',
      banxicoName: 'INVEX',
      displayName: 'Banco Invex',
      clabePrefixes: ['059'],
      keywords: ['invex', 'banco invex'],
      trackingPrefixes: ['INVE']
    },
    {
      code: '40060',
      banxicoName: 'BANSI',
      displayName: 'Bansí',
      clabePrefixes: ['060'],
      keywords: ['bansi', 'bansí'],
      trackingPrefixes: ['BANS']
    },
    {
      code: '40132',
      banxicoName: 'MULTIVA BANCO',
      displayName: 'Banco Multiva',
      clabePrefixes: ['132'],
      keywords: ['multiva', 'banco multiva'],
      trackingPrefixes: ['MULT']
    },
    {
      code: '40133',
      banxicoName: 'ACTINVER',
      displayName: 'Actinver',
      clabePrefixes: ['133'],
      keywords: ['actinver', 'banco actinver'],
      trackingPrefixes: ['ACTI']
    },
    {
      code: '40136',
      banxicoName: 'INTERCAM BANCO',
      displayName: 'Intercam Banco',
      clabePrefixes: ['136'],
      keywords: ['intercam'],
      trackingPrefixes: ['INTE']
    },
    {
      code: '40113',
      banxicoName: 'VE POR MAS',
      displayName: 'Ve por Más (BX+)',
      clabePrefixes: ['113'],
      keywords: ['ve por mas', 've por más', 'bx+'],
      trackingPrefixes: ['BXMS']
    },
    {
      code: '40143',
      banxicoName: 'CIBANCO',
      displayName: 'CIBanco',
      clabePrefixes: ['143'],
      keywords: ['cibanco', 'ci banco'],
      trackingPrefixes: ['CIBA']
    },
    {
      code: '40112',
      banxicoName: 'MONEX',
      displayName: 'Banco Monex',
      clabePrefixes: ['112'],
      keywords: ['monex'],
      trackingPrefixes: ['MONE']
    },
    {
      code: '40145',
      banxicoName: 'BBASE',
      displayName: 'Banco Base',
      clabePrefixes: ['145'],
      keywords: ['banco base', 'bbase'],
      trackingPrefixes: ['BASE']
    },
    {
      code: '40156',
      banxicoName: 'SABADELL',
      displayName: 'Banco Sabadell',
      clabePrefixes: ['156'],
      keywords: ['sabadell'],
      trackingPrefixes: ['SABA']
    },
    {
      code: '90710',
      banxicoName: 'NVIO',
      displayName: 'NVIO / Bitso',
      clabePrefixes: ['710'],
      keywords: ['nvio', 'bitso'],
      trackingPrefixes: ['NVIO']
    },
    {
      code: '90706',
      banxicoName: 'ARCUS',
      displayName: 'Arcus / Cashi',
      clabePrefixes: ['706'],
      keywords: ['arcus', 'cashi'],
      trackingPrefixes: ['ARCU']
    },
    {
      code: '90677',
      banxicoName: 'CAJA POP MEXICANA',
      displayName: 'Caja Popular Mexicana',
      clabePrefixes: ['677'],
      keywords: ['caja popular mexicana', 'caja pop mexicana'],
      trackingPrefixes: ['CPM']
    },
    {
      code: '90670',
      banxicoName: 'LIBERTAD',
      displayName: 'Libertad Servicios Financieros',
      clabePrefixes: ['670'],
      keywords: ['libertad servicios', 'caja libertad'],
      trackingPrefixes: ['LIBE']
    },
    {
      code: '90659',
      banxicoName: 'ASP INTEGRA OPC',
      displayName: 'Finsus / ASP Integra',
      clabePrefixes: ['659'],
      keywords: ['finsus', 'asp integra'],
      trackingPrefixes: ['FINS']
    },
    {
      code: '40159',
      banxicoName: 'BANK OF CHINA',
      displayName: 'Bank of China',
      clabePrefixes: ['159'],
      keywords: ['bank of china'],
      trackingPrefixes: []
    },
    {
      code: '40160',
      banxicoName: 'BINEO',
      displayName: 'Bineo',
      clabePrefixes: ['160'],
      keywords: ['bineo'],
      trackingPrefixes: ['BINE']
    },
    {
      code: '40161',
      banxicoName: 'OPENBANK',
      displayName: 'Openbank México',
      clabePrefixes: ['161'],
      keywords: ['openbank'],
      trackingPrefixes: ['OPEN']
    },
    {
      code: '90723',
      banxicoName: 'CUENCA',
      displayName: 'Cuenca',
      clabePrefixes: ['723'],
      keywords: ['cuenca'],
      trackingPrefixes: ['CUEN']
    },
    {
      code: '90699',
      banxicoName: 'FONDEADORA',
      displayName: 'Fondeadora',
      clabePrefixes: ['699'],
      keywords: ['fondeadora'],
      trackingPrefixes: ['FOND']
    },
    {
      code: '90721',
      banxicoName: 'ALBO',
      displayName: 'Albo',
      clabePrefixes: ['721'],
      keywords: ['albo'],
      trackingPrefixes: ['ALBO']
    },
    {
      code: '40128',
      banxicoName: 'AUTOFIN',
      displayName: 'Banco Autofin / Kapitaal',
      clabePrefixes: ['128'],
      keywords: ['autofin', 'kapital', 'kapitaal'],
      trackingPrefixes: ['AUTO']
    },
    {
      code: '40147',
      banxicoName: 'BANKAOOL',
      displayName: 'Bankaool',
      clabePrefixes: ['147'],
      keywords: ['bankaool'],
      trackingPrefixes: ['BKAO']
    },
    {
      code: '40150',
      banxicoName: 'INMOBILIARIO',
      displayName: 'Banco Inmobiliario Mexicano',
      clabePrefixes: ['150'],
      keywords: ['inmobiliario mexicano', 'bim'],
      trackingPrefixes: []
    },
    {
      code: '99999',
      banxicoName: 'OTRO BANCO',
      displayName: 'Otro banco / institución SPEI',
      clabePrefixes: [],
      keywords: [],
      trackingPrefixes: []
    }
  ];

  function normalizeText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function onlyDigits(str) {
    return String(str || '').replace(/\D+/g, '');
  }

  /**
   * Valida dígito verificador oficial de una CLABE mexicana de 18 dígitos.
   */
  function validateClabe(rawClabe) {
    const clabe = onlyDigits(rawClabe);
    if (clabe.length !== 18) {
      return { valid: false, reason: 'La CLABE debe tener exactamente 18 dígitos.' };
    }
    const weights = [3, 7, 1];
    let sum = 0;
    for (let i = 0; i < 17; i++) {
      sum += (parseInt(clabe[i], 10) * weights[i % 3]) % 10;
    }
    const control = (10 - (sum % 10)) % 10;
    const expected = parseInt(clabe[17], 10);
    if (control !== expected) {
      return {
        valid: false,
        reason: 'El dígito verificador de la CLABE no coincide; revisa que esté bien escrita.'
      };
    }
    return { valid: true, clabe };
  }

  function findByCode(code) {
    return BANKS.find((b) => b.code === String(code)) || null;
  }

  function findByBanxicoName(name) {
    const norm = normalizeText(name);
    if (!norm) return null;
    return (
      BANKS.find((b) => normalizeText(b.banxicoName) === norm) ||
      BANKS.find((b) => normalizeText(b.displayName) === norm) ||
      BANKS.find((b) => b.keywords.some((kw) => norm.includes(normalizeText(kw)))) ||
      null
    );
  }

  function findByClabe(rawClabe) {
    const digits = onlyDigits(rawClabe);
    if (digits.length < 3) return null;
    const prefix = digits.slice(0, 3);
    return BANKS.find((b) => b.clabePrefixes.includes(prefix)) || null;
  }

  function formatClabe(raw) {
    const d = onlyDigits(raw).slice(0, 18);
    if (!d) return '';
    return d.replace(/^(\d{3})(\d{0,3})(\d{0,11})(\d{0,1})$/, (_, a, b, c, e) =>
      [a, b, c, e].filter(Boolean).join(' ')
    );
  }

  function formatCard(raw) {
    const d = onlyDigits(raw).slice(0, 16);
    return d.replace(/(\d{4})(?=\d)/g, '$1 ');
  }

  function formatPhone(raw) {
    const d = onlyDigits(raw).slice(0, 10);
    if (d.length <= 2) return d;
    if (d.length <= 6) return `${d.slice(0, 2)} ${d.slice(2)}`;
    return `${d.slice(0, 2)} ${d.slice(2, 6)} ${d.slice(6)}`;
  }

  global.BanxicoBanks = {
    LIST: BANKS,
    normalizeText,
    onlyDigits,
    validateClabe,
    findByCode,
    findByBanxicoName,
    findByClabe,
    formatClabe,
    formatCard,
    formatPhone
  };
})(window);
