let browserPromise;

function getShopeeCdpUrl() {
  return process.env.SHOPEE_CDP_URL || 'http://127.0.0.1:9222';
}

async function getShopeeContext() {
  if (!browserPromise) {
    const { chromium } = require('playwright');
    browserPromise = chromium.connectOverCDP(getShopeeCdpUrl())
      .then(browser => {
        browser.on('disconnected', () => { browserPromise = null; });
        const context = browser.contexts()[0];
        if (!context) {
          browserPromise = null;
          throw new Error('Brave đã kết nối nhưng không tìm thấy browser context. Hãy chạy lại npm run shopee:brave.');
        }
        return context;
      })
      .catch(error => {
        browserPromise = null;
        if (/ECONNREFUSED|connect ECONNREFUSED/i.test(error.message)) {
          throw new Error(`Không kết nối được Brave tại ${getShopeeCdpUrl()}. Hãy chạy npm run shopee:brave trước.`);
        }
        throw error;
      });
  }
  return browserPromise;
}

module.exports = { getShopeeContext, getShopeeCdpUrl };
