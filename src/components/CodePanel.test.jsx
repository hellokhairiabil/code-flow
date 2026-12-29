import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { fire, show } from '../testDom'
import CodePanel from './CodePanel'

const TWO_FUNCTIONS = 'function first(a) {\n  return a\n}\nfunction second(b) {\n  return b\n}'

let remove, sent, drawn
beforeEach(async () => {
  // Nothing may really leave the machine, not even when a test fails.
  sent = spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('offline') })
  remove = await show(<CodePanel onVisualize={(nodes) => { drawn = nodes[0].label }} />)
  await enter('#cf-source', 'input', TWO_FUNCTIONS)
  await fire(document.querySelector('.cf-cp-visualize'), 'click')
})
afterEach(() => {
  remove()
  sent.mockRestore()
})

function enter(selector, type, value) {
  const field = document.querySelector(selector)
  // React only notices a value that is set the way the browser sets it.
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value)
  return fire(field, type)
}

test('drawing pasted code sends nothing to the network', () => {
  expect(drawn).toBe('first(a)')
  expect(sent).not.toHaveBeenCalled()
})

test('the picker draws the chosen function, also when that is the first one', async () => {
  await enter('#cf-function', 'change', '1')
  expect(drawn).toBe('second(b)')
  await enter('#cf-function', 'change', '0')
  expect(drawn).toBe('first(a)')
})
