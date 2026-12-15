// UI Helpers, Modals, Badges, and DOM Management

import { playClickSound } from './audio.js';
import {
  state,
  getCopy,
  saveLocalState,
  DEFAULT_PRESET_CANDIDATES
} from './storage.js';

export function showToast(msg, duration = 2600) {
  const toast = document.getElementById('toast');
  const msgEl = document.getElementById('toast-msg');
  if (!toast || !msgEl) return;
  msgEl.innerText = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), duration);
}

function createFlapHalf(halfClass, text) {
  const half = document.createElement('span');
  half.className = `flap-half ${halfClass}`;
  const inner = document.createElement('span');
  inner.className = 'flap-half-inner';
  inner.textContent = text;
  half.appendChild(inner);
  return half;
}

function setFlapValue(numEl, nextVal) {
  if (!numEl) return;
  const strVal = String(nextVal);
  const card = numEl.closest('.flap-card');
  if (!card) {
    if (numEl.textContent !== strVal) numEl.textContent = strVal;
    return;
  }

  if (!card.dataset.flapReady) {
    numEl.textContent = strVal;
    card.dataset.flapReady = '1';
    return;
  }

  const prevVal = numEl.textContent;
  if (prevVal === strVal) return;

  numEl.textContent = strVal;

  const reduceMotion = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (document.hidden || reduceMotion) {
    if (card._flapTimer) {
      clearTimeout(card._flapTimer);
      card._flapTimer = null;
    }
    card.querySelector('.flap-anim-layer')?.remove();
    card.classList.remove('is-flipping');
    return;
  }

  if (card._flapTimer) {
    clearTimeout(card._flapTimer);
    card._flapTimer = null;
  }
  card.querySelector('.flap-anim-layer')?.remove();

  const layer = document.createElement('span');
  layer.className = 'flap-anim-layer';
  layer.setAttribute('aria-hidden', 'true');
  layer.appendChild(createFlapHalf('flap-static-top', strVal));
  layer.appendChild(createFlapHalf('flap-static-bot', prevVal));
  layer.appendChild(createFlapHalf('flap-leaf-top', prevVal));
  layer.appendChild(createFlapHalf('flap-leaf-bot', strVal));

  card.classList.add('is-flipping');
  card.appendChild(layer);

  card._flapTimer = setTimeout(() => {
    layer.remove();
    card.classList.remove('is-flipping');
    card._flapTimer = null;
  }, 360);
}

export function updateClock() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  const s = String(now.getSeconds()).padStart(2, '0');

  const pairs = [
    ['live-clock-month', month],
    ['live-clock-day', day],
    ['live-clock-hour', h],
    ['live-clock-min', m],
    ['live-clock-sec', s]
  ];
  let updatedAny = false;
  for (const [id, val] of pairs) {
    const el = document.getElementById(id);
    if (el) {
      setFlapValue(el, val);
      updatedAny = true;
    }
  }
  if (!updatedAny) {
    const el = document.getElementById('live-clock');
    if (el) el.innerText = `${month}月${day}日 ${h}:${m}:${s}`;
  }
}

export function updateQuotaUI() {
  const quotaTag = document.getElementById('quota-tag');
  const keyIndicator = document.getElementById('key-status-indicator');
  if (state.currentApiKey) {
    if (quotaTag) {
      if (quotaTag.dataset.mode !== 'byok') {
        quotaTag.dataset.mode = 'byok';
        quotaTag.innerHTML = `
          <span class="flap-label">私有算力</span>
          <span class="flap-card emerald"><span class="flap-num">无限</span><span class="flap-seam"></span></span>
        `;
      }
    }
    if (keyIndicator) {
      keyIndicator.innerText = '● 个人算力（无限制）';
      keyIndicator.style.color = '#1B6841';
    }
    return;
  }
  if (quotaTag) {
    const remStr = String(Math.max(0, state.currentQuotaRemaining)).padStart(2, '0');
    const limStr = String(Math.max(0, state.currentQuotaLimit)).padStart(2, '0');
    let remEl = document.getElementById('quota-rem-num');
    let limEl = document.getElementById('quota-lim-num');
    if (quotaTag.dataset.mode !== 'public' || !remEl || !limEl) {
      quotaTag.dataset.mode = 'public';
      quotaTag.innerHTML = `
        <span class="flap-label">今日免费</span>
        <span class="flap-card amber"><span id="quota-rem-num" class="flap-num">${remStr}</span><span class="flap-seam"></span></span>
        <span class="flap-label">/</span>
        <span class="flap-card amber"><span id="quota-lim-num" class="flap-num">${limStr}</span><span class="flap-seam"></span></span>
      `;
      remEl = document.getElementById('quota-rem-num');
      limEl = document.getElementById('quota-lim-num');
    }
    setFlapValue(remEl, remStr);
    setFlapValue(limEl, limStr);
  }
  if (keyIndicator) {
    if (state.currentQuotaRemaining > 0) {
      keyIndicator.innerText = `● 公共免费额度 (${state.currentQuotaRemaining}/${state.currentQuotaLimit})`;
      keyIndicator.style.color = '#1B6841';
    } else {
      keyIndicator.innerText = '○ 免费额度已用尽 (待填Key)';
      keyIndicator.style.color = '#B8271B';
    }
  }
}

export function updateStatusBadges() {
  const countEl = document.getElementById('status-candidate-count');
  if (countEl) countEl.innerText = state.currentCandidates.length;

  const modalCountEl = document.getElementById('cfg-pool-count');
  if (modalCountEl) modalCountEl.innerText = `共 ${state.currentCandidates.length} 款`;

  updateQuotaUI();

  const recentBox = document.getElementById('recent-meal-tag');
  if (recentBox) {
    const cutoff = new Date(Date.now() - state.currentHistoryHours * 3600 * 1000);
    const recentMeals = state.currentHistory.filter(h => {
      try { return new Date(h.timestamp) >= cutoff; } catch (e) { return true; }
    });

    if (recentMeals.length > 0) {
      const names = recentMeals.slice(-3).reverse().map(h => h.candidate).join('、');
      recentBox.innerText = `${state.currentHistoryHours}H已食: ${names}`;
    } else {
      recentBox.innerText = `${state.currentHistoryHours}H历史: 暂无记录`;
    }
  }
}

export function setHistoryHours(hours) {
  const parsed = parseInt(hours, 10);
  const clamped = Number.isFinite(parsed) ? Math.max(1, Math.min(8760, parsed)) : 48;
  state.currentHistoryHours = clamped;
  localStorage.setItem('chilema_history_hours', state.currentHistoryHours);
  updateHistoryHoursUI(false);
  updateStatusBadges();
  showToast(`已设置防腻回溯窗口为 ${state.currentHistoryHours} hour`);
}

export function openCustomHistoryHours() {
  updateHistoryHoursUI(true);
  const input = document.getElementById('cfg-history-hours');
  if (input) {
    input.value = String(state.currentHistoryHours);
    input.focus();
  }
}

export function saveCustomHistoryHours(rawVal) {
  const parsed = parseInt(rawVal, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return;
  const clamped = Math.max(1, Math.min(8760, parsed));
  state.currentHistoryHours = clamped;
  localStorage.setItem('chilema_history_hours', state.currentHistoryHours);
  const ind = document.getElementById('history-hours-indicator');
  if (ind) ind.innerText = `${state.currentHistoryHours} hour`;
  updateStatusBadges();
}

export function updateHistoryHoursUI(forceCustomOpen = null) {
  const ind = document.getElementById('history-hours-indicator');
  if (ind) ind.innerText = `${state.currentHistoryHours} hour`;
  const isPreset = [24, 48, 72, 168].includes(state.currentHistoryHours);
  const showCustom = forceCustomOpen !== null ? forceCustomOpen : !isPreset;
  document.querySelectorAll('.history-chip[data-hours]').forEach(chip => {
    const raw = chip.getAttribute('data-hours');
    if (raw === 'custom') {
      chip.classList.toggle('active', showCustom);
    } else {
      const h = parseInt(raw, 10);
      chip.classList.toggle('active', !showCustom && h === state.currentHistoryHours);
    }
  });
  const customBox = document.getElementById('custom-history-box');
  const customInput = document.getElementById('cfg-history-hours');
  if (customBox) {
    customBox.classList.toggle('hidden', !showCustom);
  }
  if (customInput && showCustom) {
    customInput.value = String(state.currentHistoryHours);
  }
}

export function switchModel(model) {
  state.currentModel = model;
  localStorage.setItem('chilema_model', state.currentModel);
  updateModelUI();
  let modelName = 'TypeSafe Jev';
  if (state.currentModel.startsWith('gemini')) {
    modelName = 'Google Gemini Decision 1';
  } else if (state.currentModel.startsWith('d1')) {
    modelName = 'Liquid D1';
  }
  showToast(`已切换至 ${modelName} 决策内核`);
}

const GATEWAY_DEFAULT_URL = 'https://eat.march7th.codes';
const GATEWAY_PRESETS = [
  { id: 'default', label: '默认 (eat.march7th.codes)', url: GATEWAY_DEFAULT_URL },
  { id: 'jev', label: 'Jev', url: 'https://api.typesafe.ai' },
  { id: 'gemini', label: 'Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/decisions' },
  { id: 'd1', label: 'D1', url: 'https://api.liquid.ai/decisions' },
  { id: 'custom', label: '自定义', url: null }
];

function detectGatewayPresetId(rawUrl) {
  const clean = (rawUrl || '').trim().replace(/\/+$/, '').toLowerCase();
  if (!clean || clean === GATEWAY_DEFAULT_URL.toLowerCase()) return 'default';
  const match = GATEWAY_PRESETS.find(p => p.url && p.url.toLowerCase() === clean);
  return match ? match.id : 'custom';
}

export function renderGatewayPresets(activePresetId) {
  const presetsBox = document.getElementById('gateway-presets');
  if (!presetsBox) return;
  const activeId = activePresetId || detectGatewayPresetId(state.currentBaseUrl);
  presetsBox.innerHTML = GATEWAY_PRESETS.map(p => `
    <button
      type="button"
      class="history-chip gateway-choice-chip${activeId === p.id ? ' active' : ''}"
      onclick="setPresetUrl('${p.id}')"
    >${p.label}</button>
  `).join('');
  const input = document.getElementById('cfg-base-url');
  if (input) {
    input.readOnly = activeId !== 'custom';
  }
}

export function updateModelUI() {
  const isGemini = state.currentModel.startsWith('gemini');
  const isD1 = state.currentModel.startsWith('d1');
  const btnGemini = document.getElementById('btn-model-gemini');
  const btnJev = document.getElementById('btn-model-jev');
  const btnD1 = document.getElementById('btn-model-d1');
  btnGemini?.classList.toggle('model-tab-active', isGemini);
  btnD1?.classList.toggle('model-tab-active', isD1);
  btnJev?.classList.toggle('model-tab-active', !isGemini && !isD1);

  const keyInput = document.getElementById('cfg-api-key');
  if (keyInput) {
    if (isGemini) {
      keyInput.placeholder = '输入 Google Gemini API Key (AIza...)';
    } else if (isD1) {
      keyInput.placeholder = '输入 Liquid API Key ($LIQUID_API_KEY)';
    } else {
      keyInput.placeholder = '输入 TypeSafe API Key (apikey_... 或 vck_...)';
    }
  }

  renderGatewayPresets();

  const container = document.getElementById('quick-tags-container');
  if (container && container.children.length === 0) {
    renderQuickTags(state.appCopy?.input?.quick_tags);
  }

  renderFooter(getCopy('brand.footer', '吃了么 · 随性就餐决策 · SYSTEM 1 MODEL'));
}

export function renderFooter(tagline) {
  const text = tagline || getCopy('brand.footer', '吃了么 · 随性就餐决策 · SYSTEM 1 MODEL');
  const taglineEl = document.getElementById('footer-tagline');
  if (taglineEl) {
    taglineEl.textContent = text;
    return;
  }
  const footerEl = document.getElementById('footer-text');
  if (footerEl) {
    footerEl.textContent = text;
  }
}

export function openSettingsModal() {
  const modal = document.getElementById('settings-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  const apiKeyEl = document.getElementById('cfg-api-key');
  const baseUrlEl = document.getElementById('cfg-base-url');
  if (apiKeyEl) apiKeyEl.value = state.currentApiKey;
  if (baseUrlEl) {
    baseUrlEl.value = state.currentBaseUrl ? state.currentBaseUrl : GATEWAY_DEFAULT_URL;
  }
  updateModelUI();
  updateHistoryHoursUI();
  renderCandidateChips();
  renderHistoryLogs();
  updateStatusBadges();
}

export function saveSettingsInputs() {
  const apiKeyEl = document.getElementById('cfg-api-key');
  const baseUrlEl = document.getElementById('cfg-base-url');
  const customHourEl = document.getElementById('cfg-history-hours');
  if (apiKeyEl) state.currentApiKey = apiKeyEl.value.trim();
  if (baseUrlEl) {
    const raw = baseUrlEl.value.trim().replace(/\/+$/, '');
    state.currentBaseUrl = raw.toLowerCase() === GATEWAY_DEFAULT_URL.toLowerCase() ? '' : raw;
  }
  if (customHourEl && !document.getElementById('custom-history-box')?.classList.contains('hidden')) {
    saveCustomHistoryHours(customHourEl.value);
  }
  saveLocalState();
}

export function closeSettingsModal() {
  saveSettingsInputs();
  document.getElementById('settings-modal')?.classList.add('hidden');
}

export function saveSettingsAndNotify() {
  saveSettingsInputs();
  showToast('设置与菜单已保存在本机！');
  document.getElementById('settings-modal')?.classList.add('hidden');
}

export function toggleKeyVisibility() {
  const input = document.getElementById('cfg-api-key');
  const btn = document.getElementById('btn-toggle-key');
  if (!input || !btn) return;
  if (input.type === 'password') {
    input.type = 'text';
    btn.innerText = '隐藏';
  } else {
    input.type = 'password';
    btn.innerText = '显示';
  }
}

export function setPresetUrl(presetOrUrl) {
  const input = document.getElementById('cfg-base-url');
  if (presetOrUrl === 'custom') {
    if (input) {
      input.readOnly = false;
      if (input.value.trim().replace(/\/+$/, '').toLowerCase() === GATEWAY_DEFAULT_URL.toLowerCase()) {
        input.value = '';
      }
      input.focus();
    }
    renderGatewayPresets('custom');
    showToast('请输入自定义模型网关 URL');
    return;
  }
  const preset = GATEWAY_PRESETS.find(p => p.id === presetOrUrl);
  const displayUrl = preset ? preset.url : presetOrUrl;
  const storedUrl = !displayUrl || displayUrl.toLowerCase() === GATEWAY_DEFAULT_URL.toLowerCase() ? '' : displayUrl;
  if (input) input.value = displayUrl || GATEWAY_DEFAULT_URL;
  state.currentBaseUrl = storedUrl;
  saveLocalState();
  renderGatewayPresets(preset ? preset.id : detectGatewayPresetId(storedUrl));
  if (preset?.id === 'default' || !storedUrl) {
    showToast('已恢复默认网关 (eat.march7th.codes)');
  } else {
    showToast(`已切换至 ${preset ? preset.label : storedUrl} 网关`);
  }
}

export function renderCandidateChips() {
  const container = document.getElementById('candidate-chips');
  if (!container) return;
  container.innerHTML = '';
  state.currentCandidates.forEach(name => {
    const chip = document.createElement('div');
    chip.className = 'candidate-chip';
    chip.innerHTML = `
      <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${name}</span>
      <button onclick="removeCandidate('${name}')">✕</button>
    `;
    container.appendChild(chip);
  });
  const countEl = document.getElementById('cfg-pool-count');
  if (countEl) countEl.innerText = `共 ${state.currentCandidates.length} 款`;
}

export function addCandidate() {
  const input = document.getElementById('new-candidate-name');
  if (!input) return;
  const name = input.value.trim();
  if (!name) return;
  if (state.currentCandidates.includes(name)) {
    showToast('该选项已在候选池中');
    return;
  }
  state.currentCandidates.push(name);
  input.value = '';
  saveLocalState();
  renderCandidateChips();
  updateStatusBadges();
  showToast(`已添加【${name}】`);
}

export function removeCandidate(name) {
  state.currentCandidates = state.currentCandidates.filter(c => c !== name);
  saveLocalState();
  renderCandidateChips();
  updateStatusBadges();
  showToast(`已移除【${name}】`);
}

export function resetPresetCandidates() {
  state.currentCandidates = [...DEFAULT_PRESET_CANDIDATES];
  saveLocalState();
  renderCandidateChips();
  updateStatusBadges();
  renderWelcomePool();
  showToast('已恢复预设 10 款推荐菜单');
}

export function renderHistoryLogs() {
  const container = document.getElementById('history-log-list');
  if (!container) return;
  container.innerHTML = '';
  if (state.currentHistory.length === 0) {
    container.innerHTML = '<div style="padding: 6px 0; color: #8A765E;">暂无用餐记录</div>';
    return;
  }
  state.currentHistory.slice(-8).reverse().forEach(h => {
    const item = document.createElement('div');
    item.style.display = 'flex';
    item.style.justifyContent = 'space-between';
    item.style.padding = '3px 0';
    item.style.borderBottom = '1px dashed rgba(140, 108, 68, 0.3)';
    const tStr = (h.timestamp || '').slice(5, 16).replace('T', ' ');
    item.innerHTML = `
      <span style="font-weight: 700; color: var(--ink-espresso);">${h.candidate}</span>
      <span style="font-size: 10px; color: #8A765E;">${tStr}</span>
    `;
    container.appendChild(item);
  });
}

export function clearLocalHistory() {
  state.currentHistory = [];
  saveLocalState();
  renderHistoryLogs();
  updateStatusBadges();
  showToast('已清空用餐历史');
}

export function renderExclusions() {
  const box = document.getElementById('exclusions-box');
  const pills = document.getElementById('exclusions-pills');
  if (!box || !pills) return;
  pills.innerHTML = '';
  if (state.currentExclusions.size === 0) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  state.currentExclusions.forEach(item => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'crossed-item';
    btn.title = '点击恢复';
    const labelSpan = document.createElement('span');
    labelSpan.textContent = item;
    btn.appendChild(labelSpan);
    btn.insertAdjacentHTML('beforeend', `
      <svg class="strike-svg" viewBox="0 0 80 14" preserveAspectRatio="none" aria-hidden="true">
        <path d="M2 8 Q24 5, 42 7 T78 6" fill="none" stroke="#B8271B" stroke-width="2" stroke-linecap="round"/>
        <path d="M4 11 Q30 8, 52 10 T76 8" fill="none" stroke="#B8271B" stroke-width="1.3" stroke-linecap="round" opacity="0.85"/>
      </svg>
      <span class="red-x">×</span>
    `);
    btn.addEventListener('click', () => removeExclusion(item));
    pills.appendChild(btn);
  });
}

const DEFAULT_QUICK_TAGS = [
  { label: '热汤碳水', text: '今天好累，想吃热汤碳水炸弹' },
  { label: '清淡易消化', text: '胃有点不适，吃点清淡好消化的，拒绝油炸和辣' },
  { label: '来顿好的犒劳', text: '辛苦了来顿好的硬菜犒劳自己，预算充足有肉就行' },
  { label: '随便都行', text: '随便来个，吃啥都行无所谓' }
];

export function syncQuickTagsWithInput() {
  const input = document.getElementById('craving-input');
  const currentVal = (input?.value || '').trim();
  document.querySelectorAll('#quick-tags-container .check-item').forEach(btn => {
    const tagText = (btn.getAttribute('data-text') || '').trim();
    btn.classList.toggle('checked', Boolean(currentVal) && currentVal === tagText);
  });
}

export function renderQuickTags(tags) {
  const container = document.getElementById('quick-tags-container');
  if (!container) return;
  const list = Array.isArray(tags) && tags.length > 0 ? tags : DEFAULT_QUICK_TAGS;
  container.innerHTML = '';
  list.forEach(t => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'check-item';
    btn.setAttribute('data-text', t.text);
    btn.innerHTML = `
      <span class="check-box">
        <svg class="check-mark-svg" viewBox="0 0 20 18" aria-hidden="true">
          <path d="M3 10.5 L7.5 14.5 Q12 8.5 18.5 2" fill="none" stroke="#B8271B" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </span>
    `;
    const labelSpan = document.createElement('span');
    labelSpan.textContent = t.label;
    btn.appendChild(labelSpan);

    btn.addEventListener('click', () => {
      const input = document.getElementById('craving-input');
      const isChecked = btn.classList.contains('checked');
      if (isChecked) {
        btn.classList.remove('checked');
        if (input && input.value.trim() === t.text.trim()) {
          input.value = '';
        }
      } else {
        container.querySelectorAll('.check-item').forEach(el => el.classList.remove('checked'));
        btn.classList.add('checked');
        if (input) input.value = t.text;
      }
      playClickSound();
    });
    container.appendChild(btn);
  });
  syncQuickTagsWithInput();
}

export function removeExclusion(item) {
  state.currentExclusions.delete(item);
  renderExclusions();
  showToast(`已恢复【${item}】`);
}

export function renderWelcomePool() {
  const grid = document.getElementById('welcome-preset-grid');
  const countEl = document.getElementById('welcome-pool-count');
  const customWrap = document.getElementById('welcome-custom-wrap');
  const customChips = document.getElementById('welcome-custom-chips');
  const emptyWarn = document.getElementById('welcome-empty-warn');
  if (countEl) {
    countEl.innerText = `当前候选池已选 ${state.currentCandidates.length} 项`;
  }
  if (emptyWarn) {
    emptyWarn.classList.toggle('hidden', state.currentCandidates.length > 0);
  }
  if (grid) {
    grid.innerHTML = '';
    DEFAULT_PRESET_CANDIDATES.forEach(dish => {
      const checked = state.currentCandidates.includes(dish);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `welcome-preset-item${checked ? ' checked' : ''}`;
      btn.innerHTML = `
        <span class="check-box">
          <svg class="check-mark-svg" viewBox="0 0 20 18" aria-hidden="true">
            <path d="M3 10.5 L7.5 14.5 Q12 8.5 18.5 2" fill="none" stroke="#B8271B" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </span>
      `;
      const nameSpan = document.createElement('span');
      nameSpan.className = 'welcome-preset-name';
      nameSpan.textContent = dish;
      btn.appendChild(nameSpan);
      btn.addEventListener('click', () => toggleWelcomePreset(dish));
      grid.appendChild(btn);
    });
  }
  if (customWrap && customChips) {
    const customItems = state.currentCandidates.filter(c => !DEFAULT_PRESET_CANDIDATES.includes(c));
    customWrap.classList.toggle('hidden', customItems.length === 0);
    customChips.innerHTML = '';
    customItems.forEach(item => {
      const chip = document.createElement('span');
      chip.className = 'candidate-chip';
      const txt = document.createElement('span');
      txt.textContent = item;
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.textContent = '×';
      rmBtn.addEventListener('click', () => removeWelcomeCustomCandidate(item));
      chip.appendChild(txt);
      chip.appendChild(rmBtn);
      customChips.appendChild(chip);
    });
  }
}

export function toggleWelcomePreset(dish) {
  if (state.currentCandidates.includes(dish)) {
    state.currentCandidates = state.currentCandidates.filter(c => c !== dish);
  } else {
    state.currentCandidates = [...state.currentCandidates, dish];
  }
  saveLocalState();
  renderWelcomePool();
  updateStatusBadges();
  renderCandidateChips();
}

export function selectAllWelcomePresets() {
  const customItems = state.currentCandidates.filter(c => !DEFAULT_PRESET_CANDIDATES.includes(c));
  state.currentCandidates = [...customItems, ...DEFAULT_PRESET_CANDIDATES];
  saveLocalState();
  renderWelcomePool();
  updateStatusBadges();
  renderCandidateChips();
}

export function clearAllWelcomePresets() {
  state.currentCandidates = [];
  saveLocalState();
  renderWelcomePool();
  updateStatusBadges();
  renderCandidateChips();
}

export function addWelcomeCustomCandidate() {
  const input = document.getElementById('welcome-custom-name');
  if (!input) return;
  const name = input.value.trim();
  if (!name) {
    input.focus();
    return;
  }
  if (state.currentCandidates.includes(name)) {
    showToast('该选项已在候选池中');
    return;
  }
  state.currentCandidates = [...state.currentCandidates, name];
  input.value = '';
  saveLocalState();
  renderWelcomePool();
  updateStatusBadges();
  renderCandidateChips();
  showToast(`已添加【${name}】`);
}

export function removeWelcomeCustomCandidate(name) {
  state.currentCandidates = state.currentCandidates.filter(c => c !== name);
  saveLocalState();
  renderWelcomePool();
  updateStatusBadges();
  renderCandidateChips();
  showToast(`已移除【${name}】`);
}

export function openWelcomeModal() {
  const modal = document.getElementById('welcome-modal');
  if (!modal) return;
  renderWelcomePool();
  modal.classList.remove('hidden');
}

export function openWelcomeFromSettings() {
  closeSettingsModal();
  openWelcomeModal();
}

export function checkFirstTimeWelcome() {
  const hasSeen = localStorage.getItem('chilema_welcome_shown');
  if (!hasSeen) {
    openWelcomeModal();
  }
}

export function dismissWelcomeModal(goToSettings = false) {
  if (state.currentCandidates.length === 0) {
    showToast('请至少勾选或添加 1 个菜品后再开始点单');
    return;
  }
  const modal = document.getElementById('welcome-modal');
  if (modal) modal.classList.add('hidden');
  localStorage.setItem('chilema_welcome_shown', 'true');
  if (goToSettings) {
    openSettingsModal();
  }
}

export function closeWelcomeModal() {
  dismissWelcomeModal(false);
}

export function applyCopy() {
  const copy = state.appCopy;
  if (!copy) return;

  if (copy.brand) {
    if (copy.brand.name) {
      document.title = copy.brand.name;
      const el = document.getElementById('brand-title');
      if (el) el.innerText = copy.brand.name;
    }
    if (copy.brand.subtitle) {
      const el = document.getElementById('brand-subtitle');
      if (el) el.innerHTML = copy.brand.subtitle.replace('：', '：<br/>');
    }
    if (copy.brand.footer) {
      renderFooter(copy.brand.footer);
    }
  }

  if (copy.nav) {
    const bbLabel = document.getElementById('blindbox-nav-label');
    if (bbLabel && copy.nav.blind_box) bbLabel.innerText = copy.nav.blind_box;
    const sLabel = document.getElementById('settings-nav-label');
    if (sLabel && copy.nav.settings) sLabel.innerText = copy.nav.settings;
  }

  if (copy.input) {
    const lTitle = document.getElementById('label-input-title');
    if (lTitle && copy.input.label) lTitle.innerText = copy.input.label;
    const cInput = document.getElementById('craving-input');
    if (cInput && copy.input.placeholder) cInput.placeholder = copy.input.placeholder;
    const qLabel = document.getElementById('label-quick-tags');
    if (qLabel && copy.input.quick_label) qLabel.innerText = copy.input.quick_label;
    const sBtnText = document.getElementById('btn-decide-text');
    if (sBtnText && copy.input.slap_button) sBtnText.innerText = copy.input.slap_button;
    const sSlot = document.getElementById('label-dispenser-slot');
    if (sSlot && copy.input.dispenser_slot) sSlot.innerText = copy.input.dispenser_slot;
    const ePrefix = document.getElementById('label-excl-prefix');
    if (ePrefix && copy.input.exclusion_prefix) ePrefix.innerText = copy.input.exclusion_prefix;

    if (Array.isArray(copy.input.quick_tags) && copy.input.quick_tags.length > 0) {
      renderQuickTags(copy.input.quick_tags);
    }
  }

  if (copy.modals) {
    if (copy.modals.settings) {
      const s = copy.modals.settings;
      const sTitle = document.getElementById('settings-modal-title') || document.querySelector('#settings-modal .modal-head span');
      if (sTitle && s.title) sTitle.innerText = s.title;
      const sSave = document.getElementById('btn-save-settings');
      if (sSave && s.btn_save) sSave.innerText = s.btn_save;
    }
    if (copy.modals.welcome) {
      const w = copy.modals.welcome;
      const wTitle = document.querySelector('#welcome-modal .modal-head span');
      if (wTitle && w.title) wTitle.innerText = w.title;
      const wDesc = document.querySelector('#welcome-modal .modal-content > p');
      if (wDesc && w.desc) wDesc.innerText = w.desc;
      const btnDismiss = document.querySelector('#welcome-modal .btn-eat');
      if (btnDismiss && w.btn_dismiss) btnDismiss.innerText = w.btn_dismiss;
      const btnSettings = document.querySelector('#welcome-modal .btn-revoke');
      if (btnSettings && w.btn_settings) btnSettings.innerText = w.btn_settings;
    }
    if (copy.modals.blind_box) {
      const b = copy.modals.blind_box;
      const bTitle = document.querySelector('#blindbox-modal .modal-head span');
      if (bTitle && b.title) bTitle.innerText = b.title;
      const bRoll = document.getElementById('btn-roll-blindbox');
      if (bRoll && b.btn_roll) bRoll.innerText = b.btn_roll;
      const bAccept = document.getElementById('btn-accept-blindbox');
      if (bAccept && b.btn_accept) bAccept.innerText = b.btn_accept;
    }
    if (copy.modals.duel) {
      const d = copy.modals.duel;
      const dTitle = document.querySelector('#duel-modal .modal-head span');
      if (dTitle && d.title) dTitle.innerText = d.title;
      const dSpin = document.getElementById('btn-spin-duel');
      if (dSpin && d.btn_spin) dSpin.innerText = d.btn_spin;
      const dAccept = document.getElementById('btn-accept-duel');
      if (dAccept && d.btn_accept) dAccept.innerText = d.btn_accept;
    }
    if (copy.modals.share) {
      const sh = copy.modals.share;
      const shTitle = document.getElementById('share-modal-title');
      if (shTitle && sh.title) shTitle.innerText = sh.title;
      const shHint = document.getElementById('share-modal-hint');
      if (shHint && sh.hint) shHint.innerText = sh.hint;
      const btnCopy = document.getElementById('btn-share-copy');
      if (btnCopy && sh.btn_copy_link) btnCopy.innerText = sh.btn_copy_link;
      const btnSave = document.getElementById('btn-share-save');
      if (btnSave && sh.btn_save_image) btnSave.innerText = sh.btn_save_image;
    }
  }
}
