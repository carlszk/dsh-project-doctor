import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { scanProject } from '../src/scanner.js'

const execFileAsync = promisify(execFile)

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-project-doctor-'))
  await execFileAsync('git', ['init'], { cwd: root })
  await writeFile(path.join(root, 'README.md'), '# Fixture\n')
  await writeFile(path.join(root, 'LICENSE'), 'MIT\n')
  await writeFile(path.join(root, '.gitignore'), '.env\nnode_modules/\n')
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'node --test', build: 'echo build' } }))
  await writeFile(path.join(root, 'package-lock.json'), '{}')
  await mkdir(path.join(root, '.github', 'workflows'), { recursive: true })
  await writeFile(path.join(root, '.github', 'workflows', 'ci.yml'), 'name: ci\n')
  await execFileAsync('git', ['add', '.'], { cwd: root })
  return root
}

test('healthy repository reports core checks as passing', async () => {
  const root = await fixture()
  const report = await scanProject(root)
  assert.equal(report.facts.git, true)
  assert.ok(report.score >= 90)
  assert.equal(report.checks.find(item => item.id === 'tracked-secrets').status, 'pass')
  assert.equal(report.checks.find(item => item.id === 'dependency-lock').status, 'pass')
})

test('tracked env file is treated as a failing risk', async () => {
  const root = await fixture()
  await writeFile(path.join(root, '.env.production'), 'TOKEN=example\n')
  await execFileAsync('git', ['add', '-f', '.env.production'], { cwd: root })
  const report = await scanProject(root)
  const finding = report.checks.find(item => item.id === 'tracked-secrets')
  assert.equal(finding.status, 'fail')
  assert.match(finding.detail, /\.env\.production/)
})
