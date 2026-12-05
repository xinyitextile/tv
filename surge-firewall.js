/**
 * Surge 防火墙自动加白
 * - event (network-changed)：等待网络就绪后加白
 * - cron：节点连续探测失败时加白，并复测是否恢复
 * 触发类型由 $script.type 自动识别，无需传参。
 */

const CONFIG = {
  targetUrl: "https://124.221.69.228/api/firewall/pgnfw_64dfb3b3e83df3634524f3ccb20c2cba81f9f06bd5387408af88c0716e3d5124/add",
  testUrl: "http://www.gstatic.com/generate_204",
  nodePolicy: "po0(sh)-txhk",
  apiPolicy: "DIRECT",     // 加白请求必须直连，服务端才能拿到本机出口 IP
  cooldownSeconds: 300,    // 同类通知的最小间隔
  networkDelayMs: 2000,
  retryDelayMs: 2000,
  apiTimeout: 6,           // 秒
  apiAttempts: 3,
  probeTimeout: 5,         // 秒
  probeAttempts: 2         // 连续失败这么多次才判定掉线
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (msg) => console.log(`[Firewall] ${msg}`);

function httpGet(options) {
  return new Promise((resolve) => {
    $httpClient.get(options, (error, response, data) => {
      resolve({ error, status: response ? response.status : 0, data });
    });
  });
}

// 带冷却的通知
function notify(key, title, subtitle, body) {
  const storeKey = `firewall_notify_${key}`;
  const now = Date.now();
  const last = Number($persistentStore.read(storeKey)) || 0;
  if (now - last < CONFIG.cooldownSeconds * 1000) {
    log(`通知冷却中，跳过：${title}`);
    return;
  }
  $persistentStore.write(String(now), storeKey);
  $notification.post(title, subtitle, body);
}

function parseMessage(data) {
  try {
    return JSON.parse(data).message || "";
  } catch (e) {
    return "";
  }
}

// 发起加白请求，失败自动重试
async function addIpToFirewall() {
  let reason = "";
  for (let i = 1; i <= CONFIG.apiAttempts; i++) {
    log(`加白请求 ${i}/${CONFIG.apiAttempts}`);
    const res = await httpGet({
      url: CONFIG.targetUrl,
      timeout: CONFIG.apiTimeout,
      policy: CONFIG.apiPolicy,
      insecure: true, // IP 直连，跳过证书校验
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" }
    });

    if (!res.error && res.status >= 200 && res.status < 300) {
      log(`加白成功，状态码 ${res.status}`);
      return { success: true, msg: parseMessage(res.data) || "IP 加白请求成功" };
    }

    reason = res.error
      ? String(res.error)
      : `HTTP ${res.status} ${parseMessage(res.data)}`.trim();
    log(`加白失败：${reason}`);
    if (i < CONFIG.apiAttempts) await sleep(CONFIG.retryDelayMs);
  }
  return { success: false, msg: reason };
}

async function probeOnce() {
  const res = await httpGet({
    url: CONFIG.testUrl,
    timeout: CONFIG.probeTimeout,
    policy: CONFIG.nodePolicy
  });
  return !res.error && (res.status === 204 || res.status === 200);
}

async function isNodeAlive() {
  for (let i = 1; i <= CONFIG.probeAttempts; i++) {
    if (await probeOnce()) return true;
    log(`节点探测失败 ${i}/${CONFIG.probeAttempts}`);
    if (i < CONFIG.probeAttempts) await sleep(1000);
  }
  return false;
}

async function onNetworkChanged() {
  log("检测到网络变更，等待网络就绪");
  await sleep(CONFIG.networkDelayMs);

  const result = await addIpToFirewall();
  if (result.success) {
    // 换网后的成功结果每次都通知
    $notification.post("网络变更加白 - 成功", "防火墙白名单已更新", result.msg);
  } else {
    notify("api_fail", "网络变更加白 - 失败", "请求 API 失败", result.msg);
  }
}

async function onCron() {
  if (await isNodeAlive()) {
    log(`节点 ${CONFIG.nodePolicy} 正常`);
    return;
  }

  const result = await addIpToFirewall();
  if (!result.success) {
    notify("api_fail", "节点掉线加白 - 失败", CONFIG.nodePolicy, result.msg);
    return;
  }

  await sleep(CONFIG.retryDelayMs);
  if (await probeOnce()) {
    notify("recovered", "节点已恢复", CONFIG.nodePolicy, result.msg);
  } else {
    notify("still_down", "已加白，但节点仍不通", CONFIG.nodePolicy, "请检查节点本身或本地网络");
  }
}

(async () => {
  try {
    if ($script.type === "cron") {
      await onCron();
    } else {
      await onNetworkChanged();
    }
  } catch (err) {
    log(`运行出错：${(err && err.stack) || err}`);
  } finally {
    $done();
  }
})();
