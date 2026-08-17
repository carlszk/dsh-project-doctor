import { access, readFile, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'

const execFileAsync = promisify(execFile)
const MANIFEST_LOCKS = {
  'package.json': ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb'],
  'pyproject.toml': ['uv.lock', 'poetry.lock', 'Pipfile.lock'],
  'requirements.txt': ['requirements.lock', 'requirements-dev.txt'],
  'Cargo.toml': ['Cargo.lock'],
  'go.mod': ['go.sum'],
  'Gemfile': ['Gemfile.lock'],
  'composer.json': ['composer.lock'],
}
const SENSITIVE_BASENAME = /^(\.env(?:\..+)?|id_(?:rsa|dsa|ecdsa|ed25519)|credentials(?:\.json)?|secrets?\.(?:json|ya?ml|toml)|.*\.(?:pem|p12|pfx|key))$/i
const README_RE = /^readme(?:\.[^.]+)?$/i
const LICENSE_RE = /^(license|licence|copying)(?:\.[^.]+)?$/i

async function exists(file) {
  try {
    await access(file, constants.F_OK)
    return true
  } catch {
    return false
  }
}

async function git(cwd, args, signal) {
  try {
    const result = await execFileAsync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      timeout: 15_000,
      signal,
      windowsHide: true,
    })
    return { ok: true, stdout: result.stdout.trim(), stderr: result.stderr.trim() }
  } catch (error) {
    return {
      ok: false,
      stdout: typeof error?.stdout === 'string' ? error.stdout.trim() : '',
      stderr: typeof error?.stderr === 'string' ? error.stderr.trim() : String(error?.message ?? error),
    }
  }
}

function check(id, title, status, detail, remediation) {
  return {
    id,
    title,
    status,
    detail,
    ...(remediation ? { remediation } : {}),
  }
}

function parsePorcelain(text) {
  const lines = text ? text.split(/\r?\n/).filter(Boolean) : []
  let staged = 0
  let modified = 0
  let untracked = 0
  let conflicts = 0
  for (const line of lines) {
    const code = line.slice(0, 2)
    if (code === '??') untracked += 1
    else {
      if (code[0] !== ' ') staged += 1
      if (code[1] !== ' ') modified += 1
      if (/^(DD|AU|UD|UA|DU|AA|UU)$/.test(code)) conflicts += 1
    }
  }
  return { staged, modified, untracked, conflicts, total: lines.length }
}

async function packageScripts(workspace) {
  const filename = path.join(workspace, 'package.json')
  if (!await exists(filename)) return undefined
  try {
    const parsed = JSON.parse(await readFile(filename, 'utf8'))
    return Object.keys(parsed.scripts ?? {}).sort()
  } catch {
    return null
  }
}

async function trackedFileSizes(workspace, files, thresholdBytes) {
  const large = []
  for (const relative of files) {
    try {
      const info = await stat(path.join(workspace, relative))
      if (info.isFile() && info.size >= thresholdBytes) {
        large.push({ path: relative, bytes: info.size })
      }
    } catch {
      // Files can disappear between git listing and stat; ignore that race.
    }
  }
  return large.sort((a, b) => b.bytes - a.bytes).slice(0, 20)
}

function grade(score) {
  if (score >= 90) return 'A'
  if (score >= 80) return 'B'
  if (score >= 70) return 'C'
  if (score >= 60) return 'D'
  return 'F'
}

export async function scanProject(workspaceInput, options = {}) {
  const workspace = path.resolve(workspaceInput)
  const largeFileMiB = options.largeFileMiB ?? 10
  const signal = options.signal
  const checks = []
  const topLevelCandidates = new Set([
    ...Object.keys(MANIFEST_LOCKS),
    ...Object.values(MANIFEST_LOCKS).flat(),
    '.gitignore',
    '.github',
    '.gitlab-ci.yml',
    'azure-pipelines.yml',
  ])
  const presence = new Map()
  await Promise.all([...topLevelCandidates].map(async item => {
    presence.set(item, await exists(path.join(workspace, item)))
  }))

  const repo = await git(workspace, ['rev-parse', '--show-toplevel'], signal)
  const isGit = repo.ok
  let trackedFiles = []
  let branch = null
  let worktree = { staged: 0, modified: 0, untracked: 0, conflicts: 0, total: 0 }

  if (isGit) {
    const [statusResult, filesResult, branchResult] = await Promise.all([
      git(workspace, ['status', '--porcelain=v1', '--untracked-files=normal'], signal),
      git(workspace, ['ls-files'], signal),
      git(workspace, ['branch', '--show-current'], signal),
    ])
    worktree = parsePorcelain(statusResult.stdout)
    trackedFiles = filesResult.ok && filesResult.stdout ? filesResult.stdout.split(/\r?\n/).filter(Boolean) : []
    branch = branchResult.ok && branchResult.stdout ? branchResult.stdout : null
    checks.push(check('git-repository', 'Git repository', 'pass', `Repository root: ${repo.stdout}`))
    checks.push(worktree.conflicts > 0
      ? check('merge-conflicts', 'Merge conflicts', 'fail', `${worktree.conflicts} unresolved conflict(s).`, 'Resolve conflicts before asking an agent to make broad changes.')
      : check('merge-conflicts', 'Merge conflicts', 'pass', 'No unresolved conflicts detected.'))
    checks.push(worktree.total > 0
      ? check('working-tree', 'Working tree', 'warn', `${worktree.staged} staged, ${worktree.modified} modified, ${worktree.untracked} untracked.`, 'Review or checkpoint existing work so agent changes remain attributable.')
      : check('working-tree', 'Working tree', 'pass', 'Working tree is clean.'))
  } else {
    checks.push(check('git-repository', 'Git repository', 'warn', 'The workspace is not inside a Git repository.', 'Initialize version control or take a backup before automated edits.'))
  }

  const sensitive = trackedFiles.filter(file => SENSITIVE_BASENAME.test(path.basename(file)))
  checks.push(sensitive.length > 0
    ? check('tracked-secrets', 'Tracked sensitive filenames', 'fail', `Potentially sensitive tracked files: ${sensitive.slice(0, 10).join(', ')}`, 'Remove secrets from Git history, rotate exposed credentials, and add safe patterns to .gitignore.')
    : check('tracked-secrets', 'Tracked sensitive filenames', 'pass', 'No common secret filenames are tracked.'))

  checks.push(presence.get('.gitignore')
    ? check('gitignore', '.gitignore', 'pass', 'A root .gitignore is present.')
    : check('gitignore', '.gitignore', 'warn', 'No root .gitignore was found.', 'Add ignore rules for generated files, local settings, and credentials.'))

  const manifests = Object.keys(MANIFEST_LOCKS).filter(file => presence.get(file))
  const missingLocks = manifests.filter(manifest => !MANIFEST_LOCKS[manifest].some(lock => presence.get(lock)))
  if (manifests.length === 0) {
    checks.push(check('dependency-lock', 'Dependency reproducibility', 'warn', 'No recognized dependency manifest was found at the workspace root.'))
  } else if (missingLocks.length > 0) {
    checks.push(check('dependency-lock', 'Dependency reproducibility', 'warn', `Manifest(s) without a recognized lock or checksum file: ${missingLocks.join(', ')}`, 'Commit the ecosystem lockfile when the project type supports one.'))
  } else {
    checks.push(check('dependency-lock', 'Dependency reproducibility', 'pass', `Recognized manifest(s): ${manifests.join(', ')}; matching lock/checksum files are present.`))
  }

  const scripts = await packageScripts(workspace)
  if (scripts === null) {
    checks.push(check('automation', 'Project automation', 'fail', 'package.json is not valid JSON.', 'Repair package.json before installing dependencies or running scripts.'))
  } else if (scripts !== undefined) {
    const qualityScripts = ['test', 'lint', 'typecheck', 'check', 'build'].filter(name => scripts.includes(name))
    checks.push(qualityScripts.length >= 2
      ? check('automation', 'Project automation', 'pass', `Quality scripts available: ${qualityScripts.join(', ')}.`)
      : check('automation', 'Project automation', 'warn', qualityScripts.length ? `Only ${qualityScripts.join(', ')} is available.` : 'No standard test, lint, typecheck, check, or build scripts were found.', 'Add repeatable validation scripts so agents can verify changes.'))
  }

  const lowerTracked = trackedFiles.map(file => path.basename(file))
  const hasReadme = lowerTracked.some(file => README_RE.test(file)) || await exists(path.join(workspace, 'README.md'))
  const hasLicense = lowerTracked.some(file => LICENSE_RE.test(file)) || await exists(path.join(workspace, 'LICENSE'))
  checks.push(hasReadme
    ? check('readme', 'Project documentation', 'pass', 'README documentation is present.')
    : check('readme', 'Project documentation', 'warn', 'No README was detected.', 'Document setup, verification, and operational constraints.'))
  checks.push(hasLicense
    ? check('license', 'License', 'pass', 'A license file is present.')
    : check('license', 'License', 'warn', 'No license file was detected.', 'Add an explicit license before redistribution.'))

  const hasCi = presence.get('.github') || presence.get('.gitlab-ci.yml') || presence.get('azure-pipelines.yml')
  checks.push(hasCi
    ? check('ci', 'Continuous integration', 'pass', 'A common CI configuration entry is present.')
    : check('ci', 'Continuous integration', 'warn', 'No common CI configuration was detected.', 'Run project checks automatically on proposed changes.'))

  const largeFiles = isGit
    ? await trackedFileSizes(workspace, trackedFiles, largeFileMiB * 1024 * 1024)
    : []
  checks.push(largeFiles.length > 0
    ? check('large-files', 'Large tracked files', 'warn', `${largeFiles.length} tracked file(s) are at least ${largeFileMiB} MiB.`, 'Use Git LFS or artifact storage when large binaries do not belong in source control.')
    : check('large-files', 'Large tracked files', 'pass', isGit ? `No tracked files exceed ${largeFileMiB} MiB.` : 'Skipped because the workspace is not a Git repository.'))

  const penalty = checks.reduce((total, item) => total + (item.status === 'fail' ? 20 : item.status === 'warn' ? 7 : 0), 0)
  const score = Math.max(0, 100 - penalty)
  const failed = checks.filter(item => item.status === 'fail').length
  const warned = checks.filter(item => item.status === 'warn').length

  return {
    workspace,
    score,
    grade: grade(score),
    summary: `${failed} failing, ${warned} warning, ${checks.length - failed - warned} passing checks.`,
    checks,
    facts: {
      git: isGit,
      branch,
      worktree,
      manifests,
      packageScripts: scripts ?? [],
      largeFiles,
    },
  }
}
