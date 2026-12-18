/** True while the user has text in progress somewhere, so focus is not taken away. */
export function isTyping(): boolean {
  const el = document.activeElement
  return (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) && el.type !== 'checkbox' && el.value !== ''
}
