// services/telegramService.js — Bắn thông báo tức thì về Telegram Bot của admin
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;

/**
 * Gửi thông báo yêu cầu thu mua mới tới Telegram Bot
 */
async function sendBuyRequestAlert(buyRequest) {
  const fmt = (n) => Number(n).toLocaleString('vi-VN') + ' đ';

  const text = [
    '🚨 *YÊU CẦU THU MUA MỚI — UNIMART EXPRESS*',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    `👤 *Khách hàng:* ${buyRequest.customerName}`,
    `📞 *Số điện thoại:* \`${buyRequest.phone}\``,
    `📍 *Địa chỉ:* ${buyRequest.address}`,
    `📦 *Sản phẩm:* ${buyRequest.productName || 'Không có tên'}`,
    `💰 *Giá chốt tạm tính:* *${fmt(buyRequest.instantBuyPrice)}*`,
    buyRequest.certId ? `📜 *Mã kiểm định:* \`${buyRequest.certId}\`` : '',
    buyRequest.note ? `📝 *Ghi chú:* ${buyRequest.note}` : '',
    `⏰ *Thời gian:* ${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    '⚡ *Hành động:* Vui lòng liên hệ khách hàng trong vòng *15 phút*!'
  ].filter(Boolean).join('\n');

  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    console.log('[TelegramBot Simulation]\n' + text);
    return { success: true, simulated: true };
  }

  try {
    const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text,
        parse_mode: 'Markdown'
      }),
      signal: AbortSignal.timeout(10000)
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.warn('[TelegramBot] Lỗi gửi tin nhắn Telegram:', data.description || response.statusText);
      return { success: false, error: data.description };
    }
    return { success: true, messageId: data.result?.message_id };
  } catch (err) {
    console.warn('[TelegramBot] Ngoại lệ khi gọi Telegram API:', err.message);
    return { success: false, error: err.message };
  }
}

module.exports = {
  sendBuyRequestAlert
};
