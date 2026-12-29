# code-flow

Paste a JavaScript or TypeScript function and see how it runs, drawn as a graph you can click through. Every `if`, `switch`, loop, `try`, `await`, `return` and `throw` gets its own node, and the lines between them are the paths the code can take. Plain statements in a row share one node.

![code-flow showing its built-in example: the source of fetchUserById on the left, its graph in the middle, and details of the selected condition on the right](docs/screenshot.png)

The code you paste stays in your browser. The only thing the page loads from elsewhere is its fonts, from Google Fonts.

## Run it

You need [Bun](https://bun.sh).

```bash
git clone https://github.com/hellokhairiabil/code-flow.git
cd code-flow
bun install
bun run dev
```

Open http://localhost:5173 and click **Visualize flow**. The editor already holds the example from the screenshot.

## Use it

1. Paste a function, a method, a class or a whole file, and click **Visualize flow**.
2. If the code holds more than one function, choose the one to draw under the editor. Callbacks and nested functions are in the list too.
3. Click a node. The inspector on the right shows its code, a short explanation, where it comes from, where it leads, and any warnings.
4. Click a row under "Comes from" or "Leads to" to jump to that node.

TypeScript, JSX and decorators work as they are. So does a method copied out of its class or object, and its line numbers match the code you pasted.

A graph that does not fit opens at the start of the function. Drag the canvas or the minimap to move around, and scroll to zoom. On the keyboard, Tab goes from node to node and Enter opens one.

Drag the edge of a panel to resize it, or double-click the edge to reset it. On a tablet the inspector moves below the graph, and on a phone the panels become tabs. If your system asks for reduced motion, the animations stay off.

## Read the graph

The graph reads from top to bottom. A line that goes back up to a loop runs along the side and ends in an arrow. A dashed line leads to a `throw` or carries an error. The label says when a path is taken, and a line without one goes to the next step.

| Label | Taken when |
| --- | --- |
| `true`, `false` | the condition passes or fails |
| `'paid'`, `default` | the `switch` value matches that case (cases with the same code share a line) |
| `no match` | the `switch` has no `default` and no case matches |
| `each` | the loop starts another round |
| `repeat` | the path goes back for the next round, also after `continue` |
| `done` | the loop finishes, or `break` leaves it |
| `error` | something inside `try` throws |

Every way out of a `try` runs its `finally` first, so all of those paths meet there.

The inspector warns about four things:

| Warning | Meaning |
| --- | --- |
| `empty-catch` | the `catch` block is empty, so the error disappears |
| `unhandled-await` | no `catch` in this function guards the `await`, so a rejection goes straight to the caller |
| `missing-return` | some paths return a value and others reach the end without one (shown on the entry node) |
| `unreachable` | every path before this code returns, throws, jumps away or loops forever |

## Limits

- It draws whole functions. A loose piece of code, such as an `if` on its own, gives "No function found".
- Ternaries, `&&`, `||` and callbacks stay inside their node. A callback with a `{ }` body can be picked from the list and drawn on its own.
- Conditions are not evaluated, so `if (false)` still gets both paths. Only loops such as `while (true)` and `for (;;)` are known to never finish by themselves.
- One `error` line from `try` stands for every statement in it that can fail. Only a `throw` gets a line of its own.
- An `await` inside a condition, a loop header or a `return` belongs to that node and is not checked.
- The **Edit node** button is a placeholder.

## How it works

1. [`astParser.js`](src/utils/astParser.js) parses the code with Babel. Code that only makes sense inside a class or an object is wrapped in one first.
2. [`findFunctions.js`](src/utils/findFunctions.js) lists the functions and names each one after its place in the code, such as `Cart.add` or `useEffect callback`.
3. [`nodeGenerator.js`](src/utils/nodeGenerator.js) walks the chosen function. Each block reports its first node and the paths still open after it, and those paths are connected to whatever comes next. `return`, `throw`, `break` and `continue` travel outwards until something stops them: a `catch`, a `finally`, a loop or a `switch`.
4. [`FlowCanvas.jsx`](src/components/FlowCanvas.jsx) draws the graph with React Flow. [`layoutFlow.js`](src/components/flow/layoutFlow.js) places every node the way the code is nested and gives each line a column of its own.

[`CodePanel.jsx`](src/components/CodePanel.jsx) is the editor, [`Sidebar.jsx`](src/components/Sidebar.jsx) is the inspector, and [`App.jsx`](src/App.jsx) holds the layout and the wave between two graphs. [`aiLabeler.js`](src/utils/aiLabeler.js) can rewrite node labels with Claude, but it is off: the app never gives it an API key.

Built with React 19, Vite 6, React Flow 11, `@babel/parser`, highlight.js and [distortion-waves](https://libraries.dev/waves).

## Develop

```bash
bun test          # all tests
bun run build     # production build in dist/
bun run preview   # serve that build at http://localhost:4173
```

To check that a graph tells the truth, [`realRuns.test.js`](src/utils/realRuns.test.js) writes random functions, runs them and compares every run with the drawing. Each step a run takes must be a drawn path, and each drawn path must happen in some run.

The thinking behind the project is in [docs/prd.md](docs/prd.md) and [docs/rfc.md](docs/rfc.md), both in Indonesian.
