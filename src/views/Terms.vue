<script setup>
import { RouterLink } from 'vue-router'
</script>

<template>
  <div class="terms">
    <h1 class="page-title">服务条款</h1>
    <p class="page-sub">Last updated: 2026-11-30</p>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-info-circle"></i> 1. 服务说明</h3>
      <p>
        LocalForge 是一款在浏览器中本地运行的文件处理工具。免费版开源、可自由使用；Pro 版为一次性买断（$69）的数字产品，
        在支付成功后交付 License Key，用户自行在应用内激活。所有文件处理均在你的设备本地完成，
        <b>我们不接受、也不存储你的文件或文件内容</b>。
      </p>
    </div>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-credit-card"></i> 2. 支付与 Merchant of Record</h3>
      <p>
        Pro 版支付由 <b>Creem</b> 作为 Merchant of Record 处理，负责价款收取、全球税费（VAT/GST）代缴与发票开具。
        交易条款与支付数据处理同时受 Creem 的服务条款与隐私政策约束。我们不接触你的支付卡信息。
      </p>
    </div>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-arrow-repeat"></i> 3. 退款政策</h3>
      <p>
        购买 Pro 版后 <b>7 天内</b>如需退款，请通过下方联系邮箱提交申请，注明购买订单号（Creem 订单 ID）。
        我们在核实订单后办理全额退款，不设额外手续费、不问理由。退款后，对应 License Key 即告失效，请停止使用 Pro 功能。
      </p>
    </div>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-key"></i> 4. License 使用范围</h3>
      <p>
        单个 License Key 最多可在 <b>3 台设备</b>上激活。授权为永久有效，不设订阅或到期日。
        授权校验在你的设备本地完成；请妥善保管 License Key，因遗失、泄露或被他人使用造成的损失由用户自行承担。
      </p>
    </div>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-shield-exclamation"></i> 5. 免责声明</h3>
      <p>
        本软件按"现状"提供，不作任何明示或默示担保。文件处理结果请自行核对；对于因使用本软件造成的数据丢失、
        文件损坏或其他损失，我们在法律允许的最大范围内不承担责任。"本地处理"意味着数据不离开你的设备，
        但设备的物理安全、备份与访问权限由用户自行负责。
      </p>
    </div>

    <div class="panel">
      <h3 style="margin-top: 0"><i class="bi bi-envelope"></i> 6. 联系与变更</h3>
      <p>
        条款相关问题、退款申请与技术支持，请联系 <a href="mailto:service@yunlou.net.cn">service@yunlou.net.cn</a>。
        我们可能不时更新本条款，重大变更将在本页公示并更新顶部的日期。
      </p>
    </div>

    <div class="row">
      <RouterLink to="/" class="btn"><i class="bi bi-arrow-left"></i> 返回首页</RouterLink>
      <RouterLink to="/privacy" class="btn">隐私政策</RouterLink>
    </div>
  </div>
</template>

<style scoped>
.terms { max-width: 820px; margin: 0 auto; padding: 8px 4px 40px; }
.page-title { font-size: 28px; margin: 12px 0 4px; }
.page-sub { color: var(--muted, #888); margin: 0 0 20px; font-size: 14px; }
.panel { background: var(--panel, rgba(255,255,255,0.04)); border: 1px solid var(--line, rgba(120,150,200,0.16)); border-radius: 12px; padding: 16px 20px; margin: 14px 0; }
.panel h3 { font-size: 16px; margin-bottom: 8px; }
.panel p { color: var(--muted, #aaa); line-height: 1.8; margin: 0; font-size: 14px; }
.row { display: flex; gap: 12px; margin-top: 20px; flex-wrap: wrap; }
a { color: var(--accent, #e8954a); }
</style>
