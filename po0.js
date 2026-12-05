/**
 * Surge 网络变更自动加白防火墙脚本（带详细状态通知版）
 */

const targetUrl = "https://124.221.69.228/api/firewall/pgnfw_64dfb3b3e83df3634524f3ccb20c2cba81f9f06bd5387408af88c0716e3d5124/add?slot=3";

function addIpToFirewall() {
  return new Promise((resolve) => {
    const options = {
      url: targetUrl,
      timeout: 10,
      headers: {
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X)"
      }
    };

    console.log("[Firewall] 正在向防火墙发起加白请求...");

    $httpClient.get(options, (error, response, data) => {
      if (error) {
        console.log(`[Firewall Error] 请求失败: ${error}`);
        resolve({ success: false, msg: `网络请求失败: ${error}` });
      } else {
        console.log(`[Firewall Response] 状态码: ${response.status}, 响应内容: ${data}`);
        
        // 尝试解析服务器返回的 JSON
        let resJson = null;
        try {
          resJson = JSON.parse(data);
        } catch (e) {
          // 如果返回的不是 JSON（比如纯文本或 HTML 错误页）
        }

        resolve({
          success: response.status === 200,
          status: response.status,
          data: data,
          json: resJson
        });
      }
    });
  });
}

async function main() {
  console.log("[Start] 开始执行防火墙加白检测...");

  const result = await addIpToFirewall();

  if (result.success) {
    // 请求状态码是 200，但我们要检查业务层是否真的成功
    let detailMsg = "IP 已成功加入白名单";
    let isReallySuccess = true;

    if (result.json) {
      // 适配常见的 API 返回结构（如 { code: 200, message: "..." } 或 { success: true, msg: "..." }）
      if (result.json.code !== undefined && result.json.code !== 200 && result.json.code !== 0) {
        isReallySuccess = false;
      }
      if (result.json.success === false) {
        isReallySuccess = false;
      }
      
      // 提取服务器返回的说明文字
      if (result.json.message) {
        detailMsg = result.json.message;
      } else if (result.json.msg) {
        detailMsg = result.json.msg;
      } else {
        detailMsg = `服务器返回: ${result.data}`;
      }
    } else {
      // 如果没有返回 JSON，直接展示原始文本
      detailMsg = result.data ? `返回内容: ${result.data}` : "操作成功";
    }

    if (isReallySuccess) {
      console.log(`[Firewall Success] 加白成功: ${detailMsg}`);
      $notification.post("🟢 防火墙加白成功", "当前 IP 已成功同步", detailMsg);
    } else {
      console.log(`[Firewall Warning] 业务层返回失败: ${detailMsg}`);
      $notification.post("🔴 防火墙加白失败", `状态码 200，但业务拒绝`, detailMsg);
    }

  } else {
    // HTTP 状态码不是 200，或者请求直接报错
    const errorDesc = result.msg || `HTTP 状态码: ${result.status}, 内容: ${result.data}`;
    console.log(`[Firewall Error] 加白失败: ${errorDesc}`);
    $notification.post("🔴 防火墙加白失败", "请求未成功送达", errorDesc);
  }

  $done();
}

main().catch(err => {
  console.log(`[Error] 运行出错: ${err}`);
  $notification.post("🔴 防火墙脚本异常", "代码运行崩溃", `${err}`);
  $done();
});
