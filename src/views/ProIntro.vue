<script setup>
// 公开版 Pro 介绍页：讲清价值与价格，再给两个出口（访问 Pro 版 / 获取授权）。
// 不含任何本地授权或支付逻辑——本页只做介绍与导流，遵循全局暖色工坊主题。
import { RouterLink } from 'vue-router'
import { T } from '../lib/i18n.dev.js'

const PRO_SITE = 'https://lf.yunlou.net.cn'
// 购买链接来自环境变量（.env.production）；审核通过后只改 env 文件，不动源码。
const BUY_URL = import.meta.env.VITE_CREEM_CHECKOUT_URL || 'https://creem.io/'
const FEATURES = [
  { icon: 'bi-diagram-3', t: 'f1t', d: 'f1d' },
  { icon: 'bi-lightning-charge', t: 'f2t', d: 'f2d' },
  { icon: 'bi-sliders2', t: 'f3t', d: 'f3d' },
  { icon: 'bi-collection', t: 'f4t', d: 'f4d' },
]
</script>

<template>
  <div class="pro-intro">
    <section class="pi-hero">
      <span class="pi-eyebrow"><i class="bi bi-stars"></i> {{ T('proIntro.eyebrow') }}</span>
      <h1>{{ T('proIntro.hero') }}</h1>
      <p class="pi-sub">{{ T('proIntro.sub') }}</p>
    </section>

    <section class="pi-why">
      <h2>{{ T('proIntro.whyTitle') }}</h2>
      <p>{{ T('proIntro.whyLead') }}</p>
      <div class="pi-features">
        <div v-for="f in FEATURES" :key="f.t" class="pi-feature">
          <i class="bi" :class="f.icon"></i>
          <h3>{{ T(`proIntro.${f.t}`) }}</h3>
          <p>{{ T(`proIntro.${f.d}`) }}</p>
        </div>
      </div>
    </section>

    <section class="pi-price">
      <div class="pi-price-head">
        <h2>{{ T('proIntro.priceTitle') }}</h2>
        <div class="pi-amount">{{ T('proIntro.price') }}</div>
        <p class="pi-note">{{ T('proIntro.priceNote') }}</p>
        <p class="pi-noaddons"><i class="bi bi-boxes"></i> {{ T('proIntro.noAddons') }}</p>
      </div>
      <div class="pi-actions">
        <a class="pi-btn pi-primary" :href="PRO_SITE" target="_blank" rel="noopener noreferrer" data-testid="pro-intro-visit">
          <i class="bi bi-box-arrow-up-right"></i>
          <span>
            <b>{{ T('proIntro.primaryCta') }}</b>
            <small>{{ T('proIntro.primaryHint') }}</small>
          </span>
        </a>
        <a class="pi-btn pi-secondary" :href="BUY_URL" target="_blank" rel="noopener noreferrer" data-testid="pro-intro-buy">
          <i class="bi bi-bag-check"></i>
          <span>
            <b>{{ T('proIntro.secondaryCta') }}</b>
            <small>{{ T('proIntro.secondaryHint') }}</small>
          </span>
        </a>
      </div>
      <p class="pi-trust"><i class="bi bi-shield-check"></i> {{ T('proIntro.trust') }}</p>
    </section>

    <div class="pi-foot">
      <RouterLink to="/" class="pi-back">{{ T('proIntro.back') }}</RouterLink>
      <p>{{ T('proIntro.foot') }}</p>
    </div>
  </div>
</template>

<style scoped>
.pro-intro { max-width: 900px; margin: 0 auto; padding: 24px 18px 48px; color: var(--txt, #e6ebf2); }
.pi-hero { text-align: center; padding: 28px 12px 12px; }
.pi-eyebrow { display: inline-block; font-size: 13px; letter-spacing: .06em; color: var(--accent, #d9824b); border: 1px solid rgba(217,130,75,.45); border-radius: 999px; padding: 5px 14px; }
.pi-hero h1 { margin: 18px 0 10px; font-size: clamp(28px, 5vw, 44px); line-height: 1.2; }
.pi-sub { max-width: 640px; margin: 0 auto; font-size: 15px; line-height: 1.7; opacity: .85; }
.pi-why { margin-top: 40px; }
.pi-why h2, .pi-price h2 { font-size: 22px; margin: 0 0 8px; }
.pi-why > p { opacity: .8; line-height: 1.7; max-width: 720px; }
.pi-features { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-top: 18px; }
.pi-feature { border: 1px solid rgba(150,150,150,.22); border-radius: 14px; padding: 18px; background: rgba(120,150,200,.06); }
.pi-feature > i { font-size: 24px; color: var(--accent, #d9824b); }
.pi-feature h3 { font-size: 16px; margin: 12px 0 6px; }
.pi-feature p { font-size: 13.5px; line-height: 1.6; opacity: .8; margin: 0; }
.pi-price { margin-top: 36px; border: 1px solid rgba(217,130,75,.35); border-radius: 18px; padding: 26px; text-align: center; background: linear-gradient(180deg, rgba(217,130,75,.10), rgba(120,150,200,.04)); }
.pi-amount { font-size: 52px; font-weight: 700; color: var(--accent, #d9824b); margin: 6px 0; }
.pi-note { font-size: 13.5px; opacity: .8; }
.pi-noaddons { margin: 10px auto 0; max-width: 560px; font-size: 13px; color: var(--accent, #d9824b); line-height: 1.6; }
.pi-actions { display: flex; flex-wrap: wrap; gap: 14px; justify-content: center; margin-top: 22px; }
.pi-btn { display: flex; align-items: center; gap: 12px; min-width: 260px; max-width: 100%; border-radius: 12px; padding: 14px 18px; text-decoration: none; text-align: left; transition: transform .15s, box-shadow .15s; }
.pi-btn:hover { transform: translateY(-2px); box-shadow: 0 8px 22px rgba(0,0,0,.18); }
.pi-btn > i { font-size: 20px; flex: none; }
.pi-btn b { display: block; font-size: 15px; }
.pi-btn small { display: block; font-size: 11.5px; opacity: .75; margin-top: 3px; line-height: 1.4; }
.pi-primary { background: var(--accent, #d9824b); color: #fff; }
.pi-primary small { opacity: .9; }
.pi-secondary { border: 1px solid rgba(150,150,150,.4); color: inherit; background: rgba(120,150,200,.06); }
.pi-trust { margin-top: 18px; font-size: 12.5px; opacity: .72; }
.pi-foot { margin-top: 30px; text-align: center; }
.pi-back { color: var(--accent, #d9824b); text-decoration: none; font-size: 14px; }
.pi-foot p { font-size: 12px; opacity: .6; margin-top: 12px; }
</style>
