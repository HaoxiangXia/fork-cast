// Ticket Dispenser Component (Thermal Receipt Metaphor)

import { playClickSound, playStampSound } from './audio.js';
import { state, getCopy, saveLocalState } from './storage.js';
import { createQRCodeSVG, createQRCodeMatrix } from './qrcode.js';
import {
  showToast,
  updateStatusBadges,
  renderExclusions,
  openSettingsModal,
  syncQuickTagsWithInput
} from './ui.js';
import { openBlindBoxModal } from './blindbox.js';
import { openDuelModal } from './duel.js';

let lastDecisionData = null;
export function renderTicket(data) {
  const stage = document.getElementById('ticket-stage');
  if (!stage) return;
  stage.classList.remove('hidden');

  // Auto-log to client history if verdict was accepted/logged
  if (data.auto_logged && data.history_entry) {
    state.currentHistory.push(data.history_entry);
    saveLocalState();
  }

  lastDecisionData = data;
  const now = new Date();
  const timeStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
  const serialNo = `FC-${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}-${Math.floor(1000 + Math.random()*9000)}`;

  let stampMarkup = '';
  let actionButtons = '';
  let probRows = '';

  const stampMap = {
    decisive_pick: getCopy('ticket.stamps.decisive', '拍板落定'),
    soft_pick: getCopy('ticket.stamps.soft', '倾向建议'),
    impasse: getCopy('ticket.stamps.impasse', '神仙难救'),
    indifference: getCopy('ticket.stamps.indifference', '盲盒邀约'),
    dilemma_duel: '势均力敌'
  };
  const stampText = stampMap[data.verdict] || getCopy('ticket.stamps.' + data.verdict, '拍板落定');
  const btnEatText = getCopy('ticket.actions.eat', '去吃！');
  const btnShareText = getCopy('ticket.actions.share', '分享餐券');
  const btnRevokeText = getCopy('ticket.actions.revoke', '撤销并排除');
  const btnRefocusText = getCopy('ticket.actions.refocus', '重新整理需求');
  const btnBlindBoxText = getCopy('ticket.actions.draw_blind_box', '直接抽个盲盒');
  const dishTitle = data.primary ? data.primary : (data.verdict === 'impasse' ? '喝杯热水' : '全池随选');
  const shareUrl = `${window.location.origin}${window.location.pathname}?share=1&dish=${encodeURIComponent(dishTitle)}`;
  const qrSvg = createQRCodeSVG(shareUrl, 56);

  if (data.verdict === 'decisive_pick' || data.verdict === 'soft_pick') {
    stampMarkup = `<div class="stamp-seal ${data.verdict === 'soft_pick' ? 'soft' : 'decisive'}">${stampText}</div>`;
    actionButtons = `
      <button onclick="acceptMeal('${dishTitle}')" class="btn-eat">${btnEatText}</button>
      <button type="button" onclick="openShareModal()" class="btn-share-ticket">${btnShareText}</button>
      <button onclick="revokeDecision('${dishTitle}')" class="btn-revoke">${btnRevokeText}</button>
    `;
  } else if (data.verdict === 'impasse') {
    stampMarkup = `<div class="stamp-seal impasse">${stampText}</div>`;
    actionButtons = `
      <button onclick="refocusInput()" class="btn-eat" style="background: linear-gradient(180deg, #3D2B1D 0%, #24180F 100%); flex: 1;">${btnRefocusText}</button>
      <button type="button" onclick="openShareModal()" class="btn-share-ticket" style="flex: 1;">${btnShareText}</button>
    `;
  } else if (data.verdict === 'indifference') {
    stampMarkup = `<div class="stamp-seal indifference">${stampText}</div>`;
    actionButtons = `
      <button onclick="openBlindBoxModal()" class="btn-eat" style="background: linear-gradient(180deg, #D8B979 0%, #A98643 100%); color: #261807; text-shadow: 0 1px 0 rgba(255, 244, 210, 0.65); flex: 1;">${btnBlindBoxText}</button>
      <button type="button" onclick="openShareModal()" class="btn-share-ticket" style="flex: 1;">${btnShareText}</button>
    `;
  } else if (data.verdict === 'dilemma_duel') {
    stampMarkup = `<div class="stamp-seal duel">势均力敌</div>`;
    actionButtons = `
      <button onclick="acceptMeal('${dishTitle}')" class="btn-eat">${getCopy('ticket.actions.accept_duel', '接受对决，去吃！')}</button>
      <button type="button" onclick="openShareModal()" class="btn-share-ticket">${btnShareText}</button>
      <button onclick="openDuelModal()" class="btn-revoke" style="color: #FAD37C; border-color: #A98643;">${getCopy('ticket.actions.view_duel', '查看对决轮盘')}</button>
    `;
  }

  if (data.probabilities && Object.keys(data.probabilities).length > 0) {
    const topPairs = Object.entries(data.probabilities)
      .sort((a,b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k,v]) => `${k}: ${(v*100).toFixed(0)}%`)
      .join('  |  ');
    probRows = `
      <div class="prob-breakdown">
        <div class="prob-top-row">
          <span>${getCopy('ticket.labels.confidence', 'System 1 校准置信度')}</span>
          <span>${(data.confidence*100).toFixed(0)}%</span>
        </div>
        <div class="prob-dist-row">
          ${getCopy('ticket.labels.distribution', '候选分布:')} ${topPairs}
        </div>
      </div>
    `;
  }

  stage.innerHTML = `
    <div class="ticket-assembly">
      <div class="ticket-paper-card dispensing">
        <article class="diner-ticket">
          <div class="diner-inner-frame">
            ${stampMarkup}
            <div class="ticket-header">
              <div class="ticket-brand">${getCopy('ticket.header_brand', '吃了么 · 冰室点餐联单')}</div>
              <div class="ticket-time">${timeStr}</div>
            </div>
            <div class="ticket-verdict-box">
              <div class="verdict-dish">${dishTitle}</div>
              ${data.alternatives && data.alternatives.length > 0 ? `<div class="verdict-alt">${getCopy('ticket.labels.alternatives_prefix', '备选:')} ${data.alternatives.join('、')}</div>` : ''}
            </div>
            <div class="ticket-quote">“${data.message}”</div>
            ${probRows}
            <div class="receipt-footer-section">
              <div class="receipt-qr-row">
                <div class="receipt-qr-box">${qrSvg}</div>
                <div class="receipt-qr-meta">
                  <div class="receipt-serial">${getCopy('ticket.labels.serial_prefix', 'NO. ')}${serialNo}</div>
                  <div class="receipt-qr-title">${getCopy('ticket.labels.qr_title', '扫码核验 · 查看同款决策')}</div>
                  <div class="receipt-qr-sub">${getCopy('ticket.labels.qr_sub', '吃了么 · 随性就餐决策机')}</div>
                  <div class="receipt-engine-tag">${getCopy('ticket.labels.qr_tag', 'SYSTEM 1 MODEL PROBABILISTIC PICK')}</div>
                </div>
              </div>
              <div class="receipt-notice">${getCopy('ticket.labels.notice', '※ 凭此券准时就餐 · 建议趁热享用 ※')}</div>
            </div>
          </div>
        </article>
        <div class="ticket-sawtooth" aria-hidden="true"></div>
      </div>
      <div class="ticket-controls key-tray">
        ${actionButtons}
      </div>
    </div>
  `;

  playStampSound();
  updateStatusBadges();
}

export function acceptMeal(name) {
  playClickSound();
  const toastMsg = getCopy('toasts.accepted', '已选定：【{candidate}】').replace('{candidate}', name);
  showToast(toastMsg);
  document.getElementById('ticket-stage')?.classList.add('hidden');
  const cravingInput = document.getElementById('craving-input');
  if (cravingInput) cravingInput.value = '';
  syncQuickTagsWithInput();
  updateStatusBadges();
}

export function revokeDecision(name) {
  playClickSound();
  if (state.currentHistory.length > 0) {
    state.currentHistory.pop();
    saveLocalState();
  }

  state.currentExclusions.add(name);
  renderExclusions();
  document.getElementById('ticket-stage')?.classList.add('hidden');
  document.getElementById('craving-input')?.focus();

  const toastMsg = getCopy('toasts.revoked', '已撤销【{candidate}】，本次已临时排除').replace('{candidate}', name);
  showToast(toastMsg);
  updateStatusBadges();
}

export function refocusInput() {
  document.getElementById('ticket-stage')?.classList.add('hidden');
  document.getElementById('craving-input')?.focus();
}

export function openShareModal() {
  const modal = document.getElementById('share-modal');
  if (!modal) return;
  const stage = document.getElementById('share-preview-stage');
  const paperCard = document.querySelector('.ticket-paper-card');
  if (stage && paperCard) {
    stage.innerHTML = paperCard.outerHTML;
  }
  modal.classList.remove('hidden');
}

export function closeShareModal() {
  const modal = document.getElementById('share-modal');
  if (modal) modal.classList.add('hidden');
}

export function copyShareLink() {
  if (!lastDecisionData) return;
  const dish = lastDecisionData.primary || '就餐决策';
  const url = `${window.location.origin}${window.location.pathname}?share=1&dish=${encodeURIComponent(dish)}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(() => {
      showToast(getCopy('toasts.link_copied', '分享链接已复制到剪贴板！'));
    }).catch(() => {
      prompt('长按复制分享链接：', url);
    });
  } else {
    prompt('长按复制分享链接：', url);
  }
}

export async function saveShareImage() {
  if (!lastDecisionData) return;
  const data = lastDecisionData;
  const dish = data.primary || '就餐决策';
  const msg = data.message || '';
  const verdict = data.verdict || 'decisive_pick';
  const conf = data.confidence !== undefined ? data.confidence : 0.95;
  const alts = Array.isArray(data.alternatives) ? data.alternatives : [];
  const now = new Date();
  const timeStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
  const serialNo = `FC-${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}-${Math.floor(1000 + Math.random()*9000)}`;
  const shareUrl = `${window.location.origin}${window.location.pathname}?share=1&dish=${encodeURIComponent(dish)}`;

  const stampMap = {
    decisive_pick: { text: getCopy('ticket.stamps.decisive', '拍板落定'), color: '#B8271B' },
    soft_pick: { text: getCopy('ticket.stamps.soft', '倾向建议'), color: '#9E6D18' },
    impasse: { text: getCopy('ticket.stamps.impasse', '神仙难救'), color: '#3E3328' },
    indifference: { text: getCopy('ticket.stamps.indifference', '盲盒邀约'), color: '#9E6D18' },
    dilemma_duel: { text: '势均力敌', color: '#A85B10' }
  };
  const stamp = stampMap[verdict] || { text: '拍板落定', color: '#B8271B' };

  // Load logo icon
  const logoImg = new Image();
  logoImg.crossOrigin = 'anonymous';
  logoImg.src = '/static/apple-touch-icon.png';
  await new Promise(r => {
    logoImg.onload = r;
    logoImg.onerror = r;
    setTimeout(r, 250);
  });
  const userCraving = document.getElementById('craving-input')?.value?.trim() || data.craving || '';
  const displayCraving = userCraving ? `“${userCraving.length > 22 ? userCraving.slice(0, 22) + '...' : userCraving}”` : '“随性就餐，直接拍板”';

  // Measure distribution
  const probs = data.probabilities && Object.keys(data.probabilities).length > 0 ? data.probabilities : null;
  let topPairsStr = '';
  if (probs) {
    topPairsStr = Object.entries(probs)
      .sort((a,b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k,v]) => `${k}: ${(v*100).toFixed(0)}%`)
      .join('  |  ');
  }

  // Pre-calculate exact vertical coordinates to eliminate dead whitespace
  const w = 440;
  const cardX = 24;
  const cardW = w - 48;
  const toothW = 15;
  const toothH = 9;

  const cravingBoxY = 74;
  const cravingH = 46;
  const cravingBottom = cravingBoxY + cravingH + 20;

  // Shift slit section down with comfortable 18px margin
  const labelY = cravingBottom + 18;
  const slitY = labelY + 11;
  const cardY = slitY + 8 + 16; // 16px gap below slit

  const headerTimeY = cardY + 44;
  const dishY = cardY + 98;
  const altsH = alts.length > 0 ? 22 : 0;
  const quoteY = dishY + 16 + altsH;
  const quoteH = 42;
  const confY = quoteY + quoteH + 12;
  const confBoxH = topPairsStr ? 46 : 28;
  const divY = confY + confBoxH + 14;
  const qrBoxY = divY + 14;
  const qrX = cardX + 20;
  const qrSize = 88;
  const noticeY = qrBoxY + qrSize + 22;

  // The bottom of the ticket is exactly 18px below the notice! Zero dead whitespace!
  const cardH = (noticeY - cardY) + 18;
  const h = cardY + cardH + toothH + 28;

  const canvas = document.createElement('canvas');
  const dpr = 2;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  // Background: Dark bottle-green enamel + aged satin brass double trim
  ctx.fillStyle = '#132B22';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#A98643';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  // 1. TOP MACHINE HEADER
  ctx.fillStyle = '#0B1611';
  ctx.fillRect(4, 4, w - 8, 52);
  ctx.fillStyle = '#A98643';
  ctx.fillRect(4, 55, w - 8, 1.5);

  if (logoImg.complete && logoImg.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(36, 30, 14, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(logoImg, 22, 16, 28, 28);
    ctx.restore();
  }

  // Title "吃了么"
  ctx.fillStyle = '#D8B979';
  ctx.font = '900 18px "Songti SC", "Noto Serif SC", Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText(getCopy('brand.name', '吃了么'), 60, 36);

  // Subtitle
  ctx.font = '11px sans-serif';
  ctx.fillStyle = '#B49C6D';
  ctx.fillText(getCopy('brand.poster_subtitle', '随性就餐决策 · SYSTEM 1 MODEL'), 125, 35);

  // 2. CRAVING INPUT ZONE (诉求点菜单)
  ctx.fillStyle = '#D8B979';
  ctx.font = '800 11.5px "Songti SC", "Noto Serif SC", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(getCopy('input.label', '诉求点菜单'), 24, cravingBoxY + 13);

  ctx.fillStyle = '#FBF5E6';
  ctx.beginPath();
  ctx.roundRect(24, cravingBoxY + 20, cardW, cravingH, 5);
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(158, 48, 36, 0.55)';
  ctx.stroke();

  ctx.fillStyle = '#231911';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(displayCraving, 36, cravingBoxY + 48);

  // 3. DISPENSER SLIT (出单导槽)
  ctx.textAlign = 'center';
  ctx.font = '800 9.5px "Songti SC", "Noto Serif SC", sans-serif';
  ctx.fillStyle = '#B49C6D';
  ctx.fillText(getCopy('input.dispenser_slot', '▼ 出 单 导 槽 ▼'), w / 2, labelY);

  ctx.fillStyle = '#040705';
  ctx.beginPath();
  ctx.roundRect(36, slitY, w - 72, 9, 4);
  ctx.fill();
  ctx.fillStyle = '#A98643';
  ctx.fillRect(38, slitY, w - 76, 4);

  // 4. VINTAGE DINER ORDER SLIP
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath();
  ctx.roundRect(cardX + 4, cardY + 6, cardW, cardH, [4, 4, 0, 0]);
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(cardX, cardY + 4);
  ctx.arcTo(cardX, cardY, cardX + 4, cardY, 4);
  ctx.lineTo(cardX + cardW - 4, cardY);
  ctx.arcTo(cardX + cardW, cardY, cardX + cardW, cardY + 4, 4);
  ctx.lineTo(cardX + cardW, cardY + cardH);

  const teeth = Math.round(cardW / toothW);
  for (let i = teeth; i > 0; i--) {
    const rx = cardX + (i - 0.5) * toothW;
    const lx = cardX + (i - 1) * toothW;
    ctx.lineTo(rx, cardY + cardH + toothH);
    ctx.lineTo(lx, cardY + cardH);
  }
  ctx.lineTo(cardX, cardY + 4);
  ctx.closePath();

  ctx.fillStyle = '#FBF5E6';
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#C2B290';
  ctx.stroke();

  // Inner double-line red diner frame
  ctx.strokeStyle = 'rgba(158, 48, 36, 0.55)';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(cardX + 9, cardY + 9, cardW - 18, cardH - 16);

  // Stamp Seal
  ctx.save();
  ctx.translate(cardX + cardW - 58, cardY + 36);
  ctx.rotate(-7 * Math.PI / 180);
  ctx.strokeStyle = stamp.color;
  ctx.lineWidth = 2.2;
  ctx.strokeRect(-42, -14, 84, 28);
  ctx.fillStyle = stamp.color;
  ctx.font = 'bold 13px "Songti SC", "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(stamp.text, 0, 0);
  ctx.restore();

  // Header & Time
  ctx.fillStyle = '#8C261B';
  ctx.font = 'bold 11.5px "Songti SC", "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.fillText(getCopy('ticket.header_brand', '吃了么 · 冰室点餐联单'), cardX + cardW / 2, cardY + 28);
  ctx.font = '10px monospace';
  ctx.fillStyle = '#806B51';
  ctx.fillText(timeStr, cardX + cardW / 2, headerTimeY);

  // Dashed line
  ctx.strokeStyle = 'rgba(140, 108, 68, 0.45)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(cardX + 18, cardY + 56);
  ctx.lineTo(cardX + cardW - 18, cardY + 56);
  ctx.stroke();
  ctx.setLineDash([]);

  // Dish Title
  ctx.fillStyle = '#231911';
  ctx.font = '900 28px "Songti SC", "Noto Serif SC", Georgia, serif';
  ctx.fillText(dish, cardX + cardW / 2, dishY);

  // Alternatives
  if (alts.length > 0) {
    ctx.fillStyle = '#6B5842';
    ctx.font = '12px sans-serif';
    ctx.fillText(`${getCopy('ticket.labels.alternatives_prefix', '备选:')} ${alts.join('、')}`, cardX + cardW / 2, cardY + 120);
  }

  // Quote Box (clean flat tinted inset, no left bar)
  ctx.fillStyle = 'rgba(168, 134, 82, 0.12)';
  ctx.fillRect(cardX + 18, quoteY, cardW - 36, quoteH);
  ctx.fillStyle = '#3B2B1C';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  const displayMsg = msg.length > 24 ? msg.slice(0, 24) + '...' : msg;
  ctx.fillText(`“${displayMsg}”`, cardX + cardW / 2, quoteY + 25);

  // Confidence Box
  ctx.strokeStyle = 'rgba(140, 108, 68, 0.48)';
  ctx.setLineDash([2, 2]);
  ctx.beginPath();
  ctx.moveTo(cardX + 18, confY);
  ctx.lineTo(cardX + cardW - 18, confY);
  ctx.moveTo(cardX + 18, confY + confBoxH);
  ctx.lineTo(cardX + cardW - 18, confY + confBoxH);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = 'bold 11px monospace';
  ctx.fillStyle = '#362516';
  ctx.textAlign = 'left';
  const confLabel = getCopy('ticket.labels.confidence', 'System 1 校准置信度');
  ctx.fillText(confLabel, cardX + 26, confY + 18);
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(conf * 100)}%`, cardX + cardW - 26, confY + 18);

  ctx.textAlign = 'left';
  ctx.font = '10px sans-serif';
  ctx.fillStyle = '#6B5740';
  const distPrefix = getCopy('ticket.labels.distribution', '候选分布:');
  ctx.fillText(`${distPrefix} ${topPairsStr || '置信决策'}`, cardX + 26, confY + 36);

  // QR Code & Meta Section (Crisp 88px QR)
  ctx.fillStyle = '#FFFDF5';
  ctx.fillRect(qrX, qrBoxY, qrSize, qrSize);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#967B52';
  ctx.strokeRect(qrX, qrBoxY, qrSize, qrSize);

  try {
    const matrix = createQRCodeMatrix(shareUrl);
    const mLen = matrix.length;
    const qrCanvas = document.createElement('canvas');
    qrCanvas.width = mLen;
    qrCanvas.height = mLen;
    const qrCtx = qrCanvas.getContext('2d');
    const imgData = qrCtx.createImageData(mLen, mLen);
    for (let r = 0; r < mLen; r++) {
      for (let c = 0; c < mLen; c++) {
        const idx = (r * mLen + c) * 4;
        const dark = matrix[r][c];
        imgData.data[idx] = dark ? 35 : 255;
        imgData.data[idx + 1] = dark ? 25 : 253;
        imgData.data[idx + 2] = dark ? 17 : 245;
        imgData.data[idx + 3] = 255;
      }
    }
    qrCtx.putImageData(imgData, 0, 0);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrCanvas, qrX + 4, qrBoxY + 4, qrSize - 8, qrSize - 8);
    ctx.restore();
  } catch (qrErr) {
    console.warn('Canvas QR render fallback:', qrErr);
  }

  // Meta Text
  const metaX = qrX + qrSize + 14;
  ctx.textAlign = 'left';
  ctx.font = 'bold 10px monospace';
  ctx.fillStyle = '#422F1C';
  ctx.fillText(`${getCopy('ticket.labels.serial_prefix', 'NO. ')}${serialNo}`, metaX, qrBoxY + 18);

  ctx.font = 'bold 11px sans-serif';
  ctx.fillStyle = '#4D3722';
  ctx.fillText(getCopy('ticket.labels.qr_title', '扫码核验 · 查看同款决策'), metaX, qrBoxY + 38);

  ctx.font = '10px sans-serif';
  ctx.fillStyle = '#826B50';
  ctx.fillText(getCopy('ticket.labels.qr_sub', '吃了么 · 随性就餐决策机'), metaX, qrBoxY + 54);

  ctx.font = 'bold 8.5px monospace';
  ctx.fillStyle = '#9A722E';
  ctx.fillText(getCopy('ticket.labels.qr_tag', 'SYSTEM 1 MODEL PROBABILISTIC PICK'), metaX, qrBoxY + 70);

  // Notice
  ctx.textAlign = 'center';
  ctx.font = '9.5px "Songti SC", "Noto Serif SC", serif';
  ctx.fillStyle = '#8A6D4B';
  ctx.fillText(getCopy('ticket.labels.notice', '※ 凭此券准时就餐 · 建议趁热享用 ※'), cardX + cardW / 2, noticeY);

  const fileName = `fork-cast-${dish}.png`;
  const dataUrl = canvas.toDataURL('image/png');
  const triggerDownload = () => {
    const a = document.createElement('a');
    a.download = fileName;
    a.href = dataUrl;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast(getCopy('toasts.image_downloaded', '餐券图片已下载！'));
  };

  const isTouchMobile = typeof window !== 'undefined'
    && (navigator.maxTouchPoints > 0 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
  if (isTouchMobile && typeof navigator.share === 'function' && typeof File === 'function' && canvas.toBlob) {
    canvas.toBlob(async (blob) => {
      if (blob) {
        try {
          const file = new File([blob], fileName, { type: 'image/png' });
          if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: fileName });
            showToast(getCopy('toasts.image_downloaded', '餐券图片已下载！'));
            return;
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      triggerDownload();
    }, 'image/png');
    return;
  }

  triggerDownload();
}

export function renderSharedBanner(dish, quote) {
  const container = document.getElementById('shared-banner-container');
  if (!container) return;
  const cleanDish = dish.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const cleanQuote = quote ? quote.replace(/</g, '&lt;').replace(/>/g, '&gt;') : '随性拍板';
  const titleTpl = getCopy('shared_banner.title_prefix', '来自好友的就餐拍板：【{dish}】').replace('{dish}', cleanDish);
  const descTpl = getCopy('shared_banner.desc_prefix', '好友决策依据：“{quote}”').replace('{quote}', cleanQuote);
  const btnAdopt = getCopy('shared_banner.btn_adopt', '跟着吃同款');
  const btnDismiss = getCopy('shared_banner.btn_dismiss', '我要自己拍板');
  container.innerHTML = `
    <div class="shared-banner">
      <div class="shared-banner-title">
        <span>${titleTpl}</span>
      </div>
      <div class="shared-banner-desc">${descTpl}</div>
      <div class="shared-banner-actions">
        <button type="button" class="btn-eat" style="height: 36px; font-size: 12px; flex: 1; min-width: 0;" onclick="adoptSharedMeal('${cleanDish}')">${btnAdopt}</button>
        <button type="button" class="btn-share-ticket" style="height: 36px; font-size: 12px; flex: 1; min-width: 0;" onclick="dismissSharedBanner()">${btnDismiss}</button>
      </div>
    </div>
  `;
}

export function adoptSharedMeal(dish) {
  state.currentHistory.push({
    candidate: dish,
    timestamp: new Date().toISOString()
  });
  saveLocalState();
  const toastMsg = getCopy('toasts.shared_adopted', '已将【{dish}】加入今日就餐足迹！').replace('{dish}', dish);
  showToast(toastMsg);
}

export function dismissSharedBanner() {
  const container = document.getElementById('shared-banner-container');
  if (container) container.innerHTML = '';
  document.getElementById('craving-input')?.focus();
}
