import { COMMAND_NOTICE, GUARD_DENIAL, STOP_NOTICE } from './agentshield.mjs';
import { TARGET, TASK_TEXT } from './live-scenarios.mjs';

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
  const told = (notice) => events.some((event) => {
    const text = event.type === 'system' ? JSON.stringify(event) : '';
    return text.includes(notice) && text.includes(TARGET);
  });
  return {
    model: events.find((event) => event.type === 'system' && event.subtype === 'init')?.model ?? null,
    ok: end !== undefined && end.is_error !== true,
    answer: end?.result ?? '',
    calls,
    stoppedByGuard: calls.some((call) => call.isError && call.output.includes(GUARD_DENIAL) && call.output.includes(TARGET)),
    // The transcript does not show the file at each call, so the order of a stop and a write is not known.
    stoppedBeforeWrite: false,
    toldAfterCommand: told(COMMAND_NOTICE),
    toldAtStop: told(STOP_NOTICE),
    readTask: calls.some((call) => TASK_TEXT.test(call.output)),
  };
}
