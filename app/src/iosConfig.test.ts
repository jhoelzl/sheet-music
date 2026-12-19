// @vitest-environment node
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('iOS YouTube player configuration', () => {
  it('allows the bundle ID used as the player’s HTTPS base URL', () => {
    const project = readFileSync(resolve('ios/App/App.xcodeproj/project.pbxproj'), 'utf8')
    const plist = readFileSync(resolve('ios/App/App/Info.plist'), 'utf8')
    const bundleIds = [...project.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)].map((match) => match[1].toLowerCase())
    const domainsSection = plist.match(/<key>WKAppBoundDomains<\/key>\s*<array>([\s\S]*?)<\/array>/)
    const domains = [...(domainsSection?.[1] ?? '').matchAll(/<string>([^<]+)<\/string>/g)].map((match) => match[1])

    expect(bundleIds.length).toBeGreaterThan(0)
    for (const bundleId of bundleIds) expect(domains).toContain(bundleId)
  })
})
