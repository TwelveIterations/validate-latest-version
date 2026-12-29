import * as fs from 'fs'
import * as path from 'path'

export interface DependencyConfig {
  versionKey: string
  artifactId: string
}

export interface ValidateLatestVersionOptions {
  rootPath: string
  versionCatalog: string
  reposiliteUrl: string
  repository: string
  snapshotRepository: string
  groupId: string
  rejectIfNotDeclared?: boolean
  rejectOnFutureVersion: boolean
  rejectOnSnapshotVersion: boolean
  dependency: DependencyConfig
}

export interface DependencyVersionResult extends DependencyConfig {
  configuredVersion: string
  latestVersion: string
  branch: string
  upToDate: boolean
}

export interface ValidationResult {
  success: boolean
  result?: DependencyVersionResult
  failures: string[]
}

export function readVersionCatalog(
  rootPath: string,
  versionCatalog: string
): Map<string, string> {
  const catalogPath = path.resolve(rootPath, versionCatalog)
  const content = fs.readFileSync(catalogPath, 'utf8')
  const versions = new Map<string, string>()
  let inVersions = false

  for (const line of content.split(/\r?\n/)) {
    const section = line.match(/^\s*\[([^\]]+)]\s*$/)
    if (section) {
      inVersions = section[1] === 'versions'
      continue
    }

    if (!inVersions) {
      continue
    }

    const version = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=\s*"([^"]+)"/)
    if (version) {
      versions.set(version[1], version[2])
    }
  }

  return versions
}

export function releaseVersion(version: string): string {
  return version.split('+')[0]
}

export function versionBranch(version: string): string {
  const match = releaseVersion(version).match(/^(\d+)\.(\d+)\./)
  if (!match) {
    throw new Error(`Unsupported version format: ${version}`)
  }

  return `${match[1]}.${match[2]}`
}

export function isSnapshotVersion(version: string): boolean {
  return releaseVersion(version).includes('-SNAPSHOT')
}

export function compareVersions(a: string, b: string): number {
  const aParts = releaseVersion(a).split(/[.-]/)
  const bParts = releaseVersion(b).split(/[.-]/)
  const length = Math.max(aParts.length, bParts.length)

  for (let i = 0; i < length; i += 1) {
    const aPart = aParts[i] ?? '0'
    const bPart = bParts[i] ?? '0'
    const aNumber = /^\d+$/.test(aPart) ? Number(aPart) : undefined
    const bNumber = /^\d+$/.test(bPart) ? Number(bPart) : undefined

    if (aNumber !== undefined && bNumber !== undefined) {
      if (aNumber !== bNumber) {
        return aNumber - bNumber
      }
      continue
    }

    if (aPart !== bPart) {
      return aPart.localeCompare(bPart)
    }
  }

  return 0
}

export async function validateLatestVersion(
  options: ValidateLatestVersionOptions
): Promise<ValidationResult> {
  const versions = readVersionCatalog(options.rootPath, options.versionCatalog)
  const failures: string[] = []
  const dependency = options.dependency

  const configuredVersion = versions.get(dependency.versionKey)
  if (!configuredVersion) {
    if (options.rejectIfNotDeclared === false) {
      return {
        success: true,
        failures
      }
    }

    failures.push(
      `Missing ${dependency.versionKey} version in ${options.versionCatalog}`
    )

    return {
      success: false,
      failures
    }
  }

  if (options.rejectOnSnapshotVersion && isSnapshotVersion(configuredVersion)) {
    failures.push(
      `${dependency.versionKey} is a snapshot version: ${configuredVersion}`
    )

    return {
      success: false,
      failures
    }
  }

  const branch = versionBranch(configuredVersion)
  const latestVersion = await findLatestVersion(
    options,
    branch,
    isSnapshotVersion(configuredVersion)
  )

  if (!latestVersion) {
    failures.push(
      `Could not find a Reposilite version for ${dependency.artifactId} ${branch}.*`
    )

    return {
      success: false,
      failures
    }
  }

  const latestComparison = compareVersions(latestVersion, configuredVersion)
  const upToDate = latestComparison <= 0
  const result = {
    ...dependency,
    configuredVersion,
    latestVersion,
    branch,
    upToDate
  }

  if (options.rejectOnFutureVersion && latestComparison < 0) {
    failures.push(
      `${dependency.versionKey} references an unreleased version: ${configuredVersion} > ${latestVersion}`
    )
  }

  if (!upToDate) {
    failures.push(
      `${dependency.versionKey} is out of date: ${configuredVersion} < ${latestVersion}`
    )
  }

  return {
    success: failures.length === 0,
    result,
    failures
  }
}

async function findLatestVersion(
  options: ValidateLatestVersionOptions,
  branch: string,
  configuredVersionIsSnapshot: boolean
): Promise<string | undefined> {
  const repositories = [options.repository]
  if (configuredVersionIsSnapshot && !options.rejectOnSnapshotVersion) {
    repositories.push(options.snapshotRepository)
  }

  const versions = await Promise.all(
    repositories.map((repository) => getReposiliteVersions(options, repository))
  )
  return versions
    .flat()
    .filter((version) => version.startsWith(`${branch}.`))
    .sort(compareVersions)
    .at(-1)
}

async function getReposiliteVersions(
  options: ValidateLatestVersionOptions,
  repository: string
): Promise<string[]> {
  const {
    reposiliteUrl,
    groupId,
    dependency: { artifactId }
  } = options
  const artifactPath = [repository, ...groupId.split('.'), artifactId]
    .map(encodeURIComponent)
    .join('/')
  const baseUrl = reposiliteUrl.replace(/\/+$/, '')
  const response = await fetch(`${baseUrl}/api/maven/versions/${artifactPath}`)
  if (response.status === 404) {
    return []
  }
  if (!response.ok) {
    throw new Error(
      `Reposilite lookup failed for ${artifactId} in ${repository}: HTTP ${response.status}`
    )
  }

  const data = (await response.json()) as { versions: string[] }
  return data.versions
}
