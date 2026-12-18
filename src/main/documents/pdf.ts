import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { BrowserWindow } from 'electron'
import type { CoverLetterContent, ResumeContent } from '@shared/types'
import { fitOnePage } from './fit'
import { renderCoverLetterHtml, renderResumeHtml } from './html'
import { countPdfPages } from './pages'

type Print = (html: string) => Promise<Buffer>

/** Runs `use` with a printer backed by one hidden window: no scripts, no node, no navigation. */
async function withPrinter<T>(use: (print: Print) => Promise<T>): Promise<T> {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, partition: 'documents' }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  try {
    return await use(async (html) => {
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
      return win.webContents.printToPDF({ pageSize: 'Letter', preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true })
    })
  } finally {
    win.destroy()
  }
}

async function save(outPath: string, pdf: Buffer): Promise<void> {
  await mkdir(dirname(outPath), { recursive: true })
  await writeFile(outPath, pdf)
}

/** Writes a one-page PDF and returns the content that made it onto the page. */
export function resumeToPdf(content: ResumeContent, outPath: string): Promise<ResumeContent> {
  return withPrinter(async (print) => {
    const fitted = await fitOnePage(content, async (c, density) => {
      const pdf = await print(renderResumeHtml(c, density))
      return { pages: countPdfPages(pdf), result: pdf }
    })
    await save(outPath, fitted.result)
    return fitted.content
  })
}

export function coverLetterToPdf(content: CoverLetterContent, outPath: string): Promise<void> {
  return withPrinter(async (print) => save(outPath, await print(renderCoverLetterHtml(content))))
}
