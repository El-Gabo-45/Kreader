module.exports = {
  env: {
    browser: true,
    es2022: true,
    node: true,
  },
  extends: ["eslint:recommended", "plugin:@typescript-eslint/recommended"],
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: "module",
  },
  plugins: ["vitest"],
  rules: {
    // Estilo
    indent: ["error", 2],
    quotes: ["error", "single"],
    semi: ["error", "always"],
    "comma-dangle": ["error", "only-multiline"],
    "eol-last": ["error", "always"],

    // Buenas prácticas
    "no-console": ["warn", { allow: ["error", "warn"] }],
    "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    "no-empty": ["error", { allowEmptyCatch: true }],
    "no-var": "error",
    "prefer-const": "error",
    "no-prototype-builtins": "error",

    // Tests
    "vitest/no-focused-tests": "error",
    "vitest/no-conditional-tests": "warn",
    "vitest/prefer-expect-assertions": "warn",

    // Complejidad
    "max-lines-per-function": ["warn", { max: 50 }],
    "max-params": ["warn", { max: 4 }],
    complexity: ["warn", { max: 10 }],
  },
  ignorePatterns: ["node_modules/", "dist/", "build/", "public/", "*.config.js"],
};
