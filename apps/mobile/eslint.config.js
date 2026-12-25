const { defineConfig, globalIgnores } = require("eslint/config");
const expo = require("eslint-config-expo/flat");

module.exports = defineConfig([...expo, globalIgnores(["src/lib/api/schema.ts", "android/**", "ios/**", ".expo/**", "dist/**"])]);
