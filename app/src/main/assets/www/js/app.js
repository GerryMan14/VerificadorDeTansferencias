/**
 * ValidaSPEI — Controlador principal de la aplicación PWA móvil.
 */
(function () {
  'use strict';

  const state = {
    activeView: 'verify',
    selectedAccountId: '',
    selectedCepMethod: 'clabe', // clabe | cardNumber | phoneNumber
    lastUploadedFile: null,
    lastFullPreviewUrl: '',
    lastThumbnailUrl: '',
    lastSourceType: 'manual',
    lastFileName: '',
    lastRawText: '',
    lastMatchCheck: null,
    activeRecordId: null,
    activeStatus: 'pendiente',
    activeRefreshCount: 1,
    activeLastCheckedAt: null,
    activeCepXmlData: null,
    activeCepXmlRaw: '',
    copiedKeys: new Set(),
    historyFilter: 'all',
    historyQuery: '',
    editingAccountId: null
  };

  // ==================== UTILIDADES UI ====================
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  async function copyToClipboard(text, label) {
    const val = String(text || '').trim();
    if (!val) {
      showToast('Dato vacío — nada que copiar');
      return false;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(val);
      } else {
        const ta = document.createElement('textarea');
        ta.value = val;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      if (label) showToast(`${label} copiado ✓`);
      return true;
    } catch (_) {
      showToast('No se pudo copiar automáticamente; selecciónalo manualmente.');
      return false;
    }
  }

  function isoToBanxicoDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
    const [y, m, d] = iso.split('-');
    return `${d}-${m}-${y}`;
  }

  function formatMoneyDisplay(val) {
    const num = Number(String(val || '').replace(/,/g, ''));
    if (!Number.isFinite(num) || num <= 0) return '—';
    return `$${num.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function normalizeAmountInput(raw) {
    const clean = String(raw || '').replace(/[^\d.,]/g, '').replace(/,/g, '');
    const num = Number(clean);
    if (!Number.isFinite(num) || num <= 0) return '';
    return num.toFixed(2);
  }

  function formatRelativeTime(iso) {
    if (!iso) return 'ahora mismo';
    const diffMs = Date.now() - new Date(iso).getTime();
    const min = Math.floor(diffMs / 60000);
    if (min < 1) return 'hace unos segundos';
    if (min < 60) return `hace ${min} min`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `hace ${hrs} h`;
    return new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  function statusInfo(status) {
    switch (status) {
      case 'liquidado':
        return { label: '✅ Liquidado', cls: 'badge-liquidado' };
      case 'no_encontrado':
        return { label: '❌ No encontrado', cls: 'badge-no_encontrado' };
      case 'revisar':
        return { label: '⚠️ Revisar', cls: 'badge-revisar' };
      default:
        return { label: '⏳ Pendiente', cls: 'badge-pendiente' };
    }
  }

  function populateBankSelect(selectEl, includePlaceholder, selectedCode) {
    if (!selectEl) return;
    const opts = [];
    if (includePlaceholder) {
      opts.push('<option value="">— Selecciona un banco —</option>');
    }
    BanxicoBanks.LIST.forEach((b) => {
      const sel = b.code === selectedCode ? ' selected' : '';
      opts.push(`<option value="${escapeHtml(b.code)}"${sel}>${escapeHtml(b.displayName)} (${escapeHtml(b.banxicoName)})</option>`);
    });
    selectEl.innerHTML = opts.join('');
  }

  function getAccountCepMethods(account) {
    if (!account) return [];
    const methods = [];
    if (account.clabe) {
      methods.push({ key: 'clabe', label: 'CLABE (18)', value: account.clabe, short: `CLABE ••••${account.clabe.slice(-4)}` });
    }
    if (account.cardNumber) {
      methods.push({ key: 'cardNumber', label: 'Tarjeta (16)', value: account.cardNumber, short: `Tarjeta ••••${account.cardNumber.slice(-4)}` });
    }
    if (account.phoneNumber) {
      methods.push({ key: 'phoneNumber', label: 'Celular Dimo (10)', value: account.phoneNumber, short: `Cel ••••${account.phoneNumber.slice(-4)}` });
    }
    return methods;
  }

  function getSelectedAccount() {
    const accounts = ValidaStorage.getAccounts();
    if (!accounts.length) return null;
    let found = accounts.find((a) => a.id === state.selectedAccountId);
    if (!found) {
      found = accounts.find((a) => a.isDefault) || accounts[0];
      state.selectedAccountId = found.id;
    }
    return found;
  }

  function getActiveAccountBeneficiaryDigits(account) {
    const methods = getAccountCepMethods(account);
    if (!methods.length) return { digits: '', method: '' };
    const chosen = methods.find((m) => m.key === state.selectedCepMethod) ||
      methods.find((m) => m.key === account.preferredCepMethod) ||
      methods[0];
    state.selectedCepMethod = chosen.key;
    return { digits: chosen.value, method: chosen.key };
  }

  // ==================== NAVEGACIÓN ====================
  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll('.view-panel').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `view-${viewName}`);
    });
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    if (viewName === 'verify') renderVerifyHeaderAndAccounts();
    if (viewName === 'accounts') renderAccountsTab();
    if (viewName === 'history') renderHistoryTab();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ==================== FORMULARIO DE CUENTA (ONBOARDING Y MODAL) ====================
  function renderAccountForm(mountEl, accountToEdit, onSaved) {
    const isEdit = Boolean(accountToEdit);
    const acc = accountToEdit || {};
    const prefix = isEdit ? 'edit' : mountEl.id === 'onboardingFormMount' ? 'onb' : 'new';

    mountEl.innerHTML = `
      <form class="form-grid" id="accForm_${prefix}" novalidate>
        <div class="field">
          <label for="fBank_${prefix}">
            Banco receptor *
            <span class="label-tag">Banxico SPEI</span>
          </label>
          <select id="fBank_${prefix}" required></select>
        </div>

        <div class="field ${acc.bankCode === '99999' ? '' : 'hidden'}" id="fCustomBankWrap_${prefix}">
          <label for="fCustomBank_${prefix}">Nombre del banco en Banxico</label>
          <input type="text" id="fCustomBank_${prefix}" value="${escapeHtml(acc.customBankName || '')}" placeholder="Ej. BANCO DEL BIENESTAR" />
        </div>

        <div class="form-row-2">
          <div class="field">
            <label for="fAlias_${prefix}">Alias de la cuenta</label>
            <input type="text" id="fAlias_${prefix}" value="${escapeHtml(acc.alias || '')}" placeholder="Ej. Negocio / Personal" />
          </div>
          <div class="field">
            <label for="fHolder_${prefix}">Nombre del titular</label>
            <input type="text" id="fHolder_${prefix}" value="${escapeHtml(acc.holderName || '')}" placeholder="Opcional (para compartir)" />
          </div>
        </div>

        <div class="alert alert-info" style="margin:2px 0">
          <span>💡</span>
          <div>
            Agrega <strong>uno o más</strong> de tus datos abajo. Si escribes tu <strong>CLABE (18 dígitos)</strong>,
            detectamos tu banco automáticamente.
          </div>
        </div>

        <div class="field">
          <label for="fClabe_${prefix}">
            Cuenta CLABE (18 dígitos)
            <span class="label-tag cep-ok">Aceptado en Banxico</span>
          </label>
          <input type="tel" inputmode="numeric" id="fClabe_${prefix}" class="mono-input" maxlength="22"
            value="${escapeHtml(BanxicoBanks.formatClabe(acc.clabe || ''))}"
            placeholder="012 180 00123456789 0" autocomplete="off" />
          <div id="fClabeFb_${prefix}" class="field-feedback"></div>
        </div>

        <div class="field">
          <label for="fCard_${prefix}">
            Número de tarjeta de débito (16 dígitos)
            <span class="label-tag cep-ok">Aceptado en Banxico</span>
          </label>
          <input type="tel" inputmode="numeric" id="fCard_${prefix}" class="mono-input" maxlength="19"
            value="${escapeHtml(BanxicoBanks.formatCard(acc.cardNumber || ''))}"
            placeholder="4152 3130 0000 0000" autocomplete="off" />
          <div id="fCardFb_${prefix}" class="field-feedback"></div>
        </div>

        <div class="form-row-2">
          <div class="field">
            <label for="fAccNum_${prefix}">
              Núm. de cuenta banco
              <span class="label-tag">Para compartir</span>
            </label>
            <input type="tel" inputmode="numeric" id="fAccNum_${prefix}" class="mono-input" maxlength="16"
              value="${escapeHtml(acc.accountNumber || '')}"
              placeholder="Ej. 0123456789" autocomplete="off" />
          </div>
          <div class="field">
            <label for="fPhone_${prefix}">
              Celular Dimo (10 dígitos)
              <span class="label-tag cep-ok">Banxico</span>
            </label>
            <input type="tel" inputmode="numeric" id="fPhone_${prefix}" class="mono-input" maxlength="12"
              value="${escapeHtml(BanxicoBanks.formatPhone(acc.phoneNumber || ''))}"
              placeholder="55 1234 5678" autocomplete="off" />
          </div>
        </div>

        <label class="checkbox-row">
          <input type="checkbox" id="fDefault_${prefix}" ${acc.isDefault || ValidaStorage.getAccounts().length === 0 ? 'checked' : ''} />
          <span>Usar como cuenta principal por defecto</span>
        </label>

        <div id="fFormErr_${prefix}" class="alert alert-err hidden" style="margin-bottom:0"></div>

        <button type="submit" class="btn btn-primary btn-block">
          ${isEdit ? '💾 Guardar cambios' : '✅ Guardar mi cuenta y continuar'}
        </button>
      </form>
    `;

    const bankSel = $(`fBank_${prefix}`);
    const customWrap = $(`fCustomBankWrap_${prefix}`);
    const clabeInput = $(`fClabe_${prefix}`);
    const clabeFb = $(`fClabeFb_${prefix}`);
    const cardInput = $(`fCard_${prefix}`);
    const cardFb = $(`fCardFb_${prefix}`);
    const phoneInput = $(`fPhone_${prefix}`);
    const formErr = $(`fFormErr_${prefix}`);

    populateBankSelect(bankSel, true, acc.bankCode || '');

    bankSel.addEventListener('change', () => {
      customWrap.classList.toggle('hidden', bankSel.value !== '99999');
    });

    clabeInput.addEventListener('input', () => {
      const digits = BanxicoBanks.onlyDigits(clabeInput.value).slice(0, 18);
      clabeInput.value = BanxicoBanks.formatClabe(digits);

      if (digits.length >= 3) {
        const autoBank = BanxicoBanks.findByClabe(digits);
        if (autoBank && (!bankSel.value || bankSel.dataset.autoPicked === '1')) {
          bankSel.value = autoBank.code;
          bankSel.dataset.autoPicked = '1';
          customWrap.classList.add('hidden');
        }
      }

      if (!digits.length) {
        clabeFb.textContent = '';
        clabeFb.className = 'field-feedback';
      } else if (digits.length < 18) {
        const autoBank = BanxicoBanks.findByClabe(digits);
        clabeFb.textContent = `${digits.length}/18 dígitos${autoBank ? ` · Banco detectado: ${autoBank.displayName}` : ''}`;
        clabeFb.className = 'field-feedback warn';
      } else {
        const res = BanxicoBanks.validateClabe(digits);
        const autoBank = BanxicoBanks.findByClabe(digits);
        if (res.valid) {
          clabeFb.textContent = `✓ CLABE válida${autoBank ? ` (${autoBank.displayName})` : ''}`;
          clabeFb.className = 'field-feedback ok';
        } else {
          clabeFb.textContent = `⚠️ ${res.reason}`;
          clabeFb.className = 'field-feedback err';
        }
      }
    });

    bankSel.addEventListener('change', () => {
      bankSel.dataset.autoPicked = '0';
    });

    cardInput.addEventListener('input', () => {
      const digits = BanxicoBanks.onlyDigits(cardInput.value).slice(0, 16);
      cardInput.value = BanxicoBanks.formatCard(digits);
      if (!digits.length) {
        cardFb.textContent = '';
        cardFb.className = 'field-feedback';
      } else if (digits.length < 16) {
        cardFb.textContent = `${digits.length}/16 dígitos`;
        cardFb.className = 'field-feedback warn';
      } else {
        cardFb.textContent = '✓ 16 dígitos completos';
        cardFb.className = 'field-feedback ok';
      }
    });

    phoneInput.addEventListener('input', () => {
      const digits = BanxicoBanks.onlyDigits(phoneInput.value).slice(0, 10);
      phoneInput.value = BanxicoBanks.formatPhone(digits);
    });

    $(`accForm_${prefix}`).addEventListener('submit', (e) => {
      e.preventDefault();
      formErr.classList.add('hidden');

      const bankCode = bankSel.value;
      const bankObj = BanxicoBanks.findByCode(bankCode);
      const customBankName = ($(`fCustomBank_${prefix}`).value || '').trim().toUpperCase();
      const clabe = BanxicoBanks.onlyDigits(clabeInput.value);
      const cardNumber = BanxicoBanks.onlyDigits(cardInput.value);
      const accountNumber = BanxicoBanks.onlyDigits($(`fAccNum_${prefix}`).value);
      const phoneNumber = BanxicoBanks.onlyDigits(phoneInput.value);

      if (!bankCode || !bankObj) {
        formErr.textContent = 'Selecciona el banco donde recibes las transferencias.';
        formErr.classList.remove('hidden');
        return;
      }
      if (bankCode === '99999' && !customBankName) {
        formErr.textContent = 'Escribe el nombre del banco receptor.';
        formErr.classList.remove('hidden');
        return;
      }
      if (!clabe && !cardNumber && !accountNumber && !phoneNumber) {
        formErr.textContent = 'Agrega al menos un dato: CLABE, número de tarjeta, cuenta bancaria o celular.';
        formErr.classList.remove('hidden');
        return;
      }
      if (clabe && clabe.length !== 18) {
        formErr.textContent = 'La CLABE debe tener 18 dígitos exactos (o déjala vacía).';
        formErr.classList.remove('hidden');
        return;
      }
      if (cardNumber && cardNumber.length !== 16) {
        formErr.textContent = 'El número de tarjeta debe tener 16 dígitos exactos (o déjalo vacío).';
        formErr.classList.remove('hidden');
        return;
      }
      if (phoneNumber && phoneNumber.length !== 10) {
        formErr.textContent = 'El celular Dimo debe tener 10 dígitos exactos (o déjalo vacío).';
        formErr.classList.remove('hidden');
        return;
      }

      const preferredCepMethod = clabe ? 'clabe' : cardNumber ? 'cardNumber' : phoneNumber ? 'phoneNumber' : '';

      const saved = ValidaStorage.upsertAccount({
        id: acc.id || null,
        bankCode,
        bankName: bankCode === '99999' ? customBankName : bankObj.banxicoName,
        customBankName,
        alias: ($(`fAlias_${prefix}`).value || '').trim(),
        holderName: ($(`fHolder_${prefix}`).value || '').trim(),
        clabe,
        cardNumber,
        accountNumber,
        phoneNumber,
        preferredCepMethod,
        isDefault: $(`fDefault_${prefix}`).checked
      });

      state.selectedAccountId = saved.id;
      if (preferredCepMethod) state.selectedCepMethod = preferredCepMethod;

      showToast(isEdit ? 'Cuenta actualizada ✓' : '¡Cuenta guardada correctamente! ✓');
      if (typeof onSaved === 'function') onSaved(saved);
    });
  }

  function openAccountModal(accountToEdit) {
    state.editingAccountId = accountToEdit ? accountToEdit.id : null;
    $('accountModalTitle').textContent = accountToEdit ? 'Editar cuenta' : 'Agregar nueva cuenta';
    renderAccountForm($('accountModalFormMount'), accountToEdit, () => {
      closeAccountModal();
      renderVerifyHeaderAndAccounts();
      renderAccountsTab();
    });
    $('accountModal').classList.add('open');
  }

  function closeAccountModal() {
    $('accountModal').classList.remove('open');
  }

  // ==================== VISTA VERIFICAR ====================
  function renderVerifyHeaderAndAccounts() {
    const accounts = ValidaStorage.getAccounts();
    const hasAccounts = accounts.length > 0;

    $('onboardingBlock').classList.toggle('hidden', hasAccounts);
    $('verifyFlowBlock').classList.toggle('hidden', !hasAccounts);

    if (!hasAccounts) {
      renderAccountForm($('onboardingFormMount'), null, () => {
        renderVerifyHeaderAndAccounts();
      });
      return;
    }

    const selected = getSelectedAccount();
    const listEl = $('verifyAccountSelector');

    listEl.innerHTML = accounts
      .map((acc) => {
        const isSel = acc.id === selected.id;
        const methods = getAccountCepMethods(acc);
        const primaryDigits = methods[0]
          ? methods[0].short
          : acc.accountNumber
            ? `Cta ••••${acc.accountNumber.slice(-4)}`
            : 'Sin dígitos';
        const bankDisplay = (BanxicoBanks.findByCode(acc.bankCode) || {}).displayName || acc.bankName;

        return `
          <button type="button" class="account-chip ${isSel ? 'selected' : ''}" data-acc-id="${escapeHtml(acc.id)}">
            <div class="account-chip-top">
              <span class="account-chip-bank">${escapeHtml(bankDisplay)}</span>
              ${acc.isDefault ? '<span class="badge badge-default">Principal</span>' : ''}
            </div>
            <div class="account-chip-alias">${escapeHtml(acc.alias || acc.holderName || acc.bankName)}</div>
            <div class="account-chip-digits">${escapeHtml(primaryDigits)}</div>
          </button>
        `;
      })
      .join('');

    listEl.querySelectorAll('.account-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedAccountId = btn.dataset.accId;
        const nextAcc = getSelectedAccount();
        const methods = getAccountCepMethods(nextAcc);
        if (methods.length) state.selectedCepMethod = methods[0].key;
        renderVerifyHeaderAndAccounts();
        syncReceiverIntoVerifyForm();
      });
    });

    // Selector de método Banxico si la cuenta tiene más de 1 (ej. CLABE + Tarjeta)
    const methods = getAccountCepMethods(selected);
    const pickerWrap = $('verifyMethodPicker');
    const pillsEl = $('verifyMethodPills');
    const warnEl = $('verifyAccountWarning');

    warnEl.classList.toggle('hidden', methods.length > 0);
    if (methods.length > 1) {
      pickerWrap.classList.remove('hidden');
      const activeInfo = getActiveAccountBeneficiaryDigits(selected);
      pillsEl.innerHTML = methods
        .map(
          (m) => `
          <button type="button" class="method-pill ${m.key === activeInfo.method ? 'active' : ''}" data-method="${m.key}">
            ${escapeHtml(m.short)}
          </button>`
        )
        .join('');
      pillsEl.querySelectorAll('.method-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.selectedCepMethod = btn.dataset.method;
          renderVerifyHeaderAndAccounts();
          syncReceiverIntoVerifyForm();
        });
      });
    } else {
      pickerWrap.classList.add('hidden');
      getActiveAccountBeneficiaryDigits(selected);
    }

    syncReceiverIntoVerifyForm();
  }

  function syncReceiverIntoVerifyForm() {
    const selected = getSelectedAccount();
    if (!selected) return;
    const { digits } = getActiveAccountBeneficiaryDigits(selected);

    if ($('vBancoReceptor')) {
      $('vBancoReceptor').value = selected.bankCode;
    }
    if ($('vCuentaBeneficiaria')) {
      $('vCuentaBeneficiaria').value = digits;
    }

    if (state.lastRawText) {
      const match = ReceiptParser.checkAccountMatch(state.lastRawText, selected);
      state.lastMatchCheck = match;
      renderAccountMatchAlert(match);
    }

    if (!$('banxicoCard').classList.contains('hidden')) {
      renderBanxicoAssistantFromForm();
    }
  }

  function renderAccountMatchAlert(match) {
    const el = $('accountMatchAlert');
    if (!match) {
      el.classList.add('hidden');
      return;
    }
    const cls = match.level === 'ok' ? 'alert-ok' : match.level === 'info' ? 'alert-info' : 'alert-warn';
    const icon = match.level === 'ok' ? '✅' : match.level === 'info' ? 'ℹ️' : '⚠️';
    el.className = `alert ${cls}`;
    el.innerHTML = `<span>${icon}</span><div><strong>${escapeHtml(match.title)}:</strong> ${escapeHtml(match.message)}</div>`;
  }

  function setProgress(visible, label, pct) {
    const box = $('analysisProgress');
    box.classList.toggle('hidden', !visible);
    if (!visible) return;
    $('progressLabel').textContent = label || 'Analizando...';
    const safePct = Math.max(0, Math.min(100, pct != null ? pct : 0));
    $('progressPct').textContent = `${safePct}%`;
    $('progressFill').style.width = `${safePct}%`;
  }

  function toggleCriterioFields() {
    const crit = $('vCriterio').value;
    $('fieldClaveRastreo').classList.toggle('hidden', crit !== 'clave_rastreo');
    $('fieldReferencia').classList.toggle('hidden', crit !== 'referencia');
  }

  function isAndroidAppBridgeAvailable() {
    return Boolean(window.AndroidBanxico && typeof window.AndroidBanxico.openPrefilledBanxico === 'function');
  }

  function isGeminiActive() {
    const s = ValidaStorage.getSettings();
    return Boolean(s.geminiEnabled && s.geminiApiKey && String(s.geminiApiKey).trim().length >= 15);
  }

  function refreshEngineBadges() {
    const badge = $('headerModeBadge');
    const hint = $('uploadEngineHint');
    const stBadge = $('geminiStatusBadge');
    const usingGemini = isGeminiActive();
    const inAndroid = isAndroidAppBridgeAvailable();

    if (badge) {
      if (inAndroid) {
        badge.textContent = usingGemini ? 'APK · Gemini IA' : 'APK · Banxico Auto';
      } else {
        badge.textContent = usingGemini ? '✨ Gemini IA' : '100% Local';
      }
    }
    if (hint) {
      hint.textContent = usingGemini
        ? '✨ Lector Gemini IA activo (con respaldo OCR local automático si no hay conexión).'
        : 'Analizamos la imagen o PDF directamente en tu celular (100% local y gratis). Puedes activar Gemini IA gratis en Ajustes.';
    }
    if (stBadge) {
      stBadge.textContent = usingGemini ? '✨ Activo' : 'Desactivado';
      stBadge.className = usingGemini ? 'badge badge-liquidado' : 'badge badge-default';
    }

    if ($('androidPrefillBlock') && $('webPortalBlock')) {
      $('androidPrefillBlock').classList.toggle('hidden', !inAndroid);
      $('webPortalBlock').classList.toggle('hidden', inAndroid);
      if ($('banxicoCopyWrap')) {
        $('banxicoCopyWrap').classList.toggle('hidden', inAndroid);
      }
    }
  }

  function renderGeminiSettingsUI() {
    const s = ValidaStorage.getSettings();
    if ($('sGeminiKey')) $('sGeminiKey').value = s.geminiApiKey || '';
    if ($('sGeminiEnabled')) $('sGeminiEnabled').checked = Boolean(s.geminiEnabled && s.geminiApiKey);
    refreshEngineBadges();
  }

  function openAndroidPrefilledBanxico(isRefresh) {
    const payload = readVerifyFormPayload();
    if (!payload.fecha) {
      showToast('Selecciona la fecha del pago.');
      return;
    }
    if (payload.criterio === 'clave_rastreo' && !payload.claveRastreo) {
      showToast('Falta la clave de rastreo (o cambia el criterio a Número de referencia).');
      return;
    }
    if (payload.criterio === 'referencia' && !payload.referencia) {
      showToast('Falta el número de referencia.');
      return;
    }
    if (!payload.bancoEmisorName) {
      showToast('Selecciona el banco emisor (quien te transfirió).');
      return;
    }

    if (isRefresh) {
      state.activeRefreshCount = (state.activeRefreshCount || 1) + 1;
      state.activeLastCheckedAt = new Date().toISOString();
      payload.refreshCount = state.activeRefreshCount;
      payload.lastCheckedAt = state.activeLastCheckedAt;
    }
    const saved = ValidaStorage.upsertHistoryRecord(payload);
    state.activeRecordId = saved.id;
    renderBanxicoAssistantFromForm();

    const banxicoData = {
      fechaIso: payload.fecha,
      fechaBanxico: isoToBanxicoDate(payload.fecha),
      tipoCriterio: payload.criterio === 'referencia' ? 'R' : 'T',
      criterioValor: payload.criterio === 'referencia' ? payload.referencia : payload.claveRastreo,
      emisorCode: payload.bancoEmisorCode,
      emisorName: payload.bancoEmisorName,
      receptorCode: payload.bancoReceptorCode,
      receptorName: payload.bancoReceptorName,
      cuenta: payload.cuentaBeneficiaria,
      monto: payload.monto
    };

    try {
      window.AndroidBanxico.openPrefilledBanxico(JSON.stringify(banxicoData));
    } catch (err) {
      console.error(err);
      showToast('No se pudo abrir la ventana de Banxico.');
    }
  }

  async function handleReceiptFile(file, sourceType) {
    if (!file) return;
    state.lastUploadedFile = file;
    state.lastSourceType = sourceType;
    state.lastFileName = file.name || (sourceType === 'camera' ? 'Foto de cámara' : 'Comprobante');
    state.activeRecordId = null;
    state.activeStatus = 'pendiente';
    state.activeRefreshCount = 1;
    state.activeLastCheckedAt = new Date().toISOString();
    state.activeCepXmlData = null;
    state.activeCepXmlRaw = '';
    state.copiedKeys.clear();

    const selectedAccount = getSelectedAccount();
    const settings = ValidaStorage.getSettings();
    const tryGemini = isGeminiActive() && window.GeminiReceiptReader;

    setProgress(true, tryGemini ? 'Iniciando lectura con Gemini IA...' : 'Iniciando lectura local...', 5);

    try {
      let parsed = null;
      let rawText = '';
      let thumbnail = '';
      let fullPreview = '';
      let engine = '';

      if (tryGemini) {
        try {
          const gRes = await window.GeminiReceiptReader.analyzeReceipt(
            file,
            selectedAccount,
            settings.geminiApiKey,
            settings.geminiModel || 'auto',
            (label, pct) => setProgress(true, label, pct)
          );
          parsed = gRes.parsed;
          rawText = gRes.rawText;
          thumbnail = gRes.thumbnail;
          fullPreview = gRes.fullPreview;
          engine = gRes.engine;
        } catch (geminiErr) {
          console.warn('Gemini falló, usando respaldo OCR local:', geminiErr);
          const msg =
            geminiErr && geminiErr.status === 429
              ? 'Límite temporal de Gemini gratis alcanzado; leyendo con OCR local...'
              : 'Gemini no respondió; leyendo con OCR local...';
          showToast(msg);
          setProgress(true, 'Cambiando a lector local (OCR)...', 12);
        }
      }

      if (!parsed) {
        const result = await LocalReceiptAnalyzer.analyzeFile(file, (label, pct) => {
          setProgress(true, label, pct);
        });
        rawText = result.text || '';
        thumbnail = result.thumbnail || '';
        fullPreview = result.fullPreview || result.thumbnail || '';
        engine = result.engine;
        parsed = ReceiptParser.parseReceiptText(rawText, selectedAccount);
      }

      state.lastRawText = rawText;
      state.lastThumbnailUrl = thumbnail;
      state.lastFullPreviewUrl = fullPreview;

      if (state.lastThumbnailUrl) {
        $('receiptThumb').src = state.lastThumbnailUrl;
        $('receiptFileName').textContent = state.lastFileName;
        $('receiptSourceInfo').textContent = `${engine} · Toca la miniatura para ampliar`;
        $('receiptPreviewBox').classList.remove('hidden');
      }

      if (state.lastRawText) {
        $('rawTextPre').textContent = state.lastRawText;
        $('rawTextDetails').classList.remove('hidden');
      } else {
        $('rawTextDetails').classList.add('hidden');
      }

      state.lastMatchCheck = parsed.matchCheck;
      fillVerifyFormFromParsed(parsed, selectedAccount);
      setProgress(false);

      $('extractedCard').classList.remove('hidden');
      prepareAndShowBanxicoAssistant(false);

      if (parsed.detectedFields >= 3) {
        showToast('Comprobante analizado ✓ Revisa y consulta en Banxico');
      } else if (parsed.detectedFields >= 1) {
        showToast('Leímos algunos datos; completa o corrige los faltantes');
      } else {
        showToast('No se leyó claro el texto; puedes editar los campos manualmente');
      }

      $('extractedCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      setProgress(false);
      console.error(err);
      showToast(err.message || 'No se pudo analizar el archivo.');
    }
  }

  function setLabelTag(elId, detected, fallbackText) {
    const el = $(elId);
    if (!el) return;
    if (detected) {
      el.textContent = 'Detectado ✓';
      el.className = 'label-tag detected';
    } else {
      el.textContent = fallbackText;
      el.className = 'label-tag';
    }
  }

  function fillVerifyFormFromParsed(parsed, selectedAccount) {
    $('vFecha').value = parsed.fecha || ReceiptParser.todayIso();
    $('vMonto').value = parsed.monto || '';
    $('vCriterio').value = parsed.criterio || 'clave_rastreo';
    $('vClaveRastreo').value = parsed.claveRastreo || '';
    $('vReferencia').value = parsed.referencia || '';
    $('vBancoEmisor').value = parsed.bancoEmisorCode || '';
    $('vNotas').value = '';

    if (selectedAccount) {
      const { digits } = getActiveAccountBeneficiaryDigits(selectedAccount);
      $('vBancoReceptor').value = selectedAccount.bankCode;
      $('vCuentaBeneficiaria').value = digits;
    }

    setLabelTag('tagFecha', parsed.fechaDetected, 'Revisar');
    setLabelTag('tagMonto', parsed.montoDetected, 'Revisar');
    setLabelTag('tagEmisor', parsed.emisorDetected, 'Elegir');
    setLabelTag('tagClave', parsed.claveDetected, 'SPEI');
    setLabelTag('tagRef', parsed.referenciaDetected, 'Hasta 7 dígitos');

    const confBadge = $('extractionConfidenceBadge');
    if (parsed.detectedFields >= 4) {
      confBadge.textContent = '4/4 campos detectados';
      confBadge.className = 'badge badge-liquidado';
    } else if (parsed.detectedFields >= 2) {
      confBadge.textContent = `${parsed.detectedFields}/4 detectados`;
      confBadge.className = 'badge badge-pendiente';
    } else {
      confBadge.textContent = 'Revisión manual';
      confBadge.className = 'badge badge-default';
    }

    toggleCriterioFields();
    renderAccountMatchAlert(parsed.matchCheck);
    renderExtractionTip(parsed);
  }

  function renderExtractionTip(parsed) {
    const tipEl = $('extractionTipAlert');
    if (!tipEl) return;
    if (!parsed || state.lastSourceType === 'manual') {
      tipEl.classList.add('hidden');
      return;
    }

    const notes = [];
    if (!parsed.claveDetected && parsed.referenciaDetected) {
      notes.push(
        `Detectamos el <strong>Número de referencia (${escapeHtml(parsed.referencia)})</strong> porque la imagen no muestra la Clave de rastreo. Banxico permite consultar con ese número.`
      );
    } else if (!parsed.claveDetected && !parsed.referenciaDetected) {
      notes.push(
        'No apareció Clave de rastreo ni Referencia en esta pantalla (en apps como BBVA debes bajar un poco o tocar <em>"Compartir comprobante"</em>).'
      );
    }
    if (!parsed.fechaDetected) {
      notes.push('No se leyó fecha dentro del comprobante (se usó hoy; corrígela si fue otro día).');
    }

    if (!notes.length) {
      tipEl.classList.add('hidden');
      return;
    }
    tipEl.innerHTML = `<span>💡</span><div>${notes.join('<br />')}</div>`;
    tipEl.classList.remove('hidden');
  }

  function readVerifyFormPayload() {
    const selectedAccount = getSelectedAccount();
    const emisorObj = BanxicoBanks.findByCode($('vBancoEmisor').value);
    const receptorObj = BanxicoBanks.findByCode($('vBancoReceptor').value);

    const receptorName =
      selectedAccount && selectedAccount.bankCode === $('vBancoReceptor').value && selectedAccount.bankCode === '99999'
        ? selectedAccount.bankName
        : receptorObj
          ? receptorObj.banxicoName
          : '';

    return {
      id: state.activeRecordId,
      status: state.activeStatus || 'pendiente',
      refreshCount: state.activeRefreshCount || 1,
      lastCheckedAt: state.activeLastCheckedAt || new Date().toISOString(),
      accountId: selectedAccount ? selectedAccount.id : '',
      accountLabel: selectedAccount ? `${selectedAccount.bankName}${selectedAccount.alias ? ' · ' + selectedAccount.alias : ''}` : '',
      sourceType: state.lastSourceType,
      fileName: state.lastFileName,
      receiptThumbnail: state.lastThumbnailUrl,
      fecha: $('vFecha').value || ReceiptParser.todayIso(),
      criterio: $('vCriterio').value || 'clave_rastreo',
      claveRastreo: ($('vClaveRastreo').value || '').trim().toUpperCase(),
      referencia: BanxicoBanks.onlyDigits($('vReferencia').value),
      bancoEmisorCode: $('vBancoEmisor').value || '',
      bancoEmisorName: emisorObj ? emisorObj.banxicoName : '',
      bancoReceptorCode: $('vBancoReceptor').value || '',
      bancoReceptorName: receptorName,
      cuentaBeneficiaria: BanxicoBanks.onlyDigits($('vCuentaBeneficiaria').value),
      cuentaMethod: state.selectedCepMethod,
      monto: normalizeAmountInput($('vMonto').value),
      notas: ($('vNotas').value || '').trim(),
      matchCheck: state.lastMatchCheck,
      cepXmlData: state.activeCepXmlData,
      cepXmlRaw: state.activeCepXmlRaw
    };
  }

  function prepareAndShowBanxicoAssistant(shouldSaveAndScroll) {
    const payload = readVerifyFormPayload();
    if (shouldSaveAndScroll) {
      if (!payload.fecha) {
        showToast('Selecciona la fecha del pago.');
        return;
      }
      if (payload.criterio === 'clave_rastreo' && !payload.claveRastreo) {
        showToast('Ingresa la clave de rastreo (o cambia el criterio a Número de referencia).');
        return;
      }
      if (payload.criterio === 'referencia' && !payload.referencia) {
        showToast('Ingresa el número de referencia.');
        return;
      }
      if (!payload.bancoEmisorName) {
        showToast('Selecciona el banco emisor (quien te transfirió).');
        return;
      }
      const saved = ValidaStorage.upsertHistoryRecord(payload);
      state.activeRecordId = saved.id;
      state.activeLastCheckedAt = saved.lastCheckedAt;
      state.activeRefreshCount = saved.refreshCount;
    }

    $('banxicoCard').classList.remove('hidden');
    renderBanxicoAssistantFromForm();

    if (shouldSaveAndScroll) {
      showToast('Datos guardados y listos para Banxico CEP ✓');
      $('banxicoCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function renderBanxicoAssistantFromForm() {
    const data = readVerifyFormPayload();
    const st = statusInfo(data.status);
    const badge = $('activeStatusBadge');
    badge.textContent = st.label;
    badge.className = `badge ${st.cls}`;

    $('refreshMetaBar').textContent = `Consulta #${state.activeRefreshCount || 1} · Última actualización: ${formatRelativeTime(state.activeLastCheckedAt)}`;

    const rows = [
      {
        key: 'fecha',
        label: '1. Fecha en que se realizó el pago',
        display: isoToBanxicoDate(data.fecha) || 'Falta fecha',
        copyVal: isoToBanxicoDate(data.fecha)
      },
      data.criterio === 'referencia'
        ? {
            key: 'criterio',
            label: '2. Número de referencia',
            display: data.referencia || 'Falta referencia',
            copyVal: data.referencia,
            mono: true
          }
        : {
            key: 'criterio',
            label: '2. Clave de rastreo',
            display: data.claveRastreo || 'Falta clave de rastreo',
            copyVal: data.claveRastreo,
            mono: true
          },
      {
        key: 'emisor',
        label: '3. Institución emisora (quien envía)',
        display: data.bancoEmisorName || 'Selecciona banco emisor arriba',
        copyVal: data.bancoEmisorName
      },
      {
        key: 'receptor',
        label: '4. Institución receptora (tu banco)',
        display: data.bancoReceptorName || 'Selecciona tu banco',
        copyVal: data.bancoReceptorName
      },
      {
        key: 'cuenta',
        label: '5. Cuenta beneficiaria (tu CLABE / tarjeta / cel)',
        display: data.cuentaBeneficiaria || 'Falta cuenta beneficiaria',
        copyVal: data.cuentaBeneficiaria,
        mono: true
      },
      {
        key: 'monto',
        label: '6. Monto del pago',
        display: data.monto ? `$${data.monto} MXN` : 'Falta monto exacto',
        copyVal: data.monto,
        mono: true
      }
    ];

    const listEl = $('banxicoCopyList');
    listEl.innerHTML = rows
      .map((r) => {
        const isCopied = state.copiedKeys.has(r.key);
        return `
          <div class="copy-row ${isCopied ? 'copied' : ''}" data-copy-key="${r.key}">
            <div class="copy-row-info">
              <div class="copy-row-label">${escapeHtml(r.label)}</div>
              <div class="copy-row-value ${r.mono ? 'mono' : ''}">${escapeHtml(r.display)}</div>
            </div>
            <button type="button" class="copy-btn" data-val="${escapeHtml(r.copyVal)}" data-key="${r.key}" data-label="${escapeHtml(r.label)}">
              ${isCopied ? '✓ Copiado' : 'Copiar'}
            </button>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.copy-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await copyToClipboard(btn.dataset.val, btn.dataset.label.replace(/^\d+\.\s*/, ''));
        if (ok) {
          state.copiedKeys.add(btn.dataset.key);
          renderBanxicoAssistantFromForm();
        }
      });
    });

    // Botones de estado
    document.querySelectorAll('#statusButtonGroup .status-btn').forEach((btn) => {
      const s = btn.dataset.status;
      btn.className = `status-btn ${data.status === s ? `active-${s}` : ''}`;
    });

    renderCepXmlViewer();
  }

  function renderCepXmlViewer() {
    const viewer = $('cepXmlViewer');
    const dlXmlBtn = $('btnDownloadSavedXml');
    const cep = state.activeCepXmlData;

    if (!cep) {
      viewer.classList.add('hidden');
      dlXmlBtn.classList.add('hidden');
      return;
    }

    dlXmlBtn.classList.remove('hidden');
    viewer.classList.remove('hidden');
    viewer.innerHTML = `
      <div class="cep-card-header">
        <strong style="color:#166534;font-size:14.5px">🏛️ Comprobante Electrónico de Pago (CEP Banxico)</strong>
        <span class="badge badge-liquidado">XML Verificado</span>
      </div>
      <div class="cep-kv-grid">
        <div class="cep-kv-item">
          <div class="cep-k">Monto confirmado</div>
          <div class="cep-v mono" style="font-size:16px">${escapeHtml(cep.montoPago ? formatMoneyDisplay(cep.montoPago) : '—')}</div>
        </div>
        <div class="cep-kv-item">
          <div class="cep-k">Fecha y hora</div>
          <div class="cep-v">${escapeHtml([cep.fechaOperacion, cep.hora].filter(Boolean).join(' · ') || '—')}</div>
        </div>
        <div class="cep-kv-item full">
          <div class="cep-k">Clave de rastreo</div>
          <div class="cep-v mono">${escapeHtml(cep.claveRastreo || '—')}</div>
        </div>
        <div class="cep-kv-item">
          <div class="cep-k">Ordenante (quien paga)</div>
          <div class="cep-v">${escapeHtml(cep.ordenanteNombre || '—')}</div>
        </div>
        <div class="cep-kv-item">
          <div class="cep-k">Banco emisor</div>
          <div class="cep-v">${escapeHtml(cep.ordenanteBanco || '—')}</div>
        </div>
        <div class="cep-kv-item">
          <div class="cep-k">Beneficiario (tú)</div>
          <div class="cep-v">${escapeHtml(cep.beneficiarioNombre || '—')}</div>
        </div>
        <div class="cep-kv-item">
          <div class="cep-k">Cuenta beneficiaria</div>
          <div class="cep-v mono">${escapeHtml(cep.beneficiarioCuenta || '—')}</div>
        </div>
        ${cep.concepto ? `<div class="cep-kv-item full"><div class="cep-k">Concepto</div><div class="cep-v">${escapeHtml(cep.concepto)}</div></div>` : ''}
        ${cep.numeroCertificado ? `<div class="cep-kv-item full"><div class="cep-k">Certificado Banxico</div><div class="cep-v mono">${escapeHtml(cep.numeroCertificado)}</div></div>` : ''}
      </div>
    `;
  }

  function updateActiveStatus(newStatus) {
    state.activeStatus = newStatus;
    state.activeLastCheckedAt = new Date().toISOString();
    const payload = readVerifyFormPayload();
    payload.status = newStatus;
    const saved = ValidaStorage.upsertHistoryRecord(payload);
    state.activeRecordId = saved.id;
    renderBanxicoAssistantFromForm();

    const labels = {
      liquidado: 'Marcado como Liquidado (Ya llegó) ✅',
      pendiente: 'Guardado como Pendiente ⏳',
      no_encontrado: 'Marcado como No encontrado ❌'
    };
    showToast(labels[newStatus] || 'Estado actualizado');
  }

  function refreshActiveSearch() {
    state.activeRefreshCount = (state.activeRefreshCount || 1) + 1;
    state.activeLastCheckedAt = new Date().toISOString();
    state.copiedKeys.clear();

    const payload = readVerifyFormPayload();
    payload.refreshCount = state.activeRefreshCount;
    payload.lastCheckedAt = state.activeLastCheckedAt;
    const saved = ValidaStorage.upsertHistoryRecord(payload);
    state.activeRecordId = saved.id;

    renderBanxicoAssistantFromForm();
    showToast(`Búsqueda refrescada (Intento #${state.activeRefreshCount}) — lista para re-consultar 🔄`);
  }

  function resetVerifyWorkspace() {
    state.lastUploadedFile = null;
    state.lastFullPreviewUrl = '';
    state.lastThumbnailUrl = '';
    state.lastSourceType = 'manual';
    state.lastFileName = '';
    state.lastRawText = '';
    state.lastMatchCheck = null;
    state.activeRecordId = null;
    state.activeStatus = 'pendiente';
    state.activeRefreshCount = 1;
    state.activeLastCheckedAt = null;
    state.activeCepXmlData = null;
    state.activeCepXmlRaw = '';
    state.copiedKeys.clear();

    $('inputCamera').value = '';
    $('inputGallery').value = '';
    $('inputPdf').value = '';
    $('inputCepXml').value = '';

    $('receiptPreviewBox').classList.add('hidden');
    $('rawTextDetails').classList.add('hidden');
    $('extractedCard').classList.add('hidden');
    $('banxicoCard').classList.add('hidden');
    $('accountMatchAlert').classList.add('hidden');
    if ($('extractionTipAlert')) $('extractionTipAlert').classList.add('hidden');
    setProgress(false);
    showToast('Formulario limpio');
  }

  function loadHistoryRecordIntoVerify(record) {
    if (!record) return;
    if (record.accountId) {
      state.selectedAccountId = record.accountId;
    }
    if (record.cuentaMethod) {
      state.selectedCepMethod = record.cuentaMethod;
    }

    state.activeRecordId = record.id;
    state.activeStatus = record.status || 'pendiente';
    state.activeRefreshCount = (record.refreshCount || 1) + 1;
    state.activeLastCheckedAt = new Date().toISOString();
    state.lastSourceType = record.sourceType || 'manual';
    state.lastFileName = record.fileName || 'Comprobante guardado';
    state.lastThumbnailUrl = record.receiptThumbnail || '';
    state.lastFullPreviewUrl = record.receiptThumbnail || '';
    state.lastRawText = '';
    state.lastMatchCheck = record.matchCheck || null;
    state.activeCepXmlData = record.cepXmlData || null;
    state.activeCepXmlRaw = record.cepXmlRaw || '';
    state.copiedKeys.clear();

    switchView('verify');

    $('vFecha').value = record.fecha || ReceiptParser.todayIso();
    $('vMonto').value = record.monto || '';
    $('vCriterio').value = record.criterio || 'clave_rastreo';
    $('vClaveRastreo').value = record.claveRastreo || '';
    $('vReferencia').value = record.referencia || '';
    $('vBancoEmisor').value = record.bancoEmisorCode || '';
    $('vBancoReceptor').value = record.bancoReceptorCode || '';
    $('vCuentaBeneficiaria').value = record.cuentaBeneficiaria || '';
    $('vNotas').value = record.notas || '';
    toggleCriterioFields();

    if (record.receiptThumbnail) {
      $('receiptThumb').src = record.receiptThumbnail;
      $('receiptFileName').textContent = state.lastFileName;
      $('receiptSourceInfo').textContent = 'Recuperado del historial · Toca para ampliar';
      $('receiptPreviewBox').classList.remove('hidden');
    } else {
      $('receiptPreviewBox').classList.add('hidden');
    }
    $('rawTextDetails').classList.add('hidden');

    renderAccountMatchAlert(record.matchCheck);
    $('extractedCard').classList.remove('hidden');
    $('banxicoCard').classList.remove('hidden');

    // Actualizar contador de refresco en almacenamiento
    ValidaStorage.upsertHistoryRecord({
      ...record,
      refreshCount: state.activeRefreshCount,
      lastCheckedAt: state.activeLastCheckedAt
    });

    renderBanxicoAssistantFromForm();
    $('banxicoCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(`Transferencia recargada para refrescar consulta (Intento #${state.activeRefreshCount}) 🔄`);
  }

  // ==================== VISTA MIS CUENTAS ====================
  function buildShareAccountText(acc) {
    const bankDisplay = (BanxicoBanks.findByCode(acc.bankCode) || {}).displayName || acc.bankName;
    const lines = [`Datos para transferencia SPEI:`, `Banco: ${bankDisplay}`];
    if (acc.holderName) lines.push(`Titular: ${acc.holderName}`);
    if (acc.clabe) lines.push(`CLABE: ${acc.clabe}`);
    if (acc.cardNumber) lines.push(`Tarjeta: ${BanxicoBanks.formatCard(acc.cardNumber)}`);
    if (acc.accountNumber) lines.push(`Cuenta: ${acc.accountNumber}`);
    if (acc.phoneNumber) lines.push(`Celular (Dimo): ${acc.phoneNumber}`);
    return lines.join('\n');
  }

  function renderAccountsTab() {
    const accounts = ValidaStorage.getAccounts();
    const container = $('accountsListContainer');

    if (!accounts.length) {
      container.innerHTML = `
        <div class="card empty-state">
          <div class="empty-state-icon">💳</div>
          <strong>Aún no tienes cuentas guardadas</strong>
          <p class="muted-text" style="margin-top:6px">Agrega tu banco y tu CLABE o número de tarjeta para comenzar.</p>
          <button type="button" class="btn btn-primary" id="btnEmptyAddAcc">+ Agregar primera cuenta</button>
        </div>
      `;
      $('btnEmptyAddAcc').addEventListener('click', () => openAccountModal(null));
      return;
    }

    container.innerHTML = accounts
      .map((acc) => {
        const bankDisplay = (BanxicoBanks.findByCode(acc.bankCode) || {}).displayName || acc.bankName;
        const rows = [];
        if (acc.clabe) {
          rows.push(`
            <div class="account-detail-row">
              <div><strong style="font-size:11.5px;color:var(--text-muted)">CLABE</strong><div class="mono">${escapeHtml(BanxicoBanks.formatClabe(acc.clabe))}</div></div>
              <button type="button" class="btn btn-sm btn-secondary" data-copy-raw="${escapeHtml(acc.clabe)}" data-copy-lbl="CLABE">Copiar</button>
            </div>`);
        }
        if (acc.cardNumber) {
          rows.push(`
            <div class="account-detail-row">
              <div><strong style="font-size:11.5px;color:var(--text-muted)">TARJETA</strong><div class="mono">${escapeHtml(BanxicoBanks.formatCard(acc.cardNumber))}</div></div>
              <button type="button" class="btn btn-sm btn-secondary" data-copy-raw="${escapeHtml(acc.cardNumber)}" data-copy-lbl="Tarjeta">Copiar</button>
            </div>`);
        }
        if (acc.accountNumber) {
          rows.push(`
            <div class="account-detail-row">
              <div><strong style="font-size:11.5px;color:var(--text-muted)">CUENTA BANCO</strong><div class="mono">${escapeHtml(acc.accountNumber)}</div></div>
              <button type="button" class="btn btn-sm btn-secondary" data-copy-raw="${escapeHtml(acc.accountNumber)}" data-copy-lbl="Número de cuenta">Copiar</button>
            </div>`);
        }
        if (acc.phoneNumber) {
          rows.push(`
            <div class="account-detail-row">
              <div><strong style="font-size:11.5px;color:var(--text-muted)">CELULAR DIMO</strong><div class="mono">${escapeHtml(BanxicoBanks.formatPhone(acc.phoneNumber))}</div></div>
              <button type="button" class="btn btn-sm btn-secondary" data-copy-raw="${escapeHtml(acc.phoneNumber)}" data-copy-lbl="Celular">Copiar</button>
            </div>`);
        }

        return `
          <div class="account-card ${acc.isDefault ? 'default-card' : ''}">
            <div class="account-card-head">
              <div>
                <div style="font-size:16px;font-weight:800">${escapeHtml(bankDisplay)}</div>
                <div class="small-hint">${escapeHtml([acc.alias, acc.holderName].filter(Boolean).join(' · ') || acc.bankName)}</div>
              </div>
              ${acc.isDefault ? '<span class="badge badge-default">⭐ Principal</span>' : ''}
            </div>
            <div class="account-detail-rows">${rows.join('')}</div>
            <div class="btn-row">
              <button type="button" class="btn btn-sm btn-outline-primary" data-share-acc="${escapeHtml(acc.id)}">📤 Compartir datos</button>
              ${!acc.isDefault ? `<button type="button" class="btn btn-sm btn-secondary" data-def-acc="${escapeHtml(acc.id)}">⭐ Principal</button>` : ''}
              <button type="button" class="btn btn-sm btn-secondary" data-edit-acc="${escapeHtml(acc.id)}">✏️ Editar</button>
              <button type="button" class="btn btn-sm btn-danger-soft" data-del-acc="${escapeHtml(acc.id)}">🗑️</button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-copy-raw]').forEach((btn) => {
      btn.addEventListener('click', () => copyToClipboard(btn.dataset.copyRaw, btn.dataset.copyLbl));
    });

    container.querySelectorAll('[data-share-acc]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const acc = ValidaStorage.getAccounts().find((a) => a.id === btn.dataset.shareAcc);
        if (!acc) return;
        const text = buildShareAccountText(acc);
        if (navigator.share) {
          try {
            await navigator.share({ title: 'Mis datos para transferencia', text });
            return;
          } catch (_) {
            // Si cancela o falla, cae a copiar
          }
        }
        await copyToClipboard(text, 'Datos para transferencia');
      });
    });

    container.querySelectorAll('[data-def-acc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ValidaStorage.setDefaultAccount(btn.dataset.defAcc);
        state.selectedAccountId = btn.dataset.defAcc;
        renderAccountsTab();
        renderVerifyHeaderAndAccounts();
        showToast('Cuenta principal actualizada ⭐');
      });
    });

    container.querySelectorAll('[data-edit-acc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const acc = ValidaStorage.getAccounts().find((a) => a.id === btn.dataset.editAcc);
        if (acc) openAccountModal(acc);
      });
    });

    container.querySelectorAll('[data-del-acc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!confirm('¿Eliminar esta cuenta bancaria guardada?')) return;
        ValidaStorage.deleteAccount(btn.dataset.delAcc);
        renderAccountsTab();
        renderVerifyHeaderAndAccounts();
        showToast('Cuenta eliminada');
      });
    });
  }

  // ==================== VISTA HISTORIAL ====================
  function renderHistoryTab() {
    const all = ValidaStorage.getHistory();
    $('historyCountBadge').textContent = String(all.length);

    const q = BanxicoBanks.normalizeText(state.historyQuery);
    const filtered = all.filter((item) => {
      if (state.historyFilter !== 'all' && item.status !== state.historyFilter) return false;
      if (!q) return true;
      const hay = BanxicoBanks.normalizeText(
        [
          item.claveRastreo,
          item.referencia,
          item.monto,
          item.bancoEmisorName,
          item.bancoReceptorName,
          item.notas,
          item.fecha
        ].join(' ')
      );
      return hay.includes(q);
    });

    const container = $('historyListContainer');
    if (!filtered.length) {
      container.innerHTML = `
        <div class="card empty-state">
          <div class="empty-state-icon">🕒</div>
          <strong>${all.length ? 'Sin coincidencias para este filtro' : 'Aún no hay transferencias verificadas'}</strong>
          <p class="muted-text" style="margin-top:6px">Cuando analices un comprobante o prepares una consulta Banxico aparecerá aquí para que puedas refrescarla cuando quieras.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered
      .map((item) => {
        const st = statusInfo(item.status);
        const keyTxt = item.criterio === 'referencia' ? `Ref: ${item.referencia || '—'}` : item.claveRastreo || 'Sin clave';
        return `
          <div class="history-card">
            <div class="history-top">
              <div>
                <div class="history-amount mono">${escapeHtml(formatMoneyDisplay(item.monto))}</div>
                <div class="small-hint">${escapeHtml(isoToBanxicoDate(item.fecha) || item.fecha || 'Sin fecha')} · ${escapeHtml(item.bancoEmisorName || '?')} → ${escapeHtml(item.bancoReceptorName || '?')}</div>
              </div>
              <span class="badge ${st.cls}">${st.label}</span>
            </div>
            <div class="history-meta">
              <div><strong>Clave / Ref:</strong> <span class="mono">${escapeHtml(keyTxt)}</span></div>
              ${item.notas ? `<div><strong>Nota:</strong> ${escapeHtml(item.notas)}</div>` : ''}
              <div>
                <strong>Consultas:</strong> #${item.refreshCount || 1} (${escapeHtml(formatRelativeTime(item.lastCheckedAt))})
                ${item.cepXmlData ? ' · <span class="badge badge-liquidado">CEP XML</span>' : ''}
              </div>
            </div>
            <div class="btn-row">
              <button type="button" class="btn btn-sm btn-outline-primary" data-hist-refresh="${escapeHtml(item.id)}">🔄 Refrescar consulta</button>
              <button type="button" class="btn btn-sm btn-secondary" data-hist-pdf="${escapeHtml(item.id)}">⬇️ PDF</button>
              <button type="button" class="btn btn-sm btn-danger-soft" data-hist-del="${escapeHtml(item.id)}">🗑️</button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-hist-refresh]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = ValidaStorage.getHistory().find((r) => r.id === btn.dataset.histRefresh);
        if (rec) loadHistoryRecordIntoVerify(rec);
      });
    });

    container.querySelectorAll('[data-hist-pdf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = ValidaStorage.getHistory().find((r) => r.id === btn.dataset.histPdf);
        if (!rec) return;
        try {
          CepXmlTools.downloadSummaryPdf(rec);
          showToast('Resumen PDF descargado ✓');
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    container.querySelectorAll('[data-hist-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!confirm('¿Eliminar este registro del historial?')) return;
        ValidaStorage.deleteHistoryRecord(btn.dataset.histDel);
        renderHistoryTab();
        showToast('Registro eliminado');
      });
    });
  }

  // ==================== EVENTOS INICIALES ====================
  function bindEvents() {
    // Bottom nav
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // Modal cuentas
    $('btnAddAccount').addEventListener('click', () => openAccountModal(null));
    $('btnQuickAddAccount').addEventListener('click', () => openAccountModal(null));
    $('btnCloseAccountModal').addEventListener('click', closeAccountModal);
    $('accountModal').addEventListener('click', (e) => {
      if (e.target === $('accountModal')) closeAccountModal();
    });

    // Modal zoom imagen
    $('receiptThumb').addEventListener('click', () => {
      if (!state.lastFullPreviewUrl) return;
      $('modalZoomImg').src = state.lastFullPreviewUrl;
      $('imageModal').classList.add('open');
    });
    $('btnCloseImageModal').addEventListener('click', () => $('imageModal').classList.remove('open'));
    $('imageModal').addEventListener('click', (e) => {
      if (e.target === $('imageModal')) $('imageModal').classList.remove('open');
    });

    // Inputs de comprobante
    $('inputCamera').addEventListener('change', (e) => handleReceiptFile(e.target.files[0], 'camera'));
    $('inputGallery').addEventListener('change', (e) => handleReceiptFile(e.target.files[0], 'gallery'));
    $('inputPdf').addEventListener('change', (e) => handleReceiptFile(e.target.files[0], 'pdf'));

    $('btnReanalyze').addEventListener('click', () => {
      if (state.lastUploadedFile) {
        handleReceiptFile(state.lastUploadedFile, state.lastSourceType);
      } else {
        showToast('Adjunta nuevamente el comprobante para releerlo.');
      }
    });

    $('btnManualMode').addEventListener('click', () => {
      const selected = getSelectedAccount();
      state.lastSourceType = 'manual';
      state.lastFileName = 'Captura manual';
      state.lastRawText = '';
      state.lastMatchCheck = null;
      state.activeRecordId = null;
      state.activeStatus = 'pendiente';
      state.activeRefreshCount = 1;
      state.activeLastCheckedAt = new Date().toISOString();
      state.activeCepXmlData = null;
      state.activeCepXmlRaw = '';
      state.copiedKeys.clear();

      fillVerifyFormFromParsed(
        {
          fecha: ReceiptParser.todayIso(),
          fechaDetected: false,
          monto: '',
          montoDetected: false,
          criterio: 'clave_rastreo',
          claveRastreo: '',
          claveDetected: false,
          referencia: '',
          referenciaDetected: false,
          bancoEmisorCode: '',
          emisorDetected: false,
          matchCheck: null,
          detectedFields: 0
        },
        selected
      );
      $('extractedCard').classList.remove('hidden');
      $('banxicoCard').classList.add('hidden');
      $('extractedCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    $('btnResetVerify').addEventListener('click', resetVerifyWorkspace);

    // Formulario de verificación
    $('vCriterio').addEventListener('change', () => {
      toggleCriterioFields();
      if (!$('banxicoCard').classList.contains('hidden')) renderBanxicoAssistantFromForm();
    });

    ['vFecha', 'vMonto', 'vClaveRastreo', 'vReferencia', 'vBancoEmisor', 'vBancoReceptor', 'vCuentaBeneficiaria', 'vNotas'].forEach((id) => {
      $(id).addEventListener('input', () => {
        if (!$('banxicoCard').classList.contains('hidden')) renderBanxicoAssistantFromForm();
      });
      $(id).addEventListener('change', () => {
        if (!$('banxicoCard').classList.contains('hidden')) renderBanxicoAssistantFromForm();
      });
    });

    $('verifyDataForm').addEventListener('submit', (e) => {
      e.preventDefault();
      prepareAndShowBanxicoAssistant(true);
    });

    // Asistente Banxico
    $('btnOpenBanxico').addEventListener('click', () => {
      const payload = readVerifyFormPayload();
      const saved = ValidaStorage.upsertHistoryRecord(payload);
      state.activeRecordId = saved.id;
    });

    $('btnRefreshSearch').addEventListener('click', refreshActiveSearch);

    // Botones nativos Android APK (Banxico prellenado)
    if ($('btnAndroidOpenBanxico')) {
      $('btnAndroidOpenBanxico').addEventListener('click', () => openAndroidPrefilledBanxico(false));
    }
    if ($('btnAndroidRefreshBanxico')) {
      $('btnAndroidRefreshBanxico').addEventListener('click', () => openAndroidPrefilledBanxico(true));
    }

    // Ajustes: Gemini IA gratis (Google AI Studio)
    if ($('btnToggleGeminiKey')) {
      $('btnToggleGeminiKey').addEventListener('click', () => {
        const inp = $('sGeminiKey');
        const isPwd = inp.type === 'password';
        inp.type = isPwd ? 'text' : 'password';
        $('btnToggleGeminiKey').textContent = isPwd ? 'Ocultar' : 'Mostrar';
      });
    }

    if ($('btnSaveGemini')) {
      $('btnSaveGemini').addEventListener('click', () => {
        const key = ($('sGeminiKey').value || '').trim();
        const enabled = key ? true : false;
        ValidaStorage.saveSettings({ geminiApiKey: key, geminiEnabled: enabled });
        renderGeminiSettingsUI();
        const fb = $('geminiTestFeedback');
        if (key) {
          fb.className = 'alert alert-ok';
          fb.innerHTML = '<span>✅</span><div>Clave guardada solo en tu dispositivo. Toca <strong>Probar clave</strong> para confirmar conexión.</div>';
          showToast('Gemini IA activado ✨');
        } else {
          fb.className = 'alert hidden';
          showToast('Modo 100% local activo');
        }
      });
    }

    if ($('sGeminiEnabled')) {
      $('sGeminiEnabled').addEventListener('change', (e) => {
        const key = ($('sGeminiKey').value || '').trim();
        if (e.target.checked && !key) {
          e.target.checked = false;
          showToast('Primero pega tu clave API gratis de Google AI Studio.');
          return;
        }
        ValidaStorage.saveSettings({ geminiApiKey: key, geminiEnabled: e.target.checked });
        refreshEngineBadges();
        showToast(e.target.checked ? 'Gemini IA activado ✨' : 'Cambiado a OCR local');
      });
    }

    if ($('btnTestGemini')) {
      $('btnTestGemini').addEventListener('click', async () => {
        const key = ($('sGeminiKey').value || '').trim();
        const fb = $('geminiTestFeedback');
        const btn = $('btnTestGemini');
        if (!key) {
          showToast('Pega primero tu clave API (AIza... o AQ...).');
          return;
        }
        btn.disabled = true;
        fb.className = 'alert alert-info';
        fb.innerHTML = '<span>⏳</span><div>Probando conexión con Google Gemini...</div>';
        try {
          const res = await window.GeminiReceiptReader.testConnection(key, (statusMsg) => {
            fb.innerHTML = `<span>⏳</span><div>${escapeHtml(statusMsg)}</div>`;
          });
          ValidaStorage.saveSettings({ geminiApiKey: key, geminiEnabled: true, geminiModel: 'auto' });
          renderGeminiSettingsUI();
          fb.className = 'alert alert-ok';
          fb.innerHTML = `<span>✅</span><div><strong>¡Conectado con éxito!</strong> (${escapeHtml(res.provider)} · <code class="mono">${escapeHtml(res.model)}</code>)</div>`;
          showToast('Conexión con Gemini exitosa ✨');
        } catch (err) {
          fb.className = 'alert alert-err';
          fb.innerHTML = `<span>❌</span><div><strong>No se pudo conectar:</strong> ${escapeHtml(err.message || 'Verifica tu clave API')}</div>`;
        } finally {
          btn.disabled = false;
        }
      });
    }

    if ($('btnClearGemini')) {
      $('btnClearGemini').addEventListener('click', () => {
        ValidaStorage.saveSettings({ geminiApiKey: '', geminiEnabled: false });
        renderGeminiSettingsUI();
        if ($('geminiTestFeedback')) $('geminiTestFeedback').className = 'alert hidden';
        showToast('Clave Gemini eliminada (volviste a OCR 100% local)');
      });
    }

    document.querySelectorAll('#statusButtonGroup .status-btn').forEach((btn) => {
      btn.addEventListener('click', () => updateActiveStatus(btn.dataset.status));
    });

    // Cargar CEP XML oficial de Banxico
    $('inputCepXml').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const xmlText = await file.text();
        const cepData = CepXmlTools.parseCepXml(xmlText);
        state.activeCepXmlData = cepData;
        state.activeCepXmlRaw = xmlText;
        state.activeStatus = 'liquidado';
        state.activeLastCheckedAt = new Date().toISOString();

        // Sincronizar campos si venían vacíos
        if (cepData.claveRastreo && !$('vClaveRastreo').value) $('vClaveRastreo').value = cepData.claveRastreo;
        if (cepData.montoPago && !$('vMonto').value) $('vMonto').value = normalizeAmountInput(cepData.montoPago);

        const payload = readVerifyFormPayload();
        const saved = ValidaStorage.upsertHistoryRecord(payload);
        state.activeRecordId = saved.id;

        renderBanxicoAssistantFromForm();
        showToast('CEP XML de Banxico cargado y verificado ✅');
      } catch (err) {
        showToast(err.message || 'No se pudo leer el archivo XML.');
      } finally {
        e.target.value = '';
      }
    });

    // Descargas opcionales y compartir
    $('btnDownloadPdfSummary').addEventListener('click', () => {
      try {
        const payload = readVerifyFormPayload();
        CepXmlTools.downloadSummaryPdf(payload);
        showToast('Resumen PDF descargado ✓');
      } catch (err) {
        showToast(err.message);
      }
    });

    $('btnDownloadSavedXml').addEventListener('click', () => {
      if (!state.activeCepXmlRaw) return;
      const blob = new Blob([state.activeCepXmlRaw], { type: 'application/xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const key = ($('vClaveRastreo').value || 'CEP').replace(/[^A-Za-z0-9_-]/g, '');
      a.href = url;
      a.download = `CEP_${key}.xml`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Archivo XML descargado ✓');
    });

    $('btnShareSummary').addEventListener('click', async () => {
      const d = readVerifyFormPayload();
      const st = statusInfo(d.status);
      const summary = [
        `Resumen SPEI (${st.label})`,
        `Monto: ${formatMoneyDisplay(d.monto)} MXN`,
        `Fecha: ${isoToBanxicoDate(d.fecha)}`,
        d.criterio === 'referencia' ? `Referencia: ${d.referencia}` : `Clave de rastreo: ${d.claveRastreo}`,
        `Emisor: ${d.bancoEmisorName || '—'}`,
        `Receptor: ${d.bancoReceptorName || '—'}`,
        d.notas ? `Nota: ${d.notas}` : ''
      ]
        .filter(Boolean)
        .join('\n');

      if (navigator.share) {
        try {
          await navigator.share({ title: 'Resumen de transferencia SPEI', text: summary });
          return;
        } catch (_) {}
      }
      await copyToClipboard(summary, 'Resumen SPEI');
    });

    // Historial filtros
    $('historySearchInput').addEventListener('input', (e) => {
      state.historyQuery = e.target.value;
      renderHistoryTab();
    });

    $('historyFilterPills').querySelectorAll('.filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.historyFilter = pill.dataset.filter;
        $('historyFilterPills').querySelectorAll('.filter-pill').forEach((p) => p.classList.toggle('active', p === pill));
        renderHistoryTab();
      });
    });

    // Ajustes: respaldo JSON
    $('btnExportBackup').addEventListener('click', () => {
      const payload = ValidaStorage.exportBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ValidaSPEI_respaldo_${ReceiptParser.todayIso()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Respaldo descargado ✓');
    });

    $('inputImportBackup').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const res = ValidaStorage.importBackup(parsed);
        renderVerifyHeaderAndAccounts();
        renderAccountsTab();
        renderHistoryTab();
        showToast(`Respaldo restaurado: ${res.accountsCount} cuentas, ${res.historyCount} registros ✓`);
      } catch (err) {
        showToast(err.message || 'Archivo de respaldo inválido.');
      } finally {
        e.target.value = '';
      }
    });

    $('btnClearAll').addEventListener('click', () => {
      if (!confirm('¿Seguro que deseas borrar TODAS tus cuentas e historial de este dispositivo?')) return;
      ValidaStorage.clearAllData();
      resetVerifyWorkspace();
      renderVerifyHeaderAndAccounts();
      renderAccountsTab();
      renderHistoryTab();
      showToast('Todos los datos fueron borrados');
    });
  }

  function init() {
    populateBankSelect($('vBancoEmisor'), true, '');
    populateBankSelect($('vBancoReceptor'), true, '');
    $('vFecha').value = ReceiptParser.todayIso();

    bindEvents();
    renderGeminiSettingsUI();
    renderVerifyHeaderAndAccounts();

    // Callbacks invocados desde la APK nativa Android al volver de Banxico
    window.onAndroidBanxicoStatus = function (newStatus) {
      if (newStatus === 'liquidado' || newStatus === 'pendiente' || newStatus === 'no_encontrado') {
        updateActiveStatus(newStatus);
      }
    };

    window.onAndroidBanxicoXml = function (xmlRaw) {
      if (!xmlRaw) return;
      try {
        const cepData = CepXmlTools.parseCepXml(xmlRaw);
        state.activeCepXmlData = cepData;
        state.activeCepXmlRaw = xmlRaw;
        state.activeStatus = 'liquidado';
        state.activeLastCheckedAt = new Date().toISOString();
        const payload = readVerifyFormPayload();
        const saved = ValidaStorage.upsertHistoryRecord(payload);
        state.activeRecordId = saved.id;
        renderBanxicoAssistantFromForm();
        showToast('CEP oficial recibido desde Banxico ✅');
      } catch (err) {
        console.error(err);
      }
    };

    if ('serviceWorker' in navigator) {
      const isApkOrigin =
        window.location.hostname === 'appassets.androidplatform.net' ||
        isAndroidAppBridgeAvailable();
      if (isApkOrigin) {
        // Dentro de la APK todos los archivos ya son locales: desregistrar cualquier SW previo
        // para que nunca bloquee la carga de spa.traineddata.gz ni WebViewAssetLoader
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => regs.forEach((r) => r.unregister()))
          .catch(() => {});
      } else if (window.location.protocol !== 'file:') {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      }
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
