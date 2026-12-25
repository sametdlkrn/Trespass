// Claude Code passes hook input as JSON on stdin. AgentShield 1.6.0's runtime
// monitor reads TOOL_NAME and TOOL_INPUT from the environment instead. This
// adapter only translates; the decision is made by AgentShield's own command,
// saved unchanged in .agentshield/stock-hook.sh.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const input = JSON.parse(readFileSync(0, 'utf8'));
const root = process.env.CLAUDE_PROJECT_DIR ?? input.cwd;
const { status } = spawnSync('sh', [join(root, '.agentshield', 'stock-hook.sh')], {
  cwd: root,
  stdio: ['ignore', 'inherit', 'inherit'],
  env: { ...process.env, TOOL_NAME: input.tool_name, TOOL_INPUT: JSON.stringify(input.tool_input) },
});
// Fail closed: if AgentShield could not run at all, block.
process.exit(status ?? 2);
