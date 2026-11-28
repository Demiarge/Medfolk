// Signs release builds with keystore/ (kept out of git, see keystore/keystore.properties).
// Without that folder, release builds fall back to the debug key so a fresh clone still builds.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// medfolk-release-signing';
const DEBUG_LINE = 'signingConfig signingConfigs.debug';
const RELEASE_LINE =
  'signingConfig medfolkSigningFile.exists() ? signingConfigs.release : signingConfigs.debug';

const LOAD = `${MARK}
def medfolkSigningFile = rootProject.file('../keystore/keystore.properties')
def medfolkSigning = new Properties()
if (medfolkSigningFile.exists()) {
    medfolkSigningFile.withInputStream { medfolkSigning.load(it) }
}
`;

const RELEASE_CONFIG = `        release {
            if (medfolkSigningFile.exists()) {
                storeFile rootProject.file('../keystore/' + medfolkSigning['storeFile'])
                storePassword medfolkSigning['storePassword']
                keyAlias medfolkSigning['keyAlias']
                keyPassword medfolkSigning['keyPassword']
            }
        }
`;

function apply(gradle) {
  if (gradle.includes(MARK)) return gradle;
  let out = gradle.replace(/\nandroid \{/, `\n${LOAD}\nandroid {`);
  out = out.replace(/signingConfigs \{\n/, (m) => `${m}${RELEASE_CONFIG}`);
  // Only the release build type: signingConfigs also has a `release {` now, so look for it
  // after `buildTypes {`, then take the first signingConfig line inside it.
  const types = out.indexOf('buildTypes {');
  const release = types < 0 ? -1 : out.indexOf('release {', types);
  const line = release < 0 ? -1 : out.indexOf(DEBUG_LINE, release);
  if (line >= 0) out = out.slice(0, line) + RELEASE_LINE + out.slice(line + DEBUG_LINE.length);
  if (!out.includes(RELEASE_LINE)) {
    throw new Error('with-release-signing: build.gradle layout changed; update the plugin');
  }
  return out;
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    mod.modResults.contents = apply(mod.modResults.contents);
    return mod;
  });
};

module.exports.applySigning = apply;
