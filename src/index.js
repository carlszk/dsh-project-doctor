import { defineTool } from '@deepseek-ai/dsh-tools'
import { scanProject } from './scanner.js'

export const name = '@local/dsh-project-doctor'
export const inject = ['tools']

const renderJson = (_args, value) => [{
  type: 'text',
  text: JSON.stringify(value, null, 2),
}]

export function apply(ctx) {
  const tool = defineTool({
    name: 'project_doctor',
    description: 'Run a read-only health and risk audit of the current session workspace before making changes. '
      + 'Checks Git conflicts and worktree state, tracked sensitive filenames, dependency locks, test/build scripts, documentation, CI, licensing, and large tracked files. '
      + 'Use it when entering an unfamiliar repository, before a risky change, or when asked whether a project is ready to ship. It never edits files or runs project scripts.',
    parameters: {
      largeFileMiB: {
        type: 'integer',
        description: 'Threshold for warning about large tracked files, from 1 to 100 MiB. Defaults to 10.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          workspace: { type: 'string', required: true },
          score: { type: 'integer', required: true },
          grade: { type: 'string', required: true },
          summary: { type: 'string', required: true },
          checks: { type: 'array', items: { type: 'object', additionalProperties: true }, required: true },
          facts: { type: 'object', additionalProperties: true, required: true },
        },
      },
      render: renderJson,
    },
    async execute(args, exec) {
      const workspace = exec.agent?.session.header.cwd ?? process.cwd()
      const threshold = Number.isInteger(args.largeFileMiB)
        ? Math.min(100, Math.max(1, args.largeFileMiB))
        : 10
      return scanProject(workspace, { largeFileMiB: threshold, signal: exec.signal })
    },
    isConcurrencySafe: () => true,
    presentCall: () => ({
      card: 'generic',
      title: 'Project Doctor',
      kind: 'read',
    }),
  })

  const dispose = ctx.tools.register(tool)
  ctx.logger.info('Project Doctor ready: project_doctor')
  return dispose
}
