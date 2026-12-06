let cachedChatId = null;

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function telegramRequest(method, options = {}) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not configured');

  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    ...options,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) {
    const error = new Error(result.description || `Telegram ${method} failed (${response.status})`);
    error.telegramResponse = result;
    throw error;
  }
  return result;
}

async function resolveChatId() {
  if (process.env.TELEGRAM_CHAT_ID) return process.env.TELEGRAM_CHAT_ID;
  if (cachedChatId) return cachedChatId;

  const ownerId = String(process.env.TELEGRAM_OWNER_ID || '').trim();
  if (!ownerId) {
    throw new Error('Set TELEGRAM_CHAT_ID or TELEGRAM_OWNER_ID before enabling Telegram receipt notifications');
  }

  const { result: updates = [] } = await telegramRequest('getUpdates');
  const ownerStart = (updates || [])
    .filter(update => update.message?.chat?.type === 'private'
      && String(update.message.from?.id) === ownerId
      && /^\/start(?:@\w+)?(?:\s|$)/i.test(String(update.message.text || '').trim()))
    .sort((left, right) => right.update_id - left.update_id)[0];

  if (!ownerStart?.message?.chat?.id) {
    throw new Error('Telegram owner must send /start to the bot before receipt notifications can be delivered');
  }

  cachedChatId = String(ownerStart.message.chat.id);
  return cachedChatId;
}

function createCaption(details) {
  const amountUsd = (Number(details.amountCents) / 100).toFixed(2);
  const amountKhr = Math.round(Number(details.amountCents) / 100 * 4100)
    .toLocaleString('en-US');
  const aiResult = details.aiVerification?.verified
    ? '✅ AI Verified'
    : '⚠️ Needs Manual Check';
  const summary = String(details.aiVerification?.summaryKm || 'សូមពិនិត្យវិក្កយបត្រដោយដៃ។').slice(0, 350);
  const studentName = [details.studentNameKh, details.studentNameEn].filter(Boolean).join(' / ') || '—';

  return [
    '💳 <b>School Fee Payment Receipt</b>',
    `👤 <b>Student:</b> ${escapeHtml(studentName)}`,
    `🏫 <b>Class:</b> ${escapeHtml(details.className || '—')}`,
    ...(details.itemDescription
      ? [`🧾 <b>Item:</b> ${escapeHtml(details.itemDescription)}`]
      : []),
    `📅 <b>Month:</b> ${escapeHtml(details.month || '—')}`,
    `💰 <b>Amount:</b> $${amountUsd} / ៛${amountKhr}`,
    `🔖 <b>Reference:</b> <code>${escapeHtml(details.referenceNumber || '—')}</code>`,
    `🆔 <b>Request No:</b> <code>${escapeHtml(details.requestNo || '—')}</code>`,
    `👪 <b>Parent:</b> ${escapeHtml(details.parentName || '—')}`,
    `🤖 <b>AI:</b> ${aiResult}`,
    `📝 <b>AI notes:</b> ${escapeHtml(summary)}`,
    `📨 <b>Submission:</b> ${escapeHtml(details.submissionStatus || '⚠️ Needs Review')}`,
  ].join('\n');
}

async function sendPaymentReceiptToTelegram({
  payment,
  student,
  parent,
  receiptBuffer,
  mimeType,
  aiResult,
  className,
  month,
  itemDescription,
}) {
  const chatId = await resolveChatId();
  const extensions = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };
  const aiVerification = aiResult?.aiVerification || aiResult;
  const formData = new FormData();
  formData.append('chat_id', chatId);
  formData.append('caption', createCaption({
    amountCents: payment.amountCents,
    referenceNumber: payment.transactionReference,
    requestNo: payment.requestNo,
    studentNameKh: student.nameKh,
    studentNameEn: student.nameEn,
    className: className || student.classId?.name,
    month: month || payment.invoiceId?.month,
    itemDescription,
    parentName: parent.name,
    aiVerification,
    submissionStatus: '✅ Submitted',
  }));
  formData.append('parse_mode', 'HTML');
  formData.append(
    'photo',
    new Blob([receiptBuffer], { type: mimeType }),
    `payment-receipt.${extensions[mimeType] || 'jpg'}`
  );

  return telegramRequest('sendPhoto', {
    method: 'POST',
    body: formData,
  });
}

module.exports = { sendPaymentReceiptToTelegram, createCaption };
