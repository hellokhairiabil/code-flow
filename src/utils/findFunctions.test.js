import { expect, test } from 'bun:test'
import { parseFunction } from './astParser'
import { defaultFunction, findFunctions } from './findFunctions'
import { generateNodes } from './nodeGenerator'

const find = (code) => findFunctions(parseFunction(code).ast)
const names = (code) => find(code).map((f) => f.name)

test('lists every function under the name the code gives it', () => {
  expect(names(`
    export function load() { return 1 }
    const save = async () => { return 1 }
    module.exports.reset = function () { return 1 }
    class Cart {
      constructor() { this.items = [] }
      #sum() { return 0 }
      total = () => { return 0 }
    }
    const api = { get() { return 1 }, users: { find: () => { return 1 } } }
    items.forEach((item) => { use(item) })
    fetch(url).then((res) => { return res })
    const cached = memo(function () { return 1 })
    function outer() { function inner() { return 1 } }
    (function () { start() })()
  `)).toEqual([
    'load',
    'save',
    'module.exports.reset',
    'Cart.constructor',
    'Cart.#sum',
    'Cart.total',
    'api.get',
    'api.users.find',
    'items.forEach callback',
    'then callback',
    'cached: memo callback',
    'outer',
    'inner',
    'anonymous',
  ])
})

test('one-line arrows are listed only when there is nothing else', () => {
  expect(names('const a = (x) => x + 1\nfunction b() { return 1 }')).toEqual(['b'])
  expect(names('const a = (x) => x + 1')).toEqual(['a'])
})

test('starts with a function the code declares, not with a callback', () => {
  expect(defaultFunction(find(`
    app.use((req) => { log(req) })
    function main() { run() }
  `)).name).toBe('main')
  expect(defaultFunction(find('app.use((req) => { log(req) })')).name).toBe('app.use callback')
})

test.each([
  ['export function load(id) { return id }', 'load(id)'],
  ['export const load = async (id) => { return id }', 'async load(id)'],
  ['export default (id) => { return id }', 'anonymous(id)'],
  ['const a = 1\nexport { a }\nfunction load(id) { return id }', 'load(id)'],
  ['class Api { load({ id }, [first], page = 1, ...rest) { return id } }', 'Api.load({…}, […], page, ...rest)'],
])('draws %j', (code, label) => {
  const nodes = generateNodes(parseFunction(code).ast, code)
  expect(nodes.map((n) => n.type)).toEqual(['entry', 'return'])
  expect(nodes[0].label).toBe(label)
})

test('draws the function that was picked', () => {
  const code = 'function a() { return 1 }\nfunction b() { throw 2 }'
  const { ast } = parseFunction(code)
  const nodes = generateNodes(ast, code, findFunctions(ast)[1])
  expect(nodes.map((n) => n.type)).toEqual(['entry', 'throw'])
  expect(nodes[0].lineStart).toBe(2)
})
