// 页面只使用网关已核实的账本字段，预约信息由医院端登录后读取。
const date = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
})

const states = {
  PENDING: ['应付金额', '付款截止'],
  PAID: ['支付成功', '付款时间'],
  CLOSED: ['支付已过期', '付款截止'],
  REFUNDED: ['已原路退回', '原付款时间']
}

export function checkoutPage(row, state, nonce) {
  const pending = state === 'PENDING'
  const success = state === 'PAID'
  const [heading, timeLabel] = states[state]
  const time = date.format(new Date(row.paidAt || row.expiresAt))
  const [yuan, cents] = row.amount.split('.')
  // 只用支付单号定位原单，回跳地址始终指向同站预约页。
  const back = '/me/orders#' + (success ? 'receipt-' : 'order-') + row.payNo
  const mark = success
    ? '<svg class="check" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24"/><path d="m13 24 7 7 15-15"/></svg>'
    : ''
  const action = pending
    ? `<form method="post"><button type="submit">确认付款</button></form><a href="${back}">返回预约</a>`
    : `<a class="primary" href="${back}">查看预约</a>`
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>愈爪收银台</title>
<style nonce="${nonce}">
  * { box-sizing:border-box }
  body { margin:0; background:#f7f7f7; color:#222; font:15px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif }
  main { max-width:480px; margin:clamp(18px,8vh,88px) auto 0; padding:0 16px 20px }
  header { display:flex; align-items:center; justify-content:center; gap:8px; margin-bottom:18px; font-size:17px; font-weight:600 }
  header svg { width:23px; color:#db2049 }
  article { background:white; padding:32px 28px 14px; border-radius:20px; box-shadow:0 5px 24px #24212a09; text-align:center }
  h1 { font-size:16px; font-weight:500; margin:0 }
  .check { display:block; width:50px; margin:0 auto 13px; fill:#1f7a4d }
  @media(prefers-reduced-motion:no-preference) {
    .check { animation:appear .22s ease-out }
    @keyframes appear { from { opacity:0; transform:scale(.85) } }
  }
  .check path { fill:none; stroke:white; stroke-width:3.5; stroke-linejoin:round; stroke-linecap:round }
  .paid h1 { color:#1f7a4d; font-size:21px; font-weight:600 }
  .amount { margin:6px 0 0; font:600 46px/1.25 Arial,sans-serif; letter-spacing:-1px; overflow-wrap:anywhere }
  .amount span { font-size:.64em }
  .amount span:first-child { margin-right:5px }
  dl { margin:26px 0 0; border-top:1px solid #eee; padding:15px 0 }
  dl div { display:flex; justify-content:space-between; align-items:baseline; gap:12px; padding:8px 0 }
  dt { flex:none; color:#686868 }
  dd { margin:0; text-align:right; font-variant-numeric:tabular-nums; overflow-wrap:anywhere }
  .number { font:14px/1.6 Arial,sans-serif }
  footer { margin:0 -28px; padding:20px 28px 0; border-top:1px dashed #ddd }
  p { margin:0 0 15px; font-size:14px; color:#626262 }
  a,button { display:flex; align-items:center; justify-content:center; min-height:44px; text-decoration:none; color:#515151; font:inherit }
  button,.primary { border:0; background:#d92549; color:#fff; font-size:17px; font-weight:600; width:100%; min-height:50px; border-radius:12px; cursor:pointer; margin-bottom:6px }
  .primary { margin-bottom:12px }
  button:active,.primary:active { background:#b01938 }
  :focus-visible { outline:3px solid #222; outline-offset:3px }
  @media(max-width:480px) {
    main { margin-top:22px }
    article { padding:28px 20px 10px; border-radius:16px }
    footer { margin:0 -20px; padding:20px 20px 0 }
    .amount { font-size:clamp(34px,11vw,46px) }
    .number { font-size:13px }
  }
  @media(max-height:650px) {
    main { margin-top:12px }
    header { margin-bottom:10px }
    article { padding-top:16px }
    dl { margin-top:14px; padding:10px 0 }
    dl div { padding:5px 0 }
  }
</style></head><body>
<main>
  <header><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <ellipse cx="4" cy="10" rx="2.4" ry="3.2" transform="rotate(-24 4 10)"/>
    <ellipse cx="9" cy="5" rx="2.4" ry="3.5"/><ellipse cx="15" cy="5" rx="2.4" ry="3.5"/>
    <ellipse cx="20" cy="10" rx="2.4" ry="3.2" transform="rotate(24 20 10)"/>
    <path d="M5 17Q12 4 19 17C21 21 17 23 14 21Q12 20 10 21C7 23 3 21 5 17Z"/>
  </svg>愈爪收银台</header>
  <article class="${state.toLowerCase()}">
    ${mark}<h1>${heading}</h1>
    <div class="amount"><span>¥</span>${yuan}<span>.${cents}</span></div>
    <dl>
      <div><dt>收款方</dt><dd>愈爪宠物医院</dd></div>
      <div><dt>费用项目</dt><dd>门诊挂号费</dd></div>
      <div><dt>${timeLabel}</dt><dd>${time}</dd></div>
      <div><dt>支付单号</dt><dd class="number">${row.payNo}</dd></div>
    </dl>
    <footer><p>${success ? '本次付款未实际扣款。' : '本次操作不会扣款。'}</p>${action}</footer>
  </article>
</main></body></html>`
}
