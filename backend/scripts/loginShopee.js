const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { getShopeeContext, getShopeeCdpUrl } = require('../services/shopeeBrowser');

const DEFAULT_BRAVE_PATHS = [
  path.join(process.env.LOCALAPPDATA || '', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  path.join(process.env.ProgramFiles || 'C:\\Program Files', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
];

function getBravePath() {
  const executable = process.env.BRAVE_EXECUTABLE_PATH || DEFAULT_BRAVE_PATHS.find(candidate => fs.existsSync(candidate));
  if (!executable || !fs.existsSync(executable)) {
    throw new Error('Không tìm thấy Brave. Hãy đặt BRAVE_EXECUTABLE_PATH trong backend/.env.');
  }
  return executable;
}

function getBraveProfilePath() {
  if (process.env.SHOPEE_USER_DATA_DIR) return path.resolve(process.env.SHOPEE_USER_DATA_DIR);
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'BraveSoftware', 'Brave-Browser', 'User Data');
  }
  return path.join(os.homedir(), '.config', 'BraveSoftware', 'Brave-Browser');
}

function isBraveRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const processes = execFileSync('tasklist', ['/FI', 'IMAGENAME eq brave.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
    return /"brave\.exe"/i.test(processes);
  } catch (_) {
    return false;
  }
}

async function waitForDebugEndpoint() {
  const versionUrl = new URL('/json/version', getShopeeCdpUrl());
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(versionUrl);
      if (response.ok) return;
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('Không mở được cổng debugging của Brave. Đóng toàn bộ cửa sổ Brave rồi chạy lại npm run shopee:brave.');
}

async function main() {
  const versionUrl = new URL('/json/version', getShopeeCdpUrl());
  let endpointAvailable = false;
  try {
    endpointAvailable = (await fetch(versionUrl)).ok;
  } catch (_) {}

  if (!endpointAvailable) {
    if (isBraveRunning()) {
      throw new Error('Brave đang mở mà chưa bật CDP. Đóng toàn bộ cửa sổ Brave, sau đó chạy lại npm run shopee:brave để mở cùng profile với cổng localhost.');
    }
    const args = [
      '--remote-debugging-address=127.0.0.1',
      `--remote-debugging-port=${versionUrl.port || '9222'}`,
      `--user-data-dir=${getBraveProfilePath()}`,
      '--profile-directory=Default',
      'https://shopee.vn/search?keyword=b%C3%A0n%20ph%C3%ADm%20c%C6%A1'
    ];
    const brave = spawn(getBravePath(), args, { detached: true, stdio: 'ignore' });
    brave.unref();
    await waitForDebugEndpoint();
  }

  const context = await getShopeeContext();
  const page = context.pages()[0] || await context.newPage();
  await page.goto('https://shopee.vn/search?keyword=b%C3%A0n%20ph%C3%ADm%20c%C6%A1', {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });

  console.log('Brave đã sẵn sàng cho UniMart. Đăng nhập Shopee trong Brave nếu được yêu cầu.');
  console.log(`CDP chỉ lắng nghe tại ${getShopeeCdpUrl()}; giữ Brave mở khi dùng hệ thống.`);
}

main().catch(error => {
  console.error('Không khởi chạy được Brave cho Shopee:', error.message);
  process.exitCode = 1;
});
