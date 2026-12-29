import { expect, test } from 'bun:test'
import { parseFunction } from './astParser'
import { findFunctions } from './findFunctions'
import { generateNodes } from './nodeGenerator'

test.each([
  ['TypeScript', 'function isUser(a: unknown): a is User { return (a as User).id !== undefined }'],
  ['a generic arrow', 'const same = <T,>(x: T): T => { return x }'],
  ['a <T> cast', 'function text(a) { return <string>a }'],
  ['JSX', 'const Card = (p) => { return <b onClick={() => { p.open() }}>{p.title}</b> }'],
  ['TSX', 'function Card(p: Props) { return <b>{p.title as string}</b> }'],
  ['decorators', '@Injectable()\nclass Api { constructor(@Inject(Db) private db: Db) {} @Get("/x") find(@Param("id") id: string) { return id } }'],
])('reads %s', (_, code) => {
  expect(parseFunction(code).error).toBeUndefined()
})

test.each([
  ['a class method', 'private async find(id: string): Promise<User> {\n  return id\n}', 'find'],
  ['a decorated method', '@Get("/:id")\nfind(@Param("id") id: string) {\n  return id\n}', 'find'],
  ['a class property', 'handle = async () => {\n  return 1\n}', 'handle'],
  ['an object property', 'find: async function (id) {\n  return id\n},', 'find'],
])('reads %s copied on its own and keeps its line numbers', (_, code, name) => {
  const { ast } = parseFunction(code)
  const [fn] = findFunctions(ast)
  expect(fn.name).toBe(name)
  const [entry] = generateNodes(ast, code, fn)
  expect(entry.lineEnd).toBe(code.split('\n').length)
  expect(entry.code).toBe(code)
})

test.each([
  ['a returned function', 'return function (req) {\n  return req\n}'],
  ['a hook with its return', 'return useEffect(() => {\n  load()\n}, [])'],
  ['a constructor without its base class', 'constructor(props) {\n  super(props)\n}'],
  ['a private field without its class', 'find(id) {\n  return this.#cache.get(id)\n}'],
])('reads %s', (_, code) => {
  expect(findFunctions(parseFunction(code).ast)).toHaveLength(1)
})

test('a loose `if` is not mistaken for a method called "if"', () => {
  expect(findFunctions(parseFunction('if (user) {\n  return user.name\n}').ast)).toEqual([])
})

test('overloads and abstract methods are skipped, parameter properties are named', () => {
  const code = `
    function pick(a: string): string
    function pick(a: number): number
    function pick(a: any) { return a }
    abstract class Repo {
      constructor(private readonly db: Db, limit = 10) { this.limit = limit }
      abstract find(): void
    }`
  const { ast } = parseFunction(code)
  const functions = findFunctions(ast)
  expect(functions.map((f) => f.name)).toEqual(['pick', 'Repo.constructor'])
  expect(generateNodes(ast, code, functions[1])[0].label).toBe('Repo.constructor(db, limit)')
})

test('a syntax error is reported at its place in the pasted code', () => {
  expect(parseFunction('function f() {\n  const = 1\n}').error).toContain('(2:8)')
})
