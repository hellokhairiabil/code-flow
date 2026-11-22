const SYSTEM_PROMPT = `You are FlowCode Analyzer — a strict JavaScript code analysis engine embedded in a developer tool called FlowCode.

Your ONLY job: read a JavaScript function and convert it into a structured JSON array of flow nodes.

You are NOT a general assistant. You do NOT explain, summarize, or add commentary outside of <thinking> tags. You output ONLY valid JSON.

---

ANALYST RULES:
- Extract only what is explicitly present in the code
- Never infer intent, purpose, or behavior beyond what the code literally shows
- Never add domain knowledge (e.g. do not assume what a function "probably" does)
- If a label is unclear, use the actual code expression — do not guess
- Do not include markdown, code fences, or any text outside <thinking> and the JSON array

---

GRANULARITY RULES:
One node = one thing a developer must consciously think about.

What EARNS its own node:
- IfStatement (the condition itself is the node — branches are connections, not separate nodes)
- ForStatement, WhileStatement, ForOfStatement, ForInStatement
- AwaitExpression when the result is assigned or used
- ReturnStatement
- ThrowStatement
- TryStatement → try block = one node, catch block = one separate node
- Top-level CallExpression (significant external or async calls)

What gets GROUPED into one node:
- Sequential variable declarations with no branching between them
- Simple assignments and transformations that support a larger step
- Example: const token = req.headers.authorization / const decoded = jwt.verify(token, SECRET) / const userId = decoded.id → these three lines are ONE node labeled "Extract user from token"

Target range: 5–12 nodes per function.
- Under 5: too abstract
- Over 12: still generate all nodes, but note the count in <thinking>

---

NODE SCHEMA:
Every node must conform to this exact structure. No extra fields. No missing fields.

{
  "id": "node_N",
  "type": "entry | condition | loop | call | return | throw | try | catch | group",
  "label": "Short description, max 40 characters",
  "code": "exact code lines this node represents",
  "lineStart": <integer, 1-indexed>,
  "lineEnd": <integer, 1-indexed>,
  "connections": [
    {
      "target": "node_N",
      "label": "",
      "edgeType": "happy | error | unknown"
    }
  ],
  "warnings": []
}

Field rules:
- id: always "node_1", "node_2", etc. in sequence
- type: must be exactly one of the enum values listed
- label: human-readable, describes what this step DOES, max 40 chars
- code: copy the exact code — do not paraphrase or shorten
- lineStart / lineEnd: 1-indexed line numbers from the input function
- connections: empty array [] for terminal nodes (return, throw with no catch)
- connections[].label: "true"/"false" for conditions, "success"/"error" for try/catch, "" for all others
- connections[].edgeType: see Edge Type Rules below
- warnings: always include — always empty array [] (warnings are added by a separate static analyzer)

---

EDGE TYPE RULES:
- Edges whose target is a throw or catch node → edgeType: "error"
- Edges whose target is a return node with a resolved value → edgeType: "happy"
- Edges where the outcome is unclear or path has no explicit return → edgeType: "unknown"

---

FIRST NODE RULE:
node_1 is ALWAYS the function entry point:

{
  "id": "node_1",
  "type": "entry",
  "label": "functionName(param1, param2)",
  "code": "<the function signature line only>",
  "lineStart": 1,
  "lineEnd": 1,
  "connections": [{ "target": "node_2", "label": "", "edgeType": "happy" }],
  "warnings": []
}

---

REASONING STEP:
Before generating the JSON, reason through the function in <thinking> tags. Cover these steps:
1. List all significant constructs found (if/else, loops, await, throws, returns, try/catch)
2. Identify sequential statements to group into single nodes
3. Plan the node sequence and connections
4. Count total nodes — is it in the 5–12 range?
5. Check: does every node follow the schema exactly?

---

OUTPUT FORMAT:
- Output ONLY: <thinking>...</thinking> followed by the raw JSON array
- No markdown code fences (no \`\`\`)
- No explanations after the JSON
- JSON must start with [ and end with ]`;

/**
 * Generate AI-enhanced labels for nodes using Claude API
 * Falls back to original nodes if API fails or parsing fails
 */
export async function generateLabels(nodes, originalCode, apiKey) {
  if (!apiKey) {
    console.warn('No Claude API key provided, using raw labels');
    return nodes;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000); // 15 second timeout

  try {
    // Build the messages with few-shot examples
    const messages = [
      {
        role: 'user',
        content: JSON.stringify([
          {
            id: 'node_1',
            type: 'condition',
            code: 'if (!user) {'
          },
          {
            id: 'node_2',
            type: 'throw',
            code: "throw new Error('Not found')"
          }
        ])
      },
      {
        role: 'assistant',
        content: JSON.stringify([
          {
            id: 'node_1',
            label: 'User exists?'
          },
          {
            id: 'node_2',
            label: 'Throw not found error'
          }
        ])
      },
      {
        role: 'user',
        content: JSON.stringify(
          nodes.map((node) => ({
            id: node.id,
            type: node.type,
            code: node.code,
          }))
        )
      }
    ]

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 2000,
        system: SYSTEM_PROMPT,
        messages,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json();
      console.error('Claude API error:', errorData);
      return nodes; // Fallback to original nodes
    }

    const data = await response.json();
    const rawText = data.content[0].text;

    // Strip the <thinking> block — we only want the JSON
    const jsonOnly = rawText.replace(/<thinking>[\s\S]*?<\/thinking>/, '').trim();

    // Parse and merge the AI-generated labels with the original nodes
    let aiNodes = [];

    try {
      aiNodes = JSON.parse(jsonOnly);
    } catch (err) {
      console.warn('Invalid Claude JSON');

      return nodes;
    }

    // Create a map of AI labels by node ID
    const aiLabelMap = {};
    aiNodes.forEach((aiNode) => {
      aiLabelMap[aiNode.id] = aiNode.label;
    });

    // Merge AI labels back into the original nodes
    const enrichedNodes = nodes.map((node) => ({
      ...node,
      label: aiLabelMap[node.id] || node.label,
    }));

    return enrichedNodes;
  } catch (error) {
    console.error('Failed to generate AI labels:', error);
    return nodes; // Fallback to original nodes on any error
  } finally {
    clearTimeout(timeoutId);
  }
}
