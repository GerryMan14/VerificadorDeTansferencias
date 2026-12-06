/**
 * Almacenamiento local persistente para ValidaSPEI.
 * Guarda cuentas receptoras, historial de verificaciones (con intentos de refresco)
 * y configuraciones del usuario 100% en el dispositivo (localStorage).
 */
(function (global) {
  'use strict';

  const STORAGE_KEYS = {
    ACCOUNTS: 'validaspei_accounts_v1',
    HISTORY: 'validaspei_history_v1',
    SETTINGS: 'validaspei_settings_v1'
  };

  const MAX_HISTORY_ITEMS = 120;

  function safeParse(raw, fallback) {
    try {
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function generateId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function getAccounts() {
    const list = safeParse(localStorage.getItem(STORAGE_KEYS.ACCOUNTS), []);
    return Array.isArray(list) ? list : [];
  }

  function saveAccounts(accounts) {
    localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(accounts));
  }

  function upsertAccount(accountData) {
    const accounts = getAccounts();
    const isNew = !accountData.id;
    const now = new Date().toISOString();

    let item;
    if (isNew) {
      item = {
        id: generateId('acc'),
        alias: accountData.alias || '',
        holderName: accountData.holderName || '',
        bankCode: accountData.bankCode,
        bankName: accountData.bankName,
        customBankName: accountData.customBankName || '',
        clabe: accountData.clabe || '',
        cardNumber: accountData.cardNumber || '',
        accountNumber: accountData.accountNumber || '',
        phoneNumber: accountData.phoneNumber || '',
        preferredCepMethod: accountData.preferredCepMethod || 'clabe',
        isDefault: accounts.length === 0 ? true : Boolean(accountData.isDefault),
        createdAt: now,
        updatedAt: now
      };
      if (item.isDefault) {
        accounts.forEach((a) => {
          a.isDefault = false;
        });
      }
      accounts.push(item);
    } else {
      const idx = accounts.findIndex((a) => a.id === accountData.id);
      if (idx === -1) return upsertAccount({ ...accountData, id: null });
      item = {
        ...accounts[idx],
        ...accountData,
        updatedAt: now
      };
      if (item.isDefault) {
        accounts.forEach((a) => {
          a.isDefault = false;
        });
        item.isDefault = true;
      }
      accounts[idx] = item;
    }

    if (!accounts.some((a) => a.isDefault) && accounts.length > 0) {
      accounts[0].isDefault = true;
    }

    saveAccounts(accounts);
    return item;
  }

  function setDefaultAccount(id) {
    const accounts = getAccounts();
    accounts.forEach((a) => {
      a.isDefault = a.id === id;
    });
    saveAccounts(accounts);
  }

  function deleteAccount(id) {
    const accounts = getAccounts().filter((a) => a.id !== id);
    if (accounts.length > 0 && !accounts.some((a) => a.isDefault)) {
      accounts[0].isDefault = true;
    }
    saveAccounts(accounts);
  }

  function getHistory() {
    const list = safeParse(localStorage.getItem(STORAGE_KEYS.HISTORY), []);
    return Array.isArray(list) ? list : [];
  }

  function saveHistory(items) {
    const trimmed = items.slice(0, MAX_HISTORY_ITEMS);
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(trimmed));
    } catch (err) {
      // Si se llena la cuota (p. ej. muchas miniaturas), removemos thumbnails de los más antiguos
      const slim = trimmed.map((item, idx) =>
        idx >= 15 ? { ...item, receiptThumbnail: '' } : item
      );
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(slim));
    }
  }

  function upsertHistoryRecord(record) {
    const list = getHistory();
    const now = new Date().toISOString();

    if (!record.id) {
      const created = {
        id: generateId('chk'),
        createdAt: now,
        updatedAt: now,
        lastCheckedAt: now,
        refreshCount: 1,
        status: record.status || 'pendiente', // pendiente | liquidado | no_encontrado | revisar
        accountId: record.accountId || '',
        accountLabel: record.accountLabel || '',
        sourceType: record.sourceType || 'manual', // camera | gallery | pdf | manual
        fileName: record.fileName || '',
        receiptThumbnail: record.receiptThumbnail || '',
        fecha: record.fecha || '', // YYYY-MM-DD
        criterio: record.criterio || 'clave_rastreo', // clave_rastreo | referencia
        claveRastreo: record.claveRastreo || '',
        referencia: record.referencia || '',
        bancoEmisorCode: record.bancoEmisorCode || '',
        bancoEmisorName: record.bancoEmisorName || '',
        bancoReceptorCode: record.bancoReceptorCode || '',
        bancoReceptorName: record.bancoReceptorName || '',
        cuentaBeneficiaria: record.cuentaBeneficiaria || '',
        cuentaMethod: record.cuentaMethod || 'clabe',
        monto: record.monto || '',
        notas: record.notas || '',
        matchCheck: record.matchCheck || null,
        cepXmlData: record.cepXmlData || null,
        cepXmlRaw: record.cepXmlRaw || ''
      };
      list.unshift(created);
      saveHistory(list);
      return created;
    }

    const idx = list.findIndex((r) => r.id === record.id);
    if (idx === -1) {
      return upsertHistoryRecord({ ...record, id: null });
    }
    const updated = {
      ...list[idx],
      ...record,
      updatedAt: now
    };
    list.splice(idx, 1);
    list.unshift(updated);
    saveHistory(list);
    return updated;
  }

  function deleteHistoryRecord(id) {
    const list = getHistory().filter((r) => r.id !== id);
    saveHistory(list);
  }

  function getSettings() {
    return safeParse(localStorage.getItem(STORAGE_KEYS.SETTINGS), {
      autoSaveHistory: true,
      cepMode: 'banxico_portal',
      geminiApiKey: '',
      geminiEnabled: false,
      geminiModel: 'auto'
    });
  }

  function saveSettings(partial) {
    const next = { ...getSettings(), ...partial };
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(next));
    return next;
  }

  function exportBackup() {
    return {
      app: 'ValidaSPEI',
      version: 1,
      exportedAt: new Date().toISOString(),
      accounts: getAccounts(),
      history: getHistory(),
      settings: getSettings()
    };
  }

  function importBackup(payload) {
    if (!payload || payload.app !== 'ValidaSPEI') {
      throw new Error('El archivo no corresponde a un respaldo válido de ValidaSPEI.');
    }
    if (Array.isArray(payload.accounts)) {
      saveAccounts(payload.accounts);
    }
    if (Array.isArray(payload.history)) {
      saveHistory(payload.history);
    }
    if (payload.settings && typeof payload.settings === 'object') {
      saveSettings(payload.settings);
    }
    return {
      accountsCount: getAccounts().length,
      historyCount: getHistory().length
    };
  }

  function clearAllData() {
    localStorage.removeItem(STORAGE_KEYS.ACCOUNTS);
    localStorage.removeItem(STORAGE_KEYS.HISTORY);
    localStorage.removeItem(STORAGE_KEYS.SETTINGS);
  }

  global.ValidaStorage = {
    getAccounts,
    upsertAccount,
    setDefaultAccount,
    deleteAccount,
    getHistory,
    upsertHistoryRecord,
    deleteHistoryRecord,
    getSettings,
    saveSettings,
    exportBackup,
    importBackup,
    clearAllData
  };
})(window);
