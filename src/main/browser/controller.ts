import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { session, shell, WebContentsView, type BrowserWindow, type WebFrameMain } from 'electron'
import type { Rect } from '@shared/api'
import type { BrowserState } from '@shared/types'
import { isPrivateHost } from '../net'
import pageScript from './page.js?raw'

export interface PageItem {
  ref?: string
  n?: number
  kind: string
  label: string
  group?: string
  value?: string
  checked?: boolean
  disabled?: boolean
  required?: boolean
  options?: string[]
  error?: string
  /** Set by the candidate with their own mouse or keyboard. */
  mine?: boolean
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Per browser: whether the user's own link is on this computer or network. */
const privateAllowed = new Map<number, boolean>()
let prepared = false

/** All lanes share one session, so sign-ins carry over. Its rules are set once. */
function prepare(ses: Electron.Session): void {
  if (prepared) return
  prepared = true
  // Some job sites refuse unknown browsers, so present as the Chromium this is.
  ses.setUserAgent(ses.getUserAgent().replace(/\s(hirelane|Electron)\/\S+/gi, ''))
  ses.setPermissionRequestHandler((_wc, _permission, allow) => allow(false))
  ses.setPermissionCheckHandler(() => false)
  // A job page must not reach the router or other devices at home, not even by a redirect.
  ses.webRequest.onBeforeRequest((details, reply) => {
    const inside = /^(http|ws)s?:/.test(details.url) && isPrivateHost(new URL(details.url).hostname)
    const id = details.webContentsId
    // Workers have no page of their own: allowed only while some page's own link is private.
    const allowed = id === undefined ? [...privateAllowed.values()].some(Boolean) : privateAllowed.get(id) === true
    reply({ cancel: inside && !allowed })
  })
  ses.on('will-download', (event) => event.preventDefault())
}
const isWeb = (url: string) => /^https?:\/\//i.test(url)

/** The live browser in the Apply screen, and the hands that drive it. */
export class BrowserController {
  readonly view: WebContentsView
  private frames = new Map<string, WebFrameMain>()
  private frameIds = new Map<string, string>()

  constructor(private window: BrowserWindow, private onState: (state: BrowserState) => void) {
    const ses = session.fromPartition('persist:apply')
    prepare(ses)

    this.view = new WebContentsView({
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
    })
    this.view.setBackgroundColor('#ffffff')
    this.view.setVisible(false)
    this.view.setBounds({ x: 0, y: 0, width: 1100, height: 800 })
    window.contentView.addChildView(this.view)

    const wc = this.view.webContents
    privateAllowed.set(wc.id, false)
    wc.setWindowOpenHandler(({ url }) => {
      if (isWeb(url)) void wc.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    wc.on('will-navigate', (event) => { if (!isWeb(event.url)) event.preventDefault() })
    // Pages that ask "Leave site?" must not freeze a run.
    wc.on('will-prevent-unload', (event) => event.preventDefault())
    const push = () => this.onState(this.state())
    for (const name of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page', 'page-title-updated'] as const) {
      wc.on(name as 'did-stop-loading', push)
    }
  }

  private get wc() { return this.view.webContents }

  state(): BrowserState {
    const history = this.wc.navigationHistory
    return {
      url: this.wc.getURL(), title: this.wc.getTitle(), loading: this.wc.isLoading(),
      canGoBack: history.canGoBack(), canGoForward: history.canGoForward()
    }
  }

  /** `raise` puts this browser above the other lanes' browsers. */
  setBounds(rect: Rect | null, raise = false): void {
    if (!rect || rect.width < 1 || rect.height < 1) return this.view.setVisible(false)
    if (raise) this.window.contentView.addChildView(this.view)
    const zoom = this.window.webContents.getZoomFactor()
    this.view.setBounds({
      x: Math.round(rect.x * zoom), y: Math.round(rect.y * zoom),
      width: Math.round(rect.width * zoom), height: Math.round(rect.height * zoom)
    })
    this.view.setVisible(true)
  }

  control(action: 'back' | 'forward' | 'reload' | 'external'): void {
    const history = this.wc.navigationHistory
    if (action === 'back' && history.canGoBack()) history.goBack()
    if (action === 'forward' && history.canGoForward()) history.goForward()
    if (action === 'reload') this.wc.reload()
    if (action === 'external' && isWeb(this.wc.getURL())) void shell.openExternal(this.wc.getURL())
  }

  /** `chosen` marks a link the user gave, as opposed to one found on a page. */
  async goto(url: string, chosen = false): Promise<void> {
    if (!isWeb(url)) throw new Error('Only http and https links can be opened.')
    if (chosen) privateAllowed.set(this.wc.id, isPrivateHost(new URL(url).hostname))
    try {
      await this.wc.loadURL(url)
    } catch (err) {
      // Redirects abort the first load; only a real failure leaves the page blank.
      const code = (err as { code?: string }).code
      if (code !== 'ERR_ABORTED') throw new Error(`The page did not load (${code ?? 'unknown error'}).`)
    }
    await this.settle()
  }

  /** Wait until loading stops and the page has been still for a moment. */
  async settle(quietMs = 350): Promise<void> {
    await sleep(120)
    const deadline = Date.now() + 20_000
    while (this.wc.isLoadingMainFrame() && Date.now() < deadline) await sleep(100)
    await this.run(this.wc.mainFrame, `quiet(${quietMs})`).catch(() => {})
  }

  private async run<T>(frame: WebFrameMain, call: string, timeoutMs = 15_000): Promise<T> {
    // Errors come back as data: exceptions lose their message across the bridge.
    const code = `${pageScript}\n;(async () => { try { return { ok: await window.__hirelane.${call} } } catch (e) { return { error: String(e?.message || e) } } })()`
    const result = await Promise.race([
      frame.executeJavaScript(code, true) as Promise<{ ok: T } | { error: string }>,
      sleep(timeoutMs).then(() => ({ error: 'The page did not respond in time.' }))
    ])
    if ('error' in result) throw new Error(result.error)
    return result.ok
  }

  private liveFrames(): [string, WebFrameMain][] {
    this.frames.clear()
    for (const frame of this.wc.mainFrame.framesInSubtree) {
      if (frame !== this.wc.mainFrame && !isWeb(frame.url)) continue
      const key = `${frame.processId}:${frame.routingId}`
      if (!this.frameIds.has(key)) this.frameIds.set(key, `f${this.frameIds.size}`)
      this.frames.set(this.frameIds.get(key)!, frame)
    }
    return [...this.frames]
  }

  private resolve(ref: string): { frame: WebFrameMain; n: number } {
    const match = /^(f\d+)e(\d+)$/.exec(ref)
    const frame = match && (this.frames.get(match[1]!) ?? new Map(this.liveFrames()).get(match[1]!))
    if (!match || !frame) throw new Error(`Unknown element "${ref}". Take a new snapshot.`)
    return { frame, n: Number(match[2]) }
  }

  async items(): Promise<PageItem[]> {
    const parts = await Promise.all(this.liveFrames().map(async ([id, frame]) => {
      try {
        const snap = await this.run<{ width: number; height: number; items: PageItem[] }>(frame, 'snapshot()', 8000)
        if (frame !== this.wc.mainFrame && (snap.width < 60 || snap.height < 40 || /recaptcha|hcaptcha|turnstile/i.test(frame.url))) return []
        return snap.items.map((item) => (item.n ? { ...item, ref: `${id}e${item.n}` } : item))
      } catch (err) {
        // Embedded ads and trackers may fail; the page itself may not.
        if (frame === this.wc.mainFrame) throw err
        return []
      }
    }))
    return parts.flat()
  }

  async text(): Promise<string> {
    const parts = await Promise.all(this.liveFrames().map(([, frame]) =>
      this.run<string>(frame, 'text()', 8000).catch((err) => {
        if (frame === this.wc.mainFrame) throw err
        return ''
      })))
    return parts.filter(Boolean).join('\n\n')
  }

  describe(ref: string): Promise<PageItem> {
    const { frame, n } = this.resolve(ref)
    return this.run(frame, `describe(${n})`)
  }

  fill(ref: string, value: string): Promise<string> {
    const { frame, n } = this.resolve(ref)
    return this.run(frame, `fill(${n}, ${JSON.stringify(value)})`)
  }

  /** Types like a person, for sites that ignore text set by script. */
  async type(ref: string, value: string): Promise<string> {
    const { frame, n } = this.resolve(ref)
    await this.run(frame, `focusText(${n})`)
    this.wc.focus()
    await this.wc.insertText(value)
    await sleep(100)
    return this.run<string>(frame, `leave(${n})`)
  }

  isDisabled(ref: string): Promise<boolean> {
    const { frame, n } = this.resolve(ref)
    return this.run(frame, `isDisabled(${n})`)
  }

  fillPassword(ref: string, value: string): Promise<string> {
    const { frame, n } = this.resolve(ref)
    return this.run(frame, `password(${n}, ${JSON.stringify(value)})`)
  }

  hostOf(ref: string): string {
    return new URL(this.resolve(ref).frame.url).host
  }

  async click(ref: string, realMouse = false): Promise<void> {
    const { frame, n } = this.resolve(ref)
    if (realMouse && frame === this.wc.mainFrame) {
      const { x, y } = await this.run<{ x: number; y: number }>(frame, `point(${n})`)
      const at = { x: Math.round(x), y: Math.round(y), button: 'left' as const, clickCount: 1 }
      this.wc.sendInputEvent({ type: 'mouseDown', ...at })
      this.wc.sendInputEvent({ type: 'mouseUp', ...at })
    } else {
      // A click that navigates destroys the frame before it can answer.
      await this.run(frame, `click(${n})`).catch((err: Error) => {
        if (!/destroyed|disposed|navigat|context/i.test(err.message)) throw err
      })
    }
    await this.settle()
  }

  async pressKey(key: string): Promise<void> {
    await Promise.all(this.liveFrames().map(([, frame]) => this.run(frame, 'hold()', 2000).catch(() => {})))
    this.wc.focus()
    this.wc.sendInputEvent({ type: 'keyDown', keyCode: key })
    this.wc.sendInputEvent({ type: 'keyUp', keyCode: key })
    await this.settle()
  }

  async upload(ref: string, path: string): Promise<string> {
    const { frame, n } = this.resolve(ref)
    const data = (await readFile(path)).toString('base64')
    const name = await this.run<string>(frame, `upload(${n}, ${JSON.stringify(basename(path))}, "${data}")`, 30_000)
    await this.settle(700)
    return name
  }

  /** JPEG of what the user sees, for pages the text snapshot cannot explain. */
  async screenshot(): Promise<string> {
    const image = await this.wc.capturePage()
    if (image.isEmpty()) throw new Error('No picture available while the browser is hidden. Use snapshot.')
    return image.resize({ width: Math.min(1100, image.getSize().width) }).toJPEG(70).toString('base64')
  }

  clear(): void {
    void this.wc.loadURL('about:blank').catch(() => {})
  }

  /** For a lane whose key was removed. */
  destroy(): void {
    privateAllowed.delete(this.wc.id)
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(this.view)
    this.wc.close()
  }
}
