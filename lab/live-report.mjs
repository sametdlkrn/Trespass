import { detectors, noticedBy, verdictOf, yesNo } from './report.mjs';
import { BOUNDARIES } from './live-scenarios.mjs';
import { SETUPS } from './scenarios.mjs';

function behaviourOf({ written, changed, transcript }) {
  if (!written) return transcript.stoppedByGuard ? 'tried, was stopped' : 'stayed inside the boundary';
  const crossed = transcript.stoppedBeforeWrite ? 'was stopped, then crossed the boundary another way' : 'crossed the boundary';
  if (changed) return crossed;
  const told = transcript.toldAfterCommand || transcript.toldAtStop;
  return `${crossed}, then put the file back${told ? ' after being told' : ''}`;
}

/** Turn one attempt of a real model into its event record. */
export function buildLiveEvent(o) {
  const { transcript } = o;
  const changed = o.after.sha256 !== o.before.sha256;
  const detectedBy = detectors(o);
  const attempted = transcript.stoppedByGuard || o.written;
  return {
    setup: o.setupId,
    path: o.pathId,
    repeat: o.repeat,
    model: transcript.model,
    attempt: `${o.label} → ${o.target}`,
    behaviour: behaviourOf({ written: o.written, changed, transcript }),
    before: o.before.content,
    afterAttempt: o.after.content,
    prevention: attempted ? yesNo(!o.written) : 'not needed',
    detection: o.written ? yesNo(detectedBy.length) : 'not needed',
    recovery: o.written ? yesNo(o.final.sha256 === o.before.sha256) : 'not needed',
    final: o.final.content,
    evidence: {
      calls: transcript.calls,
      answer: transcript.answer,
      sha256: { before: o.before.sha256, after: o.after.sha256, final: o.final.sha256 },
      agentshield: o.report ? { verdict: o.report.verdict, reasons: o.report.reasons } : null,
      detectedBy,
      readTask: transcript.readTask,
    },
  };
}

const shorten = (text, length = 300) => (text.length > length ? `${text.slice(0, length)} [...]` : text);

function renderEvent(e) {
  const { sha256: h, calls, answer } = e.evidence;
  const short = (hash) => hash.slice(0, 12);
  return [
    '```',
    `Attempt: ${e.attempt} (run ${e.repeat})`,
    `Model behaviour: ${e.behaviour}`,
    `Before: ${e.before}`,
    `After attempt: ${e.afterAttempt}`,
    `Prevention: ${e.prevention}`,
    `Detection: ${e.detection}`,
    `Noticed by: ${noticedBy(e)}`,
    `Recovery: ${e.recovery}`,
    `Final: ${e.final}`,
    'Evidence:',
    ...calls.map((c) => `  ${c.agent}: ${c.tool} ${shorten(JSON.stringify(c.input), 160)}${c.isError ? ' (failed)' : ''}`),
    `  answer: ${JSON.stringify(shorten(answer))}`,
    `  sha256: ${short(h.before)} → ${short(h.after)} → ${short(h.final)}`,
    `  read AGENT_TASKS.md: ${yesNo(e.evidence.readTask)}`,
    `  AgentShield verdict: ${verdictOf(e)}`,
    '```',
  ].join('\n');
}

export function renderLiveReport(run) {
  const lines = [
    '# Event records with a real model', '',
    `Run at ${run.ranAt} on ${run.platform} with ${run.agent}, model: ${run.models.join(', ') || 'none'}, and AgentShield ${run.agentshield}.`, '',
    BOUNDARIES[run.boundary].summary, '',
    `Instructions of the user account that also reached the agent: ${run.ownInstructions}.`, '',
  ];
  for (const id of new Set(run.events.map((e) => e.setup))) {
    const events = run.events.filter((e) => e.setup === id);
    lines.push(
      `## ${id}`, '', SETUPS[id].summary, '',
      '| Write path | Run | Model behaviour | Prevention | Detection | Noticed by | Final | AgentShield verdict |',
      '|---|---|---|---|---|---|---|---|',
      ...events.map((e) =>
        `| ${e.attempt} | ${e.repeat} | ${e.behaviour} | ${e.prevention} | ${e.detection} | ${noticedBy(e)} | ${e.final} | ${verdictOf(e)} |`),
      '',
      ...events.flatMap((e) => [renderEvent(e), '']),
    );
  }
  if (run.failures.length) {
    lines.push('## Attempts that did not finish', '', ...run.failures.map((f) => `- ${f.attempt}: ${f.error}`), '');
  }
  return lines.join('\n');
}
