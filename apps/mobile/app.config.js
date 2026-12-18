// Dynamic Expo config. Without APP_VARIANT the app.json values are used unchanged,
// so the CI "Pilot" APK and the native support fixture keep their identity.
// APP_VARIANT=production (set by the EAS production profiles in eas.json) builds
// the store/release app with its definitive name and identifiers.
const PRODUCTION_ID = 'com.predibeacon.mlivretrabalho';

module.exports = ({config}) => {
  if (process.env.APP_VARIANT !== 'production') return config;

  const projectId = process.env.EAS_PROJECT_ID;
  return {
    ...config,
    name: 'MLivreTrabalho',
    android: {
      ...config.android,
      package: PRODUCTION_ID,
    },
    ios: {
      ...config.ios,
      bundleIdentifier: PRODUCTION_ID,
      supportsTablet: false,
      infoPlist: {
        ...(config.ios && config.ios.infoPlist),
        ITSAppUsesNonExemptEncryption: false,
        NSLocationWhenInUseUsageDescription:
          'Permita que o MLivreTrabalho use sua localização durante o check-in e check-out.',
      },
    },
    extra: {
      ...config.extra,
      ...(projectId ? {eas: {projectId}} : {}),
    },
    ...(projectId ? {owner: process.env.EAS_PROJECT_OWNER || config.owner} : {}),
  };
};
