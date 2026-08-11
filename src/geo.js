// IP location (xxapi.cn) + device (User-Agent) helpers

// Format the xxapi address into display form:
// domestic -> province + city (e.g. 浙江温州), foreign -> country (e.g. 美国)
export function formatLocation(address) {
  if (!address) return '';
  let main = (String(address).split(/\s+/)[0] || '').trim();
  if (!main) return '';
  if (main.startsWith('中国')) {
    let s = main.slice(2);
    // 直辖市 like 北京北京/上海上海 -> collapse
    if (s.length >= 4 && s.slice(0, 2) === s.slice(2, 4)) s = s.slice(0, 2);
    return s;
  }
  return main;
}

export async function resolveIpLocation(env, ip) {
  if (!ip) return '';
  try {
    const url = (env.IP_API_URL || 'https://v2.xxapi.cn/api/ip') + '?ip=' + encodeURIComponent(ip);
    const res = await fetch(url, { method: 'GET' });
    const data = await res.json();
    if (data && data.code === 200 && data.data && data.data.address) {
      return formatLocation(data.data.address);
    }
    return '';
  } catch (e) {
    return '';
  }
}

export function parseDevice(ua) {
  ua = ua || '';
  let dev = '未知设备';
  if (/iPhone/i.test(ua)) dev = 'iPhone';
  else if (/iPad/i.test(ua)) dev = 'iPad';
  else if (/Android/i.test(ua)) dev = 'Android';
  else if (/Windows/i.test(ua)) dev = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) dev = 'macOS';
  else if (/Linux/i.test(ua)) dev = 'Linux';
  let browser = '';
  if (/MicroMessenger/i.test(ua)) browser = '微信';
  else if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome/i.test(ua)) browser = 'Chrome';
  else if (/Firefox/i.test(ua)) browser = 'Firefox';
  else if (/Safari/i.test(ua)) browser = 'Safari';
  return browser ? dev + ' · ' + browser : dev;
}
