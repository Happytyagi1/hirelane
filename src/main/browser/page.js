/* Runs inside every frame of the job site. Reads the form and acts on it. */
(() => {
  if (window.__hirelane) return
  const refs = new WeakMap()
  const elements = new Map()
  let next = 1
  let acting = 0

  // Fields the candidate set with their own mouse or keyboard. Hirelane leaves them alone.
  const byUser = new Set()
  let opened = null
  const FIELD = 'input, select, textarea, [role=combobox], [contenteditable=true]'
  const onUser = (e) => {
    if (!e.isTrusted || acting) return
    const target = e.composedPath ? e.composedPath()[0] : e.target
    if (!(target instanceof Element)) return
    const inList = target.closest('[role=listbox], [role=option], [class*="option" i], [class*="menu" i]')
    const field = (inList && !target.closest(FIELD) && opened) || target.closest(FIELD)
    if (!field) return
    if (field.matches('[role=combobox], [aria-autocomplete], [aria-haspopup], select') || field.closest('[role=combobox]')) opened = field
    byUser.add(field)
  }
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, onUser, true)
  const setByUser = (el) => [...byUser].some((u) => u.isConnected &&
    (u === el || el.contains(u) || u.contains(el) || (el.type === 'radio' && u.type === 'radio' && !!el.name && u.name === el.name)))

  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  // Web components show words that innerText leaves out: they sit in slots and shadow trees.
  const hasComponents = (el) => !!el.shadowRoot || !!el.querySelector('slot') || [...el.querySelectorAll('*')].some((e) => e.shadowRoot)
  const SILENT = ['STYLE', 'SCRIPT', 'TEMPLATE', 'NOSCRIPT', 'SELECT', 'TEXTAREA']
  const composed = (node, top = true) => {
    if (node.nodeType === Node.TEXT_NODE) return node.data.replace(/\s+/g, ' ')
    if (node.nodeType !== Node.ELEMENT_NODE || SILENT.includes(node.tagName)) return ''
    const style = getComputedStyle(node)
    if (!top && (style.display === 'none' || style.visibility === 'hidden' || ['tooltip', 'listbox'].includes(node.getAttribute('role')))) return ''
    if (node.tagName === 'BR') return '\n'
    const children = node.tagName === 'SLOT' && node.getRootNode().host ? node.assignedNodes({ flatten: true }) : (node.shadowRoot || node).childNodes
    const inside = [...children].map((c) => composed(c, false)).join('')
    return /^(inline|contents)/.test(style.display) ? inside : `\n${inside}\n`
  }
  const rawWords = (el) => (hasComponents(el) ? composed(el) : el.innerText || '')
  const words = (el) => (el ? clean(rawWords(el)) : '')
  // The element around this one on screen, also across the edge of a web component.
  const around = (el) => el.assignedSlot || el.parentElement || el.getRootNode().host || null
  const closest = (el, selector) => {
    for (let node = el; node; node = around(node)) if (node.matches(selector)) return node
    return null
  }
  // Wrappers inside a component do not count as steps away from a field.
  const isWrapper = (node) => node.tagName === 'SLOT' || node.tagName.includes('-') || !!node.getRootNode().host

  const refOf = (el) => {
    let n = refs.get(el)
    if (!n) { n = next++; refs.set(el, n); elements.set(n, new WeakRef(el)) }
    return n
  }
  const get = (n) => {
    const el = elements.get(n)?.deref()
    if (!el || (!el.isConnected && !isFile(el))) throw new Error('That element is gone. Take a new snapshot.')
    return el
  }

  const isFile = (el) => el.tagName === 'INPUT' && el.type === 'file'
  const isCheck = (el) =>
    (el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')) ||
    ['checkbox', 'radio', 'switch'].includes(el.getAttribute('role'))
  // Workday's search boxes (school, skill, source) look like plain text fields.
  // They search on Enter and show the choice as a chip next to the input.
  const isSearchPrompt = (el) => el.tagName === 'INPUT' &&
    (el.dataset.uxiWidgetType === 'selectinput' || el.dataset.automationId === 'searchBox' || !!el.closest('[data-automation-id=multiSelectContainer]'))
  const CHIP = '[data-automation-id=selectedItem]'
  const chipsOf = (el) => {
    const box = el.closest('[data-automation-id=multiSelectContainer], [data-automation-id^=formField]')
    return clean([...(box?.querySelectorAll(CHIP) || [])].map((c) => c.innerText).join(', '))
  }
  const isCombo = (el) => {
    if (el.tagName === 'SELECT') return false
    if (isSearchPrompt(el)) return true
    const popup = el.getAttribute('aria-haspopup')
    return el.getAttribute('role') === 'combobox' || popup === 'listbox' ||
      ['list', 'both'].includes(el.getAttribute('aria-autocomplete'))
  }
  const isText = (el) =>
    el.tagName === 'TEXTAREA' || el.isContentEditable ||
    (el.tagName === 'INPUT' && !['checkbox', 'radio', 'file', 'submit', 'button', 'image', 'reset', 'hidden'].includes(el.type))

  const visible = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return false
    return el.checkVisibility ? el.checkVisibility({ visibilityProperty: true, opacityProperty: false }) : true
  }
  // Inputs hidden from assistive technology are widget internals or spam traps.
  const internal = (el) => isText(el) && (el.getAttribute('aria-hidden') === 'true' || (el.tabIndex < 0 && getComputedStyle(el).opacity === '0'))
  // Styled radios and checkboxes are often invisible; their label is what people see.
  const shown = (el) => (visible(el) && !internal(el)) || (isCheck(el) && [...(el.labels || [])].some(visible))

  const byIds = (el, attr) => {
    const root = el.getRootNode()
    return clean((el.getAttribute(attr) || '').split(/\s+/).filter(Boolean)
      .map((id) => words(root.getElementById?.(id))).join(' '))
  }
  const PLACEHOLDER = /^(please )?(select|choose)( one| an option)?(\.{3}|…)?$/i
  const isPopupButton = (el) => el.tagName === 'BUTTON' && el.getAttribute('aria-haspopup') === 'listbox'
  const ownLabel = (el) => {
    const label = clean([...(el.labels || [])].map(words).join(' '))
    const aria = clean(el.getAttribute('aria-label'))
    if (isPopupButton(el)) {
      // Such as "Degree Select One Required": the question, the current choice, a flag.
      if (label) return label
      const question = clean((byIds(el, 'aria-labelledby') || aria).replace(/\s*required$/i, '').replace(words(el), ''))
      return PLACEHOLDER.test(question) ? '' : question
    }
    return byIds(el, 'aria-labelledby') || aria || label
  }

  // What the component around a lone button calls it, such as "Add education entry" for "Add".
  const componentName = (el, ...names) => {
    const host = el.getRootNode().host
    if (!host || [...host.shadowRoot.querySelectorAll('button, a[href], [role=button]')].length !== 1) return ''
    return names.map((n) => clean(host.getAttribute(n))).find(Boolean) || ''
  }

  const LABELS = 'legend, label, [class*="label" i], [class*="question" i]'
  const isOptionLabel = (l) => l.control?.type === 'checkbox' || l.control?.type === 'radio' || !!l.querySelector('[type=checkbox], [type=radio]')
  // The closest label that is clearly about this element: once an ancestor
  // holds several, it is a whole form section and says nothing about one field.
  const nearbyQuestion = (el) => {
    let node = around(el)
    for (let i = 0; node && i < 6; i += isWrapper(node) ? 0 : 1, node = around(node)) {
      if (node.tagName === 'FORM' || node === document.body) break
      const found = [...node.querySelectorAll(LABELS)].filter((l) => !l.contains(el) && !isOptionLabel(l) && words(l))
      const outer = found.filter((l) => !found.some((other) => other !== l && other.contains(l)))
      if (outer.length > 1) break
      if (outer.length === 1) return words(outer[0])
    }
    return ''
  }
  const groupOf = (el) => {
    const group = closest(el, 'fieldset, [role=radiogroup], [role=group]')
    if (group) {
      const text = words(group.querySelector('legend')) || ownLabel(group)
      if (text) return text
    }
    return nearbyQuestion(el) || questionAbove(el)
  }
  // Radio buttons whose question is plain text above the whole set of options.
  const questionAbove = (el) => {
    if (el.type !== 'radio' || !el.name) return ''
    const root = el.getRootNode()
    const all = [...root.querySelectorAll('input[type=radio]')].filter((r) => r.name === el.name)
    let block = el.parentElement
    while (block && block !== document.body && !all.every((r) => block.contains(r))) block = block.parentElement
    if (!block || block === document.body || block.tagName === 'FORM') return ''
    const text = textBefore(block)
    return text && !isExample(text) ? text : ''
  }
  // For pages that put the question in plain text above the field, unconnected to it.
  const textBefore = (el) => {
    let node = el
    for (let i = 0; node && i < 4 && node.tagName !== 'FORM' && node !== document.body; i++, node = node.parentElement) {
      const before = node.previousElementSibling
      if (!before) continue
      const text = words(before)
      if (before.matches('input, select, textarea, button') || before.querySelector('input, select, textarea, button')) return ''
      if (text) return text.length <= 160 ? text : ''
    }
    return ''
  }
  // Such as "506-234-5678" or "you@mail.com": an example of an answer, not the question.
  const isExample = (text) => /\d{2}|@|https?:/.test(text) || !/\p{L}{2}/u.test(text)
  // Names made for the site's own code, such as "tel-6", "input_3" or "1".
  const isCodeName = (text) => !/\p{L}{2}/u.test(text) || /^(tel|text|textarea|email|url|number|date|menu|checkbox|radio|file|input|field|select|question|item|entry|control|answer|acceptance)?[-_.[\]\d]*$/i.test(text)
  const AUTOFILL = {
    name: 'Full name', 'given-name': 'First name', 'family-name': 'Last name', email: 'Email', tel: 'Phone number', 'tel-national': 'Phone number',
    'street-address': 'Street address', 'address-line1': 'Street address', 'address-level2': 'City', 'address-level1': 'Province or state',
    'postal-code': 'Postal code', country: 'Country', 'country-name': 'Country', organization: 'Company', url: 'Website'
  }
  const BY_TYPE = { tel: 'Phone number', email: 'Email', url: 'Website', date: 'Date' }
  const meaning = (el) => AUTOFILL[clean(el.getAttribute('autocomplete')).toLowerCase().split(' ').pop()] || BY_TYPE[el.type] || ''
  // The sentence a checkbox belongs to, when its own label does not say.
  const sentenceAround = (el) => {
    const own = ownLabel(el)
    for (let node = el.parentElement, i = 0; node && i < 6 && node.tagName !== 'FORM' && node !== document.body; i++, node = node.parentElement) {
      if (node.querySelectorAll('input:not([type=hidden]), select, textarea, button').length > 1) return ''
      let text = words(node)
      if (own && text.startsWith(own)) text = clean(text.slice(own.length))
      if (text && !isCodeName(text)) return text.length <= 400 ? text : ''
    }
    return ''
  }
  const labelOf = (el) => {
    const own = ownLabel(el)
    const isBox = isCheck(el) && el.type !== 'radio' && el.getAttribute('role') !== 'radio'
    if (own) return (isBox && isCodeName(own) && sentenceAround(el)) || own
    if (isPopupButton(el)) return groupOf(el)
    if (isCheck(el) && el.tagName !== 'INPUT' && words(el)) return words(el)
    if (['BUTTON', 'A'].includes(el.tagName) || ['button', 'link', 'option', 'tab'].includes(el.getAttribute('role'))) {
      return componentName(el, 'aria-label') || words(el) || componentName(el, 'title', 'label') || clean(el.title) || clean(el.querySelector('img')?.alt)
    }
    if (el.tagName === 'INPUT' && ['submit', 'button'].includes(el.type)) return clean(el.value)
    const near = nearbyQuestion(el)
    if (near) return near
    const example = clean(el.placeholder)
    if (example && !isExample(example)) return example
    const name = clean(el.name)
    const best = (isBox && sentenceAround(el)) || textBefore(el) || clean(el.title) || (isCodeName(name) ? '' : name) || meaning(el) || name
    return best ? `${best}${example ? ` (e.g. ${example})` : ''}` : example
  }

  const required = (el) =>
    el.required || el.getAttribute('aria-required') === 'true' || !!el.closest('.wpcf7-validates-as-required') || /\*\s*$/.test(ownLabel(el) || nearbyQuestion(el)) ||
    (isPopupButton(el) && /required$/i.test(el.getAttribute('aria-label') || ''))
  const checked = (el) => (el.tagName === 'INPUT' ? el.checked : el.getAttribute('aria-checked') === 'true')
  // A select built as a component may hold its choice only as a value, next to the options.
  const hostChoice = (el) => {
    const host = el.getRootNode().host
    const value = clean(host?.getAttribute('value'))
    return value && (words(host.querySelector(`[value="${CSS.escape(value)}"]`)) || value)
  }
  const valueOf = (el) => {
    if (el.tagName === 'SELECT') return [...el.selectedOptions].map((o) => clean(o.text)).join(', ')
    if (isFile(el)) return [...el.files].map((f) => f.name).join(', ')
    if (el.type === 'password') return el.value ? '(filled)' : ''
    if (isCombo(el)) {
      if (isSearchPrompt(el)) return chipsOf(el)
      // A button's value is an internal id; its text is the choice.
      if (el.tagName !== 'INPUT') return PLACEHOLDER.test(words(el)) ? '' : words(el) || hostChoice(el)
      if (el.value) return clean(el.value)
      // react-select shows the choice next to the input, not in it
      const control = el.closest('[class*="control" i]')
      const single = words(control?.querySelector('[class*="single-value" i], [class*="singleValue" i]'))
      if (single) return single
      // Fields that take several choices show each one as a chip.
      const CHOSEN = '[class*="multi-value" i], [class*="multiValue" i], [class*="chip" i]'
      const chips = [...((control || el.getRootNode().host?.shadowRoot)?.querySelectorAll(CHOSEN) || [])]
      return clean(chips.filter((c) => !c.parentElement?.closest(CHOSEN) && !c.contains(el)).map(words).filter(Boolean).join(', '))
    }
    return el.isContentEditable ? words(el) : clean(el.value)
  }

  function* walk(root) {
    for (const el of root.children || []) {
      yield el
      if (el.shadowRoot) yield* walk(el.shadowRoot)
      yield* walk(el)
    }
  }

  const INTERACTIVE = 'a[href], button, input:not([type=hidden]), select, textarea, [contenteditable=""], [contenteditable=true], ' +
    '[role=button], [role=link], [role=checkbox], [role=radio], [role=switch], [role=combobox], [role=option], [role=tab], [role=menuitem], [role=textbox]'

  // Its own description, or the only alert in the web component that holds the field.
  const errorOf = (el) => {
    const root = el.getRootNode()
    const alerts = root.host ? [...root.querySelectorAll('[role=alert]')].filter(visible).map((a) => words(a)).filter(Boolean) : []
    return byIds(el, 'aria-errormessage') || byIds(el, 'aria-describedby') || (alerts.length === 1 && alerts[0]) || 'invalid'
  }

  const describe = (el) => {
    const role = el.getAttribute('role')
    const kind =
      isFile(el) ? 'file' : isCombo(el) ? 'combobox' : isCheck(el) ? (role || el.type)
        : el.tagName === 'SELECT' ? 'select' : isText(el) ? (el.type === 'password' ? 'password' : el.tagName === 'INPUT' ? el.type : 'textarea')
          : el.tagName === 'A' || role === 'link' ? 'link' : role === 'option' ? 'option' : 'button'
    return {
      n: refOf(el), kind,
      label: cut(labelOf(el), 400),
      group: kind === 'link' || kind === 'option' ? '' : cut(groupOf(el), 400),
      value: isCheck(el) ? '' : cut(valueOf(el) || '', 300),
      checked: isCheck(el) ? checked(el) : el.getAttribute('aria-pressed') === 'true' || undefined,
      disabled: el.disabled || el.getAttribute('aria-disabled') === 'true' || undefined,
      mine: (kind !== 'button' && kind !== 'link' && kind !== 'option' && setByUser(el)) || undefined,
      required: required(el) || undefined,
      options: el.tagName === 'SELECT' ? [...el.options].map((o) => clean(o.text)).filter(Boolean) : undefined,
      error: el.getAttribute('aria-invalid') === 'true' ? cut(errorOf(el), 240) : undefined
    }
  }

  const loose = new Set() // file inputs a page creates on click without adding them to the DOM

  const MESSAGE = '[role=alert], [class*="error" i]'
  // The innermost element with the words. A form or a section marked as having errors is not a message.
  const isMessage = (el) => el.matches(MESSAGE) && !el.matches(INTERACTIVE) && visible(el) &&
    (!el.children.length || (el.getAttribute('role') === 'alert' && !el.querySelector(`${INTERACTIVE}, [class*="error" i], [role=alert]`)))

  const snapshot = () => {
    const out = []
    for (const el of walk(document)) {
      if (/^H[1-4]$/.test(el.tagName) && visible(el)) {
        const text = words(el)
        if (text) out.push({ kind: 'heading', label: cut(text, 160) })
      } else if (isMessage(el)) {
        const text = words(el)
        if (text) out.push({ kind: 'message', label: cut(text, 240) })
      } else if (el.matches(INTERACTIVE) && (isFile(el) || shown(el))) {
        out.push(describe(el))
      } else if (el.tagName === 'IFRAME' && visible(el) && el.getBoundingClientRect().width >= 290 &&
        /recaptcha|hcaptcha|turnstile|arkoselabs|captcha/i.test(el.src + el.title)) {
        out.push({ kind: 'message', label: 'A captcha is visible on the page.' })
      }
    }
    for (const el of loose) out.push(describe(el))
    return { title: document.title, width: innerWidth, height: innerHeight, items: out }
  }

  const text = () => (document.body ? clean2(rawWords(document.body)) : '')
  const clean2 = (s) => s.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim()

  // ---------- Visible pointer ----------

  let pointer, ring, hide
  const show = async (el) => {
    el.scrollIntoView({ block: 'center', behavior: 'instant' })
    const target = visible(el) ? el : [...(el.labels || [])].find(visible) || el
    const r = target.getBoundingClientRect()
    if (!pointer?.isConnected) {
      pointer = document.createElement('div')
      ring = document.createElement('div')
      for (const d of [pointer, ring]) {
        d.setAttribute('aria-hidden', 'true')
        d.style.cssText = 'all:initial;position:fixed;pointer-events:none;z-index:2147483647;transition:all .16s ease-out;'
        document.documentElement.append(d)
      }
      pointer.style.cssText += 'width:18px;height:18px;border-radius:50%;background:#0f766ecc;border:2px solid #fff;box-shadow:0 1px 6px #0006;left:50%;top:50%;'
      ring.style.cssText += 'border:2px solid #0f766e;border-radius:6px;box-shadow:0 0 0 4px #0f766e33;'
    }
    Object.assign(ring.style, { left: r.left - 4 + 'px', top: r.top - 4 + 'px', width: r.width + 4 + 'px', height: r.height + 4 + 'px', opacity: '1' })
    Object.assign(pointer.style, { left: r.left + Math.min(r.width / 2, 160) - 9 + 'px', top: r.top + r.height / 2 - 9 + 'px', opacity: '1' })
    clearTimeout(hide)
    hide = setTimeout(() => { ring.style.opacity = '0'; pointer.style.opacity = '0' }, 1500)
    await sleep(170)
  }

  // ---------- Actions ----------

  // While Hirelane acts, a click must not open the Windows file dialog. Files go through upload().
  const nativeClick = HTMLInputElement.prototype.click
  HTMLInputElement.prototype.click = function () {
    if (acting && isFile(this)) { if (!this.isConnected) loose.add(this); return }
    return nativeClick.call(this)
  }
  window.addEventListener('click', (e) => {
    const el = e.composedPath()[0]
    if (acting && el instanceof Element && isFile(el)) e.preventDefault()
  }, true)

  // Chromium sends no focus or blur events while another window has the keyboard,
  // and many forms only save a field on blur. Send the ones that did not happen.
  const moveFocus = (el, method, event, bubbling) => {
    let happened = false
    const note = () => { happened = true }
    el.addEventListener(event, note, { once: true })
    if (method === 'focus') el.focus?.({ preventScroll: true })
    else el.blur?.()
    el.removeEventListener(event, note)
    if (happened) return
    el.dispatchEvent(new FocusEvent(event, { composed: true }))
    el.dispatchEvent(new FocusEvent(bubbling, { bubbles: true, composed: true }))
  }
  const enter = (el) => moveFocus(el, 'focus', 'focus', 'focusin')
  const leave = (el) => moveFocus(el, 'blur', 'blur', 'focusout')

  let lastPressed
  const press = (el) => {
    if (!el.closest(OPTION)) lastPressed = el
    const r = el.getBoundingClientRect()
    const at = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }
    el.dispatchEvent(new PointerEvent('pointerdown', { ...at, buttons: 1, pointerType: 'mouse', isPrimary: true }))
    el.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }))
    enter(el)
    el.dispatchEvent(new PointerEvent('pointerup', { ...at, pointerType: 'mouse', isPrimary: true }))
    el.dispatchEvent(new MouseEvent('mouseup', at))
    if (el.click) el.click()
    else el.dispatchEvent(new MouseEvent('click', at))
  }

  const setNative = (el, value) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : el.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value)
  }
  const type = (el, value) => {
    enter(el)
    if (el.isContentEditable) {
      getSelection().selectAllChildren(el)
      document.execCommand('insertText', false, value)
      return
    }
    setNative(el, value)
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: value }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }

  const norm = (s) => clean(s).toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim()
  const pick = (labels, wanted) => {
    const w = norm(wanted)
    const all = labels.map(norm)
    const exact = all.indexOf(w)
    if (exact >= 0) return exact
    for (const test of [(l) => l.startsWith(w + ' '), (l) => ` ${l} `.includes(` ${w} `)]) {
      const hits = all.flatMap((l, i) => (w && test(l) ? [i] : []))
      if (hits.length === 1) return hits[0]
    }
    return -1
  }
  const OPTION = '[role=option], [data-automation-id=promptOption]'
  const optionsOnPage = () => [...walk(document)].filter((e) =>
    e.matches(OPTION) && !e.parentElement?.closest(OPTION) && !e.closest(CHIP) && !e.querySelector(CHIP) && visible(e))
  const pressEnter = (el) => {
    for (const name of ['keydown', 'keypress', 'keyup']) {
      el.dispatchEvent(new KeyboardEvent(name, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true }))
    }
  }

  const chooseCombo = async (el, value) => {
    const before = valueOf(el)
    if (norm(before) === norm(value)) return
    const prompt = isSearchPrompt(el)
    const expanded = el.getAttribute('aria-expanded')
    const open = expanded === 'true' || (expanded === null && lastPressed === el)
    // A list another field left open must not be taken for this one.
    const others = new Map(open ? [] : optionsOnPage().map((o) => [o, words(o)]))
    const names = new Map()
    const own = () => optionsOnPage().filter((o) => {
      const name = words(o)
      if (others.get(o) === name) return false
      names.set(o, name)
      return true
    })
    let options = own()
    if (!options.length) press(el)
    // Some lists are loaded only when opened.
    for (let i = 0; i < (isText(el) ? 1 : 12) && (i === 0 || !options.length); i++) {
      await sleep(i ? 250 : 150)
      options = own()
    }
    const first = options
    let index = pick(options.map(words), value)
    if (index < 0 && isText(el)) {
      type(el, value)
      if (prompt) pressEnter(el)
      for (let i = 0; i < (prompt ? 24 : 12); i++) {
        await sleep(250)
        // A search with one result may choose it without asking.
        if (prompt && valueOf(el) !== before) return
        options = own()
        index = pick(options.map(words), value)
        if (index >= 0) break
      }
    }
    if (index < 0) {
      const seen = (options.length ? options : first).slice(0, 40).map((o) => names.get(o)).filter(Boolean)
      throw new Error((seen.length ? `No single match for "${value}". Options shown: ${seen.join(' | ')}` : `No options appeared for "${value}".`) +
        (prompt ? ' Try a shorter or fuller name, then "Other".' : ''))
    }
    const option = options[index]
    // Pressing a choice made earlier in a list of several would take it back.
    if (option.getAttribute('aria-selected') === 'true' && option.closest('[aria-multiselectable=true]')) return
    option.scrollIntoView({ block: 'nearest' })
    press(option.querySelector('[type=radio], [type=checkbox]') || option)
    for (let i = 0; prompt && i < 10 && valueOf(el) === before; i++) await sleep(150)
    if (prompt && valueOf(el) === before) throw new Error(`"${value}" was found, but the site did not accept the click. Click the option itself.`)
    await sleep(150)
  }

  const act = async (n, work) => {
    const el = get(n)
    acting++
    try {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') throw new Error('That element is disabled.')
      await show(el)
      return await work(el)
    } finally {
      setTimeout(() => acting--, 800)
    }
  }

  const fill = (n, value) => act(n, async (el) => {
    if (el.type === 'password') throw new Error('Use fill_password for password fields. For a box that wants the emailed code, use get_email_code first.')
    if (isFile(el)) throw new Error('Use upload_document for file fields.')
    if (isCheck(el)) {
      const want = !/^(false|no|off|unchecked)$/i.test(value)
      const isRadio = el.type === 'radio' || el.getAttribute('role') === 'radio'
      if (isRadio && !want) throw new Error('Choose a radio option by filling it with "true".')
      if (checked(el) !== want) {
        const label = [...(el.labels || [])].find(visible)
        if (visible(el) || !label) press(el)
        else label.click()
        await sleep(60)
      }
      if (checked(el) !== want) throw new Error('The box did not change.')
      return String(want)
    }
    if (el.tagName === 'SELECT') {
      const index = pick([...el.options].map((o) => o.text), value)
      if (index < 0) throw new Error(`No option matches "${value}". Options: ${[...el.options].map((o) => clean(o.text)).join(' | ')}`)
      if (el.multiple) el.options[index].selected = true
      else {
        setNative(el, el.options[index].value)
        el.selectedIndex = index
      }
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return valueOf(el)
    }
    if (isCombo(el)) {
      await chooseCombo(el, value)
      const now = valueOf(el)
      if (!now && isPopupButton(el) && el.isConnected) throw new Error('The choice does not show on the page. Take a new snapshot and check it.')
      return now || value
    }
    if (!isText(el)) throw new Error('That element cannot be filled. Use click.')
    // Only typing by hand respects the limit, so the site would reject the whole form later.
    if (el.maxLength > 0 && value.length > el.maxLength) throw new Error(`This field takes at most ${el.maxLength} characters and yours has ${value.length}. Write a shorter one.`)
    type(el, value)
    leave(el)
    await sleep(40)
    if (!el.value && !el.isContentEditable) throw new Error('The field rejected the value. Check its format.')
    return valueOf(el)
  })

  window.__hirelane = {
    snapshot, text, fill,
    describe: (n) => describe(get(n)),
    click: (n) => act(n, async (el) => { press(el); return labelOf(el) }),
    // Keys Hirelane sends are not the candidate's.
    hold: () => { acting++; setTimeout(() => acting--, 800); return '' },
    // For real typing: focus the box and select what it holds, so typed text replaces it.
    focusText: (n) => act(n, async (el) => {
      el.focus()
      if (typeof el.select === 'function') el.select()
      else document.execCommand('selectAll')
      return ''
    }),
    leave: (n) => { const el = get(n); el.blur(); return String(el.value ?? el.textContent ?? '') },
    isDisabled: (n) => { const el = get(n); return !!(el.disabled || el.getAttribute('aria-disabled') === 'true') },
    point: (n) => act(n, async (el) => {
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }),
    password: (n, value) => act(n, async (el) => {
      if (el.type !== 'password') throw new Error('That is not a password field.')
      type(el, value)
      leave(el)
      return 'filled'
    }),
    upload: (n, name, base64) => act(n, async (el) => {
      if (!isFile(el)) throw new Error('That is not a file field.')
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      const data = new DataTransfer()
      data.items.add(new File([bytes], name, { type: 'application/pdf' }))
      el.files = data.files
      loose.delete(el)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return name
    }),
    quiet: (ms) => new Promise((resolve) => {
      let timer = setTimeout(done, ms)
      const observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(done, ms) })
      const stop = setTimeout(done, 3000)
      function done() { observer.disconnect(); clearTimeout(timer); clearTimeout(stop); resolve(true) }
      observer.observe(document.documentElement, { childList: true, subtree: true })
    })
  }
})()
