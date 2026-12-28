// 阅读定位：切篇后把篇首对齐到吸顶工具条下方（即时滚动，不用 smooth，避免“飘”）。
export function stickyOffset() {
  try {
    const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctxbar-h'))
    return (Number.isFinite(v) && v > 0 ? v : 52) + 48
  } catch { return 100 }
}

export function scrollToEl(el, extra = 8) {
  if (!el || typeof window === 'undefined') return
  const top = el.getBoundingClientRect().top + window.scrollY - stickyOffset() - extra
  window.scrollTo({ top: Math.max(0, top), behavior: 'auto' })
}

export function focusPieceStart(root) {
  if (typeof document === 'undefined') return
  const scope = root || document
  const piece = scope.querySelector('.reader-content .piece') || scope.querySelector('.piece')
  if (!piece) return
  scrollToEl(piece)
  const heading = piece.querySelector('.piece-title')
  if (heading) {
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1')
    try { heading.focus({ preventScroll: true }) } catch { /* ignore */ }
  }
}

export function scrollToParagraph(para, root) {
  if (typeof document === 'undefined') return
  const scope = root || document
  const el = scope.querySelector(`.piece-body [data-para="${Number(para) || 0}"]`)
  if (!el) return
  const top = el.getBoundingClientRect().top + window.scrollY - stickyOffset() - 16
  window.scrollTo({ top: Math.max(0, top), behavior: 'auto' })
  el.classList.add('r-para-hit')
  setTimeout(() => el.classList.remove('r-para-hit'), 1200)
}
