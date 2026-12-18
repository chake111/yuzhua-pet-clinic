import { escHtml, FONT_FACE_CSS } from './motion-helpers.mjs'

export function renderOverlayCaptionsHtml(renderPlan) {
  const { width, height, shots } = renderPlan

  const barEntries = []
  for (const s of shots) {
    if (s.layout === 'phone' || s.layout === 'ending') continue
    const segs = s.captionSegments || []
    for (const seg of segs) {
      if (!seg.text) continue
      barEntries.push({
        domId: `cap-${s.shotId}-${seg.index}`,
        shotId: s.shotId,
        featureTag: s.featureTag || '',
        text: seg.text,
        absStartSec: seg.absStartSec,
        absEndSec: seg.absEndSec,
        isFirstSegInShot: seg.index === 0,
      })
    }
  }

  const groupsHtml = barEntries
    .map((entry) => {
      const hasTag = Boolean(entry.featureTag)
      const tagHtml = hasTag ? `<span class="cap-tag">${escHtml(entry.featureTag)}</span>` : ''
      const barCls = hasTag ? 'cap-bar' : 'cap-bar no-tag'
      return `      <div class="cap-group" id="${escHtml(entry.domId)}">
        <div class="${barCls}">
          ${tagHtml}
          <span class="cap-text">${escHtml(entry.text)}</span>
        </div>
      </div>`
    })
    .join('\n')

  const scriptLines = []
  for (const entry of barEntries) {
    const sel = `#${entry.domId}`
    const enterT = Math.round((entry.absStartSec + (entry.isFirstSegInShot ? 0.12 : 0.06)) * 1000) / 1000
    const exitStart = Math.round(Math.max(enterT + 0.35, entry.absEndSec - 0.16) * 1000) / 1000
    const exitEnd = Math.round(Math.max(exitStart + 0.08, entry.absEndSec - 0.02) * 1000) / 1000

    scriptLines.push(`tl.set(${JSON.stringify(sel)}, { opacity: 0, y: 10, visibility: "hidden" }, 0);`)
    scriptLines.push(`tl.set(${JSON.stringify(sel)}, { visibility: "visible" }, ${enterT});`)
    scriptLines.push(
      `tl.fromTo(${JSON.stringify(sel)}, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.2, ease: "power3.out" }, ${enterT});`,
    )
    scriptLines.push(
      `tl.to(${JSON.stringify(sel)}, { opacity: 0, y: -4, duration: ${Math.round((exitEnd - exitStart) * 1000) / 1000}, ease: "power2.in" }, ${exitStart});`,
    )
    scriptLines.push(`tl.set(${JSON.stringify(sel)}, { opacity: 0, visibility: "hidden" }, ${exitEnd});`)
  }

  return `<template>
  <style>${FONT_FACE_CSS}
    #root {
      position: absolute;
      inset: 0;
      background: transparent;
      pointer-events: none;
      font-family: "YuzhuaSC", sans-serif;
    }

    .subtitle-zone {
      position: absolute;
      left: 248px;
      top: 880px;
      width: 1480px;
      height: 80px;
      overflow: visible;
    }

    .cap-group {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      visibility: hidden;
    }

    .cap-bar {
      display: inline-flex;
      align-items: stretch;
      background: #222222;
      box-shadow: 0 10px 28px rgba(34, 34, 34, 0.18);
      border: 1px solid #222222;
    }

    .cap-bar.no-tag {
      border-left: 8px solid #d92549;
    }

    .cap-tag {
      display: inline-flex;
      align-items: center;
      padding: 0 22px;
      background: #d92549;
      color: #ffffff;
      font-size: 32px;
      font-weight: 600;
      letter-spacing: 0.02em;
      white-space: nowrap;
    }

    .cap-text {
      display: inline-flex;
      align-items: center;
      padding: 12px 30px;
      color: #ffffff;
      font-size: 44px;
      font-weight: 700;
      line-height: 1.2;
      letter-spacing: 0.02em;
      white-space: nowrap;
    }
  </style>

  <div id="root" data-composition-id="overlay-captions" data-width="${width}" data-height="${height}">
    <div class="subtitle-zone" data-layout-allow-caption-zone>
${groupsHtml}
    </div>
  </div>

  <script>
    const tl = gsap.timeline({ paused: true });
    ${scriptLines.join('\n    ')}
    window.__timelines = window.__timelines || {};
    window.__timelines["overlay-captions"] = tl;
  </script>
</template>
`
}
