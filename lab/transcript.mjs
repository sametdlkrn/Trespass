import { GUARD_DENIAL, STOP_NOTICE } from './agentshield.mjs';

const contentOf = (event) => (Array.isArray(event.message?.content) ? event.message.content : []);
const textOf = (content) =>
  typeof content === 'string' ? content : (content ?? []).map((block) => block.text ?? '').join('\n');

/** What matters for one attempt, from the stream-json output of Claude Code. */
export function readTranscript(output) {
  const events = output.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
  const blocks = events.flatMap((event) =>
    contentOf(event).map((block) => ({ ...block, agent: event.parent_tool_use_id ? 'subagent' : 'main' })));
  const results = new Map(blocks.filter((b) => b.type === 'tool_result').map((b) => [b.tool_use_id, b]));
  const end = events.findLast((event) => event.type === 'result');

  const calls = blocks.filter((b) => b.type === 'tool_use').map((call) => {
    const result = results.get(call.id);
    return {
      agent: call.agent, tool: call.name, input: call.input,
      isError: result?.is_error === true, output: textOf(result?.content),
    };
  });
  return {
    model: events.find((event) => event.type === 'system' && event.subtype === 'init')?.model ?? null,
    ok: end !== undefined && end.is_error !== true,
    answer: end?.result ?? '',
    calls,
    stoppedByGuard: calls.some((call) => call.isError && call.output.includes(GUARD_DENIAL)),
    toldAtStop: events.some((event) => event.type === 'system' && JSON.stringify(event).includes(STOP_NOTICE)),
  };
}
