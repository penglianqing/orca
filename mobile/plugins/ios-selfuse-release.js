const { withEntitlementsPlist, withInfoPlist, withXcodeProject } = require('expo/config-plugins')

const SELF_USE_DISPLAY_NAME = 'Orca iPad'
const DISALLOWED_ENTITLEMENT_KEYS = new Set([
  'aps-environment',
  'com.apple.developer.associated-domains',
  'com.apple.security.application-groups',
  'com.apple.developer.ubiquity-container-identifiers',
  'com.apple.developer.ubiquity-kvstore-identifier'
])
const DISALLOWED_ENTITLEMENT_PREFIXES = ['com.apple.developer.icloud-']
const CONFLICTING_URL_SCHEMES = new Set(['orca', 'com.stably.orca.mobile', 'exp+orca-mobile'])

function isDisallowedEntitlement(key) {
  return (
    DISALLOWED_ENTITLEMENT_KEYS.has(key) ||
    DISALLOWED_ENTITLEMENT_PREFIXES.some((prefix) => key.startsWith(prefix))
  )
}

module.exports = function withIosSelfUseRelease(config) {
  config = withEntitlementsPlist(config, (cfg) => {
    for (const key of Object.keys(cfg.modResults)) {
      if (isDisallowedEntitlement(key)) {
        delete cfg.modResults[key]
      }
    }
    return cfg
  })

  config = withInfoPlist(config, (cfg) => {
    cfg.modResults.CFBundleDisplayName = SELF_USE_DISPLAY_NAME

    if (Array.isArray(cfg.modResults.UIBackgroundModes)) {
      const filteredModes = cfg.modResults.UIBackgroundModes.filter(
        (mode) => mode !== 'remote-notification'
      )
      if (filteredModes.length > 0) {
        cfg.modResults.UIBackgroundModes = filteredModes
      } else {
        delete cfg.modResults.UIBackgroundModes
      }
    }

    if (Array.isArray(cfg.modResults.CFBundleURLTypes)) {
      cfg.modResults.CFBundleURLTypes = cfg.modResults.CFBundleURLTypes.map((entry) => {
        if (!entry || !Array.isArray(entry.CFBundleURLSchemes)) {
          return entry
        }
        return {
          ...entry,
          CFBundleURLSchemes: entry.CFBundleURLSchemes.filter(
            (scheme) => !CONFLICTING_URL_SCHEMES.has(scheme)
          )
        }
      }).filter((entry) => !Array.isArray(entry?.CFBundleURLSchemes) || entry.CFBundleURLSchemes.length > 0)
    }

    return cfg
  })

  config = withXcodeProject(config, (cfg) => {
    const project = cfg.modResults
    const nativeTargets = project.pbxNativeTargetSection()
    const configurations = project.pbxXCBuildConfigurationSection()
    const configLists = project.pbxXCConfigurationList()

    for (const [targetUuid, target] of Object.entries(nativeTargets)) {
      if (typeof target !== 'object' || target.productType !== '"com.apple.product-type.application"') {
        continue
      }
      const configList = configLists[target.buildConfigurationList]
      if (configList && Array.isArray(configList.buildConfigurations)) {
        for (const item of configList.buildConfigurations) {
          const buildConfig = configurations[item.value]
          if (buildConfig && buildConfig.buildSettings) {
            buildConfig.buildSettings.CODE_SIGN_STYLE = 'Automatic'
          }
        }
      }
      const rootProject = project.getFirstProject()?.firstProject
      if (rootProject?.attributes?.TargetAttributes?.[targetUuid]) {
        rootProject.attributes.TargetAttributes[targetUuid].ProvisioningStyle = 'Automatic'
      }
    }
    return cfg
  })

  return config
}
