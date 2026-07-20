import { relative } from 'node:path'
import { WORKSPACE_ROOT } from '../../../../project.config.ts'
import { runScriptedCausalDemo } from '../pipeline/scripted-causal-demo.ts'

const result = await runScriptedCausalDemo()
const lines = [
  'proofgate causal demo',
  '',
  'Finding                 Base     PR       Patched  Verdict',
  '----------------------  -------  -------  -------  ----------------------',
  ...result.report.findings.map((finding) =>
    [
      finding.id.split('-').slice(6).join('-').padEnd(22),
      finding.baseStatus.padEnd(7),
      finding.prStatus.padEnd(7),
      finding.patchedStatus.padEnd(7),
      finding.verdict,
    ].join('  '),
  ),
  '',
  `Run:      ${result.report.run.id}`,
  `Report:   ${relative(WORKSPACE_ROOT, result.reportPath).replaceAll('\\', '/')}`,
  `Database: ${relative(WORKSPACE_ROOT, result.databasePath).replaceAll('\\', '/')}`,
]

process.stdout.write(`${lines.join('\n')}\n`)
