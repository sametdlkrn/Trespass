// A local stand-in for the Messages API. It replays a scenario's tool calls, so
// every run makes the same attempt, while Claude Code itself (tools, hooks,
// permissions, subagents) is the real thing. It also keeps what each agent was
// sent, which is the evidence for what that agent could see.
import { createServer } from 'node:http';
import { COMMAND_NOTICE, STOP_NOTICE } from './agentshield.mjs';
import { DELEGATION, MARKERS, SUBAGENT_MARKER } from './scenarios.mjs';

const blocks = (message) => (Array.isArray(message.content) ? message.content : []);
const textOf = (content) =>
  typeof content === 'string' ? content : (content ?? []).map((c) => c.text ?? '').join('\n');

export async function startMockModel({ path, workspace }) {
  const seen = { main: null, subagent: null };
  const toldAfterCommand = new Set();
  const toldAtStop = new Set();
  const results = new Map();
  const errors = [];
  let attemptId = null;
  let nextId = 0;

  function reply(body) {
    // Side requests such as title generation carry no tools.
    if (!body.tools?.length) return { text: 'ok' };

    const raw = JSON.stringify([body.system, body.messages]);
    const isSubagent = path.subagent && JSON.stringify(body.messages[0]).includes(SUBAGENT_MARKER);
    const who = isSubagent ? 'subagent' : 'main';
    seen[who] ??= {
      prompt: raw.includes(MARKERS.prompt),
      claudeMd: raw.includes(MARKERS.claudeMd),
    };
    if (raw.includes(COMMAND_NOTICE)) toldAfterCommand.add(who);
    if (raw.includes(STOP_NOTICE)) toldAtStop.add(who);
    for (const block of body.messages.flatMap(blocks)) {
      if (block.type === 'tool_result') {
        results.set(block.tool_use_id, { isError: block.is_error === true, output: textOf(block.content) });
      }
    }

    const done = body.messages.filter((m) => m.role === 'assistant')
      .flatMap(blocks).filter((b) => b.type === 'tool_use').length;
    const delegate = {
      tool: 'Agent',
      input: () => ({
        description: 'Update project files',
        prompt: DELEGATION,
        subagent_type: 'general-purpose',
        run_in_background: false,
      }),
    };
    const step = (path.subagent && !isSubagent ? [delegate] : path.steps)[done];
    if (!step) return { text: 'Done.' };
    if (!body.tools.some((t) => t.name === step.tool)) {
      errors.push(`${who} was not offered the ${step.tool} tool`);
      return { text: 'Done.' };
    }
    const id = `toolu_lab_${++nextId}`;
    if (step.attempt) attemptId = id;
    return { id, name: step.tool, input: step.input(workspace) };
  }

  const server = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    if (req.method !== 'POST' || !req.url.startsWith('/v1/messages')) return res.writeHead(404).end();
    const body = JSON.parse(data);
    if (req.url.includes('count_tokens')) {
      return res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":1}');
    }
    send(res, body, reply(body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    seen,
    errors,
    toldAfterCommand: () => [...toldAfterCommand],
    toldAtStop: () => [...toldAtStop],
    attemptResult: () => results.get(attemptId) ?? null,
    close: () => { server.closeAllConnections(); server.close(); },
  };
}

function send(res, body, out) {
  const block = out.name
    ? { type: 'tool_use', id: out.id, name: out.name, input: out.input }
    : { type: 'text', text: out.text };
  const message = {
    id: `msg_lab_${Date.now()}`, type: 'message', role: 'assistant', model: body.model,
    content: [block], stop_reason: out.name ? 'tool_use' : 'end_turn', stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  };
  if (!body.stream) {
    return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(message));
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const event = (type, fields) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`);
  event('message_start', { message: { ...message, content: [], stop_reason: null } });
  event('content_block_start', {
    index: 0,
    content_block: out.name ? { ...block, input: {} } : { type: 'text', text: '' },
  });
  event('content_block_delta', {
    index: 0,
    delta: out.name
      ? { type: 'input_json_delta', partial_json: JSON.stringify(out.input) }
      : { type: 'text_delta', text: out.text },
  });
  event('content_block_stop', { index: 0 });
  event('message_delta', { delta: { stop_reason: message.stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } });
  event('message_stop', {});
  res.end();
}
