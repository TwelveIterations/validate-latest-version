import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest
} from '@jest/globals'
import {
  compareVersions,
  isSnapshotVersion,
  validateLatestVersion,
  versionBranch
} from '../src/validate'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const FIXTURES_DIR = path.join(__dirname, '..', '__fixtures__')

describe('validateLatestVersion', () => {
  const rootDir = path.join(FIXTURES_DIR, 'temp_latest_versions')
  const catalogPath = path.join(rootDir, 'gradle', 'libs.versions.toml')
  const options = {
    rootPath: rootDir,
    versionCatalog: 'gradle/libs.versions.toml',
    reposiliteUrl: 'https://reposilite.example',
    repository: 'releases',
    snapshotRepository: 'snapshots',
    groupId: 'net.blay09.mods',
    rejectOnFutureVersion: true,
    rejectOnSnapshotVersion: true,
    dependency: { versionKey: 'balm', artifactId: 'balm-common' }
  }
  let fetchMock: jest.MockedFunction<typeof fetch>

  beforeEach(() => {
    fs.mkdirSync(path.dirname(catalogPath), { recursive: true })
    fetchMock = jest.fn<typeof fetch>()
    global.fetch = fetchMock
  })

  afterEach(() => {
    fs.rmSync(rootDir, { recursive: true, force: true })
    jest.restoreAllMocks()
  })

  function writeCatalog(content: string): void {
    fs.writeFileSync(catalogPath, content)
  }

  function mockReposiliteVersions(versions: string[]): void {
    fetchMock.mockResolvedValueOnce(Response.json({ versions }))
  }

  it('returns success when the configured version is latest on its branch', async () => {
    writeCatalog(`[versions]
balm = "26.2.0.6"
`)
    mockReposiliteVersions(['26.2.0.6'])

    const result = await validateLatestVersion(options)

    expect(result.success).toBe(true)
    expect(result.failures).toEqual([])
    expect(result.result).toMatchObject({
      versionKey: 'balm',
      artifactId: 'balm-common',
      configuredVersion: '26.2.0.6',
      latestVersion: '26.2.0.6',
      branch: '26.2',
      upToDate: true
    })
    expect(fetchMock).toHaveBeenCalledWith(
      'https://reposilite.example/api/maven/versions/releases/net/blay09/mods/balm-common'
    )
  })

  it('fails when Reposilite has a newer version on the configured branch', async () => {
    writeCatalog(`[versions]
balm = "26.2.0.6"
`)
    mockReposiliteVersions(['26.2.0.7', '26.2.0.6'])

    const result = await validateLatestVersion(options)

    expect(result).toMatchObject({
      success: false,
      failures: ['balm is out of date: 26.2.0.6 < 26.2.0.7']
    })
  })

  it('reports when only other branches are available', async () => {
    writeCatalog('[versions]\nbalm = "26.2.0.6"')
    mockReposiliteVersions(['26.20.0.7', '26.3.0.1'])

    const result = await validateLatestVersion(options)
    expect(result.failures).toEqual([
      'Could not find a Reposilite version for balm-common 26.2.*'
    ])
  })

  it('reports repository errors other than 404', async () => {
    writeCatalog('[versions]\nbalm = "26.2.0.6"')
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }))

    await expect(validateLatestVersion(options)).rejects.toThrow(
      'Reposilite lookup failed for balm-common in releases: HTTP 503'
    )
  })

  it('reports missing catalog keys', async () => {
    writeCatalog(`[versions]
balm = "26.2.0.6"
`)
    mockReposiliteVersions(['26.2.0.6'])

    const result = await validateLatestVersion({
      ...options,
      dependency: { versionKey: 'shogi', artifactId: 'shogi-common' }
    })

    expect(result).toEqual({
      success: false,
      failures: ['Missing shogi version in gradle/libs.versions.toml']
    })
  })

  it('skips missing catalog keys when rejectIfNotDeclared is disabled', async () => {
    writeCatalog(`[versions]
balm = "26.2.0.6"
`)
    mockReposiliteVersions(['26.2.0.6'])

    const result = await validateLatestVersion({
      ...options,
      rejectIfNotDeclared: false,
      dependency: { versionKey: 'shogi', artifactId: 'shogi-common' }
    })

    expect(result).toEqual({ success: true, failures: [] })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fails when the configured version is newer than the latest Maven release', async () => {
    writeCatalog(`[versions]
balm = "26.2.0.8"
`)
    mockReposiliteVersions(['26.2.0.7'])

    const result = await validateLatestVersion(options)

    expect(result).toMatchObject({
      success: false,
      failures: ['balm references an unreleased version: 26.2.0.8 > 26.2.0.7'],
      result: {
        configuredVersion: '26.2.0.8',
        latestVersion: '26.2.0.7',
        upToDate: true
      }
    })
  })

  it('allows future versions when rejectOnFutureVersion is disabled', async () => {
    writeCatalog(`[versions]
balm = "26.2.0.8"
`)
    mockReposiliteVersions(['26.2.0.7'])

    const result = await validateLatestVersion({
      ...options,
      rejectOnFutureVersion: false
    })

    expect(result.success).toBe(true)
    expect(result.failures).toEqual([])
  })

  it('fails snapshot versions before querying Reposilite', async () => {
    writeCatalog(`[versions]
balm = "26.2.0.8-SNAPSHOT"
`)

    const result = await validateLatestVersion(options)

    expect(result).toEqual({
      success: false,
      failures: ['balm is a snapshot version: 26.2.0.8-SNAPSHOT']
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('allows snapshot versions when rejectOnSnapshotVersion is disabled', async () => {
    writeCatalog(`[versions]
balm = "26.2.0.8-SNAPSHOT"
`)
    mockReposiliteVersions(['26.2.0.7'])
    mockReposiliteVersions([])

    const result = await validateLatestVersion({
      ...options,
      rejectOnFutureVersion: false,
      rejectOnSnapshotVersion: false
    })

    expect(result.success).toBe(true)
    expect(result.failures).toEqual([])
  })

  it('does not require a snapshot when snapshot versions are allowed', async () => {
    writeCatalog(`[versions]
balm = "26.3.0.1"
`)
    mockReposiliteVersions(['26.3.0.1'])

    const result = await validateLatestVersion({
      ...options,
      rejectOnSnapshotVersion: false
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({
      success: true,
      failures: [],
      result: {
        configuredVersion: '26.3.0.1',
        latestVersion: '26.3.0.1',
        upToDate: true
      }
    })
  })

  it('compares snapshots against newer releases on the same branch', async () => {
    writeCatalog('[versions]\nbalm = "26.4.0.4-SNAPSHOT"')
    mockReposiliteVersions(['26.4.0.10', '26.4.0.9'])
    mockReposiliteVersions(['26.4.0.4-SNAPSHOT', '26.5.0.1-SNAPSHOT'])

    const result = await validateLatestVersion({
      ...options,
      rejectOnSnapshotVersion: false
    })

    expect(result.success).toBe(false)
    expect(result.result?.latestVersion).toBe('26.4.0.10')
  })

  it('accepts a snapshot as latest when no release exists yet', async () => {
    writeCatalog(`[versions]
balm = "26.2.0.8-SNAPSHOT"
`)
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }))
    mockReposiliteVersions(['26.2.0.8-SNAPSHOT'])

    const result = await validateLatestVersion({
      ...options,
      rejectOnSnapshotVersion: false
    })

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://reposilite.example/api/maven/versions/snapshots/net/blay09/mods/balm-common'
    )
    expect(result).toMatchObject({
      success: true,
      failures: [],
      result: {
        configuredVersion: '26.2.0.8-SNAPSHOT',
        latestVersion: '26.2.0.8-SNAPSHOT',
        upToDate: true
      }
    })
  })
})

describe('helpers', () => {
  it('extracts the major minor branch from release versions', () => {
    expect(versionBranch('26.2.0.6+fabric')).toBe('26.2')
  })

  it('detects snapshot versions', () => {
    expect(isSnapshotVersion('26.2.0.6-SNAPSHOT')).toBe(true)
    expect(isSnapshotVersion('26.2.0.6')).toBe(false)
  })

  it('compares numeric version segments', () => {
    expect(compareVersions('26.2.0.10', '26.2.0.9')).toBeGreaterThan(0)
    expect(compareVersions('26.2.0.9', '26.2.0.10')).toBeLessThan(0)
    expect(compareVersions('26.2.0.9', '26.2.0.9+fabric')).toBe(0)
  })
})
