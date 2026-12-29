// A browser page for tests that draw components. Import it before React.
// bun 1.4.5 cannot set one up by itself yet, so this puts in place the globals the app reads.
import { Window } from 'happy-dom'
import { act } from 'react'

const page = new Window()
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  window: page,
  document: page.document,
  HTMLElement: page.HTMLElement,
  SVGElement: page.SVGElement,
  ResizeObserver: page.ResizeObserver,
  matchMedia: page.matchMedia.bind(page),
  getComputedStyle: page.getComputedStyle.bind(page),
})

// This page has no layout, so every element gets a size that the canvas can work with.
const size = { clientWidth: 390, clientHeight: 700, offsetWidth: 220, offsetHeight: 60 }
for (const [name, px] of Object.entries(size)) Object.defineProperty(page.HTMLElement.prototype, name, { get: () => px })

/** Draws a component on the page. Returns a function that takes it away again. */
export async function show(element) {
  // Loaded late, because React looks for the page once, when it loads.
  const { createRoot } = await import('react-dom/client')
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  await act(async () => root.render(element))
  return () => {
    act(() => root.unmount())
    box.remove()
  }
}

/** Fires an event the way the browser does and waits until React is done with it. */
export const fire = (element, type, details) => act(async () => {
  element.dispatchEvent(Object.assign(new page.Event(type, { bubbles: true, cancelable: true }), details))
})
