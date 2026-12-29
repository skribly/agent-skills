/*
 * Reads from a page what the shared Skribly WCAG 2.2 rules need. collectPage is one self-contained function: it uses
 * nothing from this module, so the browser extension calls it in its content script, and axe.mjs hands the same source
 * to Playwright's page.evaluate; both see the same page the same way. It never throws on a browser without a newer
 * DOM method, writes nothing into the page and sends nothing.
 *
 * Step 1 measures: the pointer targets with their boxes, and the tab stops in sequential focus order (positive
 * tabindex first, one stop per radio group, open shadow roots in place) with the landmark each lies in, both in page
 * coordinates. A control that is not rendered, is disabled, inert, inside aria-hidden content or outside an open modal
 * dialog is left out. Step 2, the focus walk (`walkFocus: false` skips it), gives the focus to each tab stop, at most
 * `maxStops`: it compares the look of the control, its label, its near relatives and their ::before and ::after with
 * and without the focus, scrolls the control to the nearest edge as Tab does, and asks elementFromPoint what covers
 * nine points of it. Nothing is clicked or typed, a file input, a frame and a media player are passed over, and the
 * scroll positions and the element that had the focus are put back in a finally block. After each blur and each focus
 * the page gets one turn (setTimeout), because frameworks draw their focus ring from an event handler a moment later.
 *
 * Options: `selector` reports only what lies inside the matching elements; `maxStops` (200) and `maxTargets` (2000)
 * bound the work; `snippetOf(element)` builds the snippet (only when called in the page itself, a function does not
 * travel through page.evaluate).
 */
export async function collectPage(options = {}, root = globalThis.document) {
  const doc = root.nodeType === 9 ? root : root.ownerDocument
  const view = doc.defaultView
  const maxStops = options.maxStops ?? 200
  const maxTargets = options.maxTargets ?? 2000
  const NATIVE_STOPS = 'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, audio[controls], video[controls]'
  const TARGETS = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [tabindex="0"]'
  const LANDMARKS = 'main, nav, header, footer, aside, [role="main"], [role="navigation"], [role="banner"], [role="contentinfo"], [role="complementary"]'
  const TEXT_INPUTS = ['text', 'search', 'url', 'tel', 'email', 'password', 'number', 'date', 'datetime-local', 'month', 'time', 'week']

  const matches = (el, selector) => {
    try {
      return el.matches(selector)
    } catch {
      return false
    }
  }
  const parentOf = (el) => el.assignedSlot ?? el.parentElement ?? el.getRootNode?.()?.host ?? null
  const holds = (outer, inner) => {
    for (let el = inner; el; el = parentOf(el)) if (el === outer) return true
    return false
  }
  const up = (el, test) => {
    for (let at = el; at; at = parentOf(at)) if (test(at)) return at
    return null
  }
  const styleOf = (el, pseudo) => view.getComputedStyle(el, pseudo)
  const boxOf = (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height }
  }
  const joined = (boxes) => {
    const x = Math.min(...boxes.map((b) => b.x))
    const y = Math.min(...boxes.map((b) => b.y))
    return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y }
  }
  const clickBox = (el) => {
    const own = boxOf(el)
    if (styleOf(el).display !== 'inline') return own
    const inner = [...el.children].slice(0, 50).map(boxOf).filter((b) => b.width > 0 && b.height > 0)
    return joined([own, ...inner])
  }
  const onPage = (box) => ({ ...box, x: box.x + (view.scrollX || 0), y: box.y + (view.scrollY || 0) })
  const isRendered = (el) => {
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true })) return false
    if (styleOf(el).visibility !== 'visible') return false
    const box = el.getBoundingClientRect()
    return box.width > 0 && box.height > 0
  }
  const isClippedAway = (el) => {
    const box = onPage(boxOf(el))
    if (box.width <= 1 || box.height <= 1 || box.x + box.width <= 0 || box.y + box.height <= 0) return true
    const style = styleOf(el)
    return /^rect\((0|1)px,? (0|1)px,? (0|1)px,? (0|1)px\)$/.test(style.clip || '') || /^inset\((50|100)%\)/.test(style.clipPath || '')
  }

  const quote = (value) => (globalThis.CSS?.escape ? globalThis.CSS.escape(value) : String(value).replace(/[^\w-]/g, (c) => `\\${c}`))
  const isAlone = (scope, selector, el) => {
    try {
      const found = scope.querySelectorAll(selector)
      return found.length === 1 && found[0] === el
    } catch {
      return false
    }
  }
  const selectorOf = (el) => {
    const scope = el.getRootNode()
    let path = ''
    for (let at = el; at; at = at.parentElement) {
      const tag = at.localName
      if (at.id && isAlone(scope, `#${quote(at.id)}`, at)) {
        path = `#${quote(at.id)}${path && ` > ${path}`}`
        break
      }
      const classes = [...at.classList].slice(0, 2).map((c) => `.${quote(c)}`).join('')
      const short = `${tag}${classes}`
      if (isAlone(scope, `${short}${path && ` > ${path}`}`, el)) {
        path = `${short}${path && ` > ${path}`}`
        break
      }
      const twins = at.parentNode ? [...at.parentNode.children].filter((c) => c.localName === tag) : [at]
      const step = twins.length > 1 ? `${tag}:nth-of-type(${twins.indexOf(at) + 1})` : tag
      path = `${step}${path && ` > ${path}`}`
    }
    return scope.host ? `${selectorOf(scope.host)} >>> ${path}` : path
  }
  const snippetOf = options.snippetOf ?? ((el) => el.outerHTML.replace(/\s+/g, ' ').slice(0, 500))

  const audited = options.selector ? [...doc.querySelectorAll(options.selector)] : root.nodeType === 9 ? null : [root]
  const isAudited = (el) => !audited || audited.some((area) => holds(area, el))
  const modal = [...doc.querySelectorAll('dialog[open]')].filter((d) => matches(d, ':modal')).pop() ?? null
  const isLeftOut = (el) =>
    matches(el, ':disabled') ||
    (modal && !holds(modal, el)) ||
    Boolean(up(el, (at) => at.hasAttribute('inert') || at.getAttribute('aria-hidden') === 'true')) ||
    !isRendered(el)

  const declaredTabIndex = (el) => {
    const raw = el.getAttribute('tabindex')
    return raw !== null && /^\s*[+-]?\d+/.test(raw) ? Number.parseInt(raw, 10) : null
  }
  const isEditingHost = (el) => el.isContentEditable === true && el.parentElement?.isContentEditable !== true
  const isFirstSummary = (el) => el.localName !== 'summary' || (el.parentElement?.localName === 'details' && el.parentElement.querySelector('summary') === el)
  const isRadioStop = (el) => {
    if (el.localName !== 'input' || el.type !== 'radio' || !el.name) return true
    const group = [...el.getRootNode().querySelectorAll('input[type="radio"]')].filter((r) => r.name === el.name && r.form === el.form && !matches(r, ':disabled'))
    return (group.find((r) => r.checked) ?? group[0]) === el
  }
  const tabIndexOf = (el) => {
    const declared = declaredTabIndex(el)
    if (declared !== null) return declared
    return (matches(el, NATIVE_STOPS) && isFirstSummary(el)) || isEditingHost(el) ? 0 : -1
  }
  const stopsOf = (scope) => {
    const entries = []
    for (const el of scope.querySelectorAll('*')) {
      const tabIndex = tabIndexOf(el)
      const inside = el.shadowRoot && declaredTabIndex(el) !== -1 ? stopsOf(el.shadowRoot) : []
      const own = tabIndex >= 0 && isRadioStop(el) && !isLeftOut(el) ? [{ el, tabIndex }] : []
      if (own.length || inside.length) entries.push({ at: Math.max(0, tabIndex), list: [...own, ...inside] })
    }
    const first = entries.filter((e) => e.at > 0).sort((a, b) => a.at - b.at)
    return [...first, ...entries.filter((e) => e.at === 0)].flatMap((e) => e.list)
  }
  const everyMatch = (scope, selector) => [...scope.querySelectorAll('*')].flatMap((el) => [...(matches(el, selector) ? [el] : []), ...(el.shadowRoot ? everyMatch(el.shadowRoot, selector) : [])])

  const isPinned = (el) => ['fixed', 'sticky'].includes(styleOf(el).position)
  const layerOf = (el) => {
    const pinned = up(el, isPinned)
    return pinned ? selectorOf(pinned) : ''
  }
  const landmarkOf = (el) => {
    const landmark = up(el, (at) => matches(at, LANDMARKS))
    const pinned = up(el, isPinned)
    const name = landmark ? selectorOf(landmark) : 'document'
    return pinned && !(landmark && holds(pinned, landmark)) ? `${name}, ${selectorOf(pinned)}` : name
  }
  const labelsOf = (el) => [...(el.labels ?? [])]
  const labelBox = (el) => {
    if (!['checkbox', 'radio'].includes(el.type)) return null
    const boxes = labelsOf(el).filter((l) => isRendered(l) && !isClippedAway(l)).map(clickBox)
    return boxes.length ? onPage(boxes.sort((a, b) => Math.min(b.width, b.height) - Math.min(a.width, a.height))[0]) : null
  }
  const isInText = (el) => {
    if (el.localName !== 'a' || styleOf(el).display !== 'inline') return false
    const block = up(parentOf(el), (at) => styleOf(at).display !== 'inline')
    if (!block) return false
    const text = doc.createTreeWalker(block, 4)
    while (text.nextNode()) {
      const owner = text.currentNode.parentElement
      if (/[\p{L}\p{N}]/u.test(text.currentNode.data) && !owner.closest(`${TARGETS}, script, style`)) return true
    }
    return false
  }
  const isBrowserSized = (el) => {
    if (!['checkbox', 'radio'].includes(el.type)) return false
    const style = styleOf(el)
    return (style.appearance || style.webkitAppearance) !== 'none' && ['width', 'height'].every((side) => Math.round(Number.parseFloat(style[side])) === 13)
  }
  const isScrollArea = (el) => !matches(el, NATIVE_STOPS) && !el.hasAttribute('role') && el.querySelector(TARGETS) !== null

  const targets = everyMatch(doc, TARGETS)
    .filter((el) => !isLeftOut(el) && isFirstSummary(el) && !isScrollArea(el) && !isClippedAway(el) && styleOf(el).pointerEvents !== 'none' && el.getAttribute('aria-disabled') !== 'true')
    .slice(0, maxTargets)
  const stops = stopsOf(doc)
  const described = new Map()
  const describe = (el) => {
    if (!described.has(el)) described.set(el, { selector: selectorOf(el), snippet: snippetOf(el), reported: isAudited(el) })
    return described.get(el)
  }
  const result = {
    viewport: { width: view.innerWidth, height: view.innerHeight },
    targets: targets.map((el) => ({ ...describe(el), rect: onPage(clickBox(el)), labelRect: labelBox(el), layer: layerOf(el), inline: isInText(el), native: isBrowserSized(el) })),
    focusable: stops.map(({ el, tabIndex }) => ({ ...describe(el), tabIndex, landmark: landmarkOf(el), rect: onPage(boxOf(el)) })),
    walk: [],
    pageFocused: true,
    coverage: { targets: targets.filter(isAudited).length, tabStops: stops.filter(({ el }) => isAudited(el)).length, walked: 0 }
  }
  const toWalk = stops.map((s) => s.el).filter((el) => isAudited(el) && !matches(el, 'input[type="file"], iframe, audio, video'))
  if (options.walkFocus === false || !toWalk.length) return result

  const activeElement = () => {
    let el = doc.activeElement
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
    return el
  }
  const isClear = (color) => !color || color === 'transparent' || /^rgba\([^)]*,\s*0\)$/.test(color) || /\/\s*0\)$/.test(color)
  const line = (style, name) => {
    const width = style[`${name}Width`]
    const color = style[`${name}Color`]
    return style[`${name}Style`] === 'none' || !Number.parseFloat(width) || (style[`${name}Style`] !== 'auto' && isClear(color)) ? 'none' : `${style[`${name}Style`]} ${width} ${color}`
  }
  const shadowOf = (style) => (!style.boxShadow || style.boxShadow === 'none' || style.boxShadow.split(/,(?![^(]*\))/).every((part) => isClear(part.match(/[a-z-]+\([^)]*\)/)?.[0] ?? 'solid')) ? 'none' : style.boxShadow)
  const lookOf = (style) =>
    [
      line(style, 'outline'),
      shadowOf(style),
      ...['borderTop', 'borderRight', 'borderBottom', 'borderLeft'].map((side) => line(style, side)),
      style.backgroundColor,
      style.backgroundImage,
      style.color,
      style.textDecorationLine,
      style.textDecorationLine === 'none' ? '' : `${style.textDecorationColor} ${style.textDecorationThickness}`,
      style.opacity,
      style.visibility,
      style.display,
      style.filter,
      style.transform,
      style.animationName
    ].join('|')
  const nearOf = (el) => {
    const near = [el, ...labelsOf(el).slice(0, 2)]
    for (const next of [el.previousElementSibling, el.nextElementSibling, el.nextElementSibling?.nextElementSibling]) if (next) near.push(next)
    near.push(...[...el.querySelectorAll('*')].slice(0, 8))
    if (el.shadowRoot) near.push(...[...el.shadowRoot.querySelectorAll('*')].slice(0, 8))
    for (let at = parentOf(el), i = 0; at && at !== doc.body && i < 3; at = parentOf(at), i += 1) near.push(at)
    return [...new Set(near)]
  }
  const settle = (near) => {
    if (typeof doc.getAnimations !== 'function') return
    for (const animation of doc.getAnimations()) {
      if (animation.transitionProperty === undefined || !near.includes(animation.effect?.target)) continue
      try {
        animation.finish()
      } catch {
        continue
      }
    }
  }
  const lookAt = (near) => {
    settle(near)
    return near.map((el) => [undefined, '::before', '::after'].map((pseudo) => {
      const style = styleOf(el, pseudo)
      return pseudo && (style.content === 'none' || style.content === 'normal') ? '' : `${pseudo ? style.content : ''}${lookOf(style)}`
    }).join('~')).join('\n')
  }
  const coverOf = (el) => {
    const box = boxOf(el)
    const left = Math.max(0, box.x)
    const top = Math.max(0, box.y)
    const right = Math.min(view.innerWidth, box.x + box.width)
    const bottom = Math.min(view.innerHeight, box.y + box.height)
    if (right - left < 1 || bottom - top < 1 || typeof doc.elementFromPoint !== 'function') return { state: 'unknown' }
    const inset = (from, to, part) => (to - from < 2 ? (from + to) / 2 : from + 1 + (to - from - 2) * part)
    const related = [el, ...labelsOf(el)]
    let cover = null
    let other = false
    for (const dy of [0, 0.5, 1]) {
      for (const dx of [0, 0.5, 1]) {
        const x = inset(left, right, dx)
        const y = inset(top, bottom, dy)
        let hit = doc.elementFromPoint(x, y)
        while (hit?.shadowRoot && hit.shadowRoot.elementFromPoint(x, y) && hit.shadowRoot.elementFromPoint(x, y) !== hit) hit = hit.shadowRoot.elementFromPoint(x, y)
        if (!hit || holds(hit, el) || related.some((own) => holds(own, hit))) return { state: 'visible' }
        const pinned = up(hit, isPinned)
        if (pinned && !holds(pinned, el)) cover = cover ?? { pinned, hit }
        else other = true
      }
    }
    if (!cover) return { state: 'visible' }
    let solid = false
    let opacity = 1
    for (let at = cover.hit; at; at = at === cover.pinned ? null : parentOf(at)) {
      const style = styleOf(at)
      opacity *= Number.parseFloat(style.opacity || '1')
      const alpha = style.backgroundColor?.match(/^rgba\(.*,\s*([\d.]+)\)$/)?.[1] ?? style.backgroundColor?.match(/\/\s*([\d.]+)\)$/)?.[1] ?? 1
      if (!isClear(style.backgroundColor) && Number(alpha) === 1) solid = true
    }
    return { state: solid && opacity === 1 && !other ? 'hidden' : 'unclear', cover: selectorOf(cover.pinned) }
  }

  const had = activeElement()
  const scrolls = [[view, view.scrollX, view.scrollY]]
  const remembered = new Set()
  const jump = (at, left, top) => {
    try {
      at.scrollTo({ left, top, behavior: 'instant' })
    } catch {
      at.scrollTo?.(left, top)
    }
  }
  const letGo = () => {
    const el = activeElement()
    if (el && el !== doc.body) el.blur?.()
  }
  const turn = () => new Promise((resolve) => view.setTimeout(resolve, 0))
  try {
    for (const el of toWalk.slice(0, maxStops)) {
      for (let at = parentOf(el); at; at = parentOf(at)) {
        if (remembered.has(at)) break
        remembered.add(at)
        if (at.scrollHeight > at.clientHeight || at.scrollWidth > at.clientWidth) scrolls.push([at, at.scrollLeft, at.scrollTop])
      }
      letGo()
      await turn()
      result.coverage.walked += 1
      if (!el.isConnected || !isRendered(el)) continue
      const near = nearOf(el)
      const before = lookAt(near)
      const wasAway = isClippedAway(el)
      el.focus({ preventScroll: true, focusVisible: true })
      await turn()
      const now = activeElement()
      const step = describe(el)
      if (!now || !holds(el, now)) {
        const taken = now && now !== doc.body && now !== doc.documentElement
        const group = parentOf(el)
        const roving = taken && group !== doc.body && !matches(group, LANDMARKS) && holds(group, now)
        result.walk.push({ ...step, focus: roving ? 'roving' : taken ? 'moved' : 'refused', movedTo: taken ? selectorOf(now) : '' })
        continue
      }
      if (!matches(el, ':focus') && !matches(now, ':focus')) result.pageFocused = false
      const changed = lookAt(near) !== before || (wasAway && !isClippedAway(el))
      try {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      } catch {
        el.scrollIntoView?.(false)
      }
      result.walk.push({
        ...step,
        focus: 'kept',
        indicator: changed ? 'seen' : 'none',
        outline: line(styleOf(el), 'outline'),
        keyboardFocus: matches(now, ':focus-visible'),
        textField: isEditingHost(el) || el.localName === 'textarea' || (el.localName === 'input' && TEXT_INPUTS.includes(el.type)),
        obscured: coverOf(el)
      })
    }
  } finally {
    letGo()
    if (had && had !== doc.body && had.isConnected) had.focus?.({ preventScroll: true })
    for (const [at, left, top] of scrolls.reverse()) jump(at, left, top)
  }
  return result
}
