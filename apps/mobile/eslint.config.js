const { defineConfig, globalIgnores } = require("eslint/config");
const expo = require("eslint-config-expo/flat");

module.exports = defineConfig([...expo,
  // TypeScript checks this. The rule does not see the enums of expo-notifications, which exist.
  { rules: { "import/namespace": "off" } },
  globalIgnores(["src/lib/api/schema.ts", "android/**", "ios/**", ".expo/**", "dist/**"])]);
