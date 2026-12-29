// Windows: the object files of the native code have paths of more than 260 characters. The ninja of CMake 3.22.1, Android's default,
// stops there. That of 3.31.6 does not. Install it once: sdkmanager "cmake;3.31.6"
const { withAppBuildGradle } = require("expo/config-plugins");

const line = '    externalNativeBuild { cmake { version = "3.31.6" } }';

module.exports = function withLongPaths(config) {
  return withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes(line)) {
      const before = mod.modResults.contents;
      mod.modResults.contents = before.replace(/^android \{$/m, `android {\n${line}`);
      if (mod.modResults.contents === before) throw new Error("app/build.gradle has no android block");
    }
    return mod;
  });
};
