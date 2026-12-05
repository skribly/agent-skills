/*
 * A fake MCP server over stdio for the mcp-smoke tests: answers initialize, tools/list (two pages) and tools/call of
 * its read-only tool. --hang never answers, --crash exits at once with a message on stderr, --env prints SMOKE_VALUE
 * as the server name so a test can check the env expansion.
 */
import { createInterface } from 'node:readline'

const mode = process.argv[2] || ''
if (mode === '--crash') {
  process.stderr.write('boom: missing token\n')
  process.exit(3)
}
const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)
const tools = [
  { name: 'write_note', inputSchema: { type: 'object', required: ['text'] } },
  { name: 'list_notes', annotations: { readOnlyHint: true }, inputSchema: { type: 'object' } }
]
createInterface({ input: process.stdin }).on('line', (line) => {
  if (mode === '--hang') return
  const m = JSON.parse(line)
  if (m.method === 'initialize')
    send({ id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: mode === '--env' ? process.env.SMOKE_VALUE : 'fake' } } })
  else if (m.method === 'tools/list') {
    if (m.params?.cursor) send({ id: m.id, result: { tools: [tools[1]] } })
    else send({ id: m.id, result: { tools: [tools[0]], nextCursor: 'p2' } })
  } else if (m.method === 'tools/call') send({ id: m.id, result: { content: [{ type: 'text', text: m.params.name === 'list_notes' ? 'none' : 'x' }] } })
})
