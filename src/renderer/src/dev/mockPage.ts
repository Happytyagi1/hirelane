import type { Rect } from '@shared/api'

const FIELDS = ['Full name', 'Email', 'Phone', 'LinkedIn profile', 'Are you authorised to work in Canada?', 'Notice period']

/** Stands in for the native browser view: above all HTML, exactly at the bounds sent. */
export function drawFakePage(bounds: Rect | null): void {
  document.getElementById('fake-page')?.remove()
  if (!bounds) return
  const page = document.createElement('div')
  page.id = 'fake-page'
  Object.assign(page.style, {
    position: 'fixed', zIndex: '2147483647', overflow: 'hidden', background: '#fff', color: '#222', colorScheme: 'light',
    font: '14px Georgia, serif', padding: '32px max(28px, 12%)',
    left: `${bounds.x}px`, top: `${bounds.y}px`, width: `${bounds.width}px`, height: `${bounds.height}px`
  })
  const heading = document.createElement('p')
  heading.textContent = 'Northwind Labs: Frontend developer'
  heading.style.cssText = 'font-size:22px;margin-bottom:22px'
  page.append(heading)
  for (const name of FIELDS) {
    const label = document.createElement('p')
    label.textContent = name
    const box = document.createElement('div')
    box.style.cssText = 'height:34px;margin:4px 0 16px;border:1px solid #bbb;background:#fafafa'
    page.append(label, box)
  }
  document.body.append(page)
}
