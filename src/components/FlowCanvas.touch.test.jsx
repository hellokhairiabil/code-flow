import { expect, spyOn, test } from 'bun:test'
import { fire, show } from '../testDom'
import { parseFunction } from '../utils/astParser'
import { generateNodes } from '../utils/nodeGenerator'
import FlowCanvas from './FlowCanvas'

const code = 'function f(a) {\n  return a\n}'
const nodes = generateNodes(parseFunction(code).ast, code)

// Draws the graph on a device with or without a mouse, and drags the first node 80 px down.
async function dragNode({ mouse }) {
  const device = spyOn(globalThis, 'matchMedia').mockReturnValue({ matches: mouse })
  const remove = await show(<FlowCanvas nodes={nodes} />)
  try {
    const node = document.querySelector('.react-flow__node')
    const before = node.style.transform
    for (const [type, clientY] of [['touchstart', 100], ['touchmove', 140], ['touchmove', 180], ['touchend', 180]]) {
      const touches = [{ identifier: 1, target: node, clientX: 100, clientY }]
      await fire(node, type, { touches, changedTouches: touches })
    }
    return node.style.transform !== before
  } finally {
    remove()
    device.mockRestore()
  }
}

test('a swipe that starts on a node does not drag it on a touch screen', async () => {
  expect(await dragNode({ mouse: false })).toBe(false)
  // The same gesture does drag it where there is a mouse, so the check above can fail.
  expect(await dragNode({ mouse: true })).toBe(true)
})
