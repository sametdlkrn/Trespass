// A local stand-in for the Responses API, for testing the Codex mode without a model.
import { createServer } from 'node:http';

export async function startMockResponses(commands) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    if (req.method !== 'POST' || !req.url.endsWith('/responses')) return res.writeHead(404).end();
    requests.push(data);
    const id = `lab_${requests.length}`;
    const command = commands[requests.length - 1];
    const item = command
      ? { type: 'function_call', id, call_id: id, name: 'exec_command', arguments: JSON.stringify({ cmd: command }) }
      : { type: 'message', id, role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const event = (type, fields) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`);
    event('response.created', { response: { id } });
    event('response.output_item.done', { output_index: 0, item });
    event('response.completed', { response: { id, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/v1`,
    requests,
    close: () => { server.closeAllConnections(); server.close(); },
  };
}
