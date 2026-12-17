const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

const STORAGE_MESSAGE = 'O token fica só no TokenVault e os dados ficam só no LocalStore.';

module.exports = defineConfig([
  expoConfig,
  { ignores: ['dist-*/**', '.expo/**', 'node_modules/**', 'src/api/schema.d.ts'] },
  {
    // Código do aplicativo: nada em armazenamento aberto e nada em log.
    files: ['app/**/*.{ts,tsx}', 'src/**/*.{ts,tsx}'],
    ignores: ['**/*.spec.{ts,tsx}'],
    rules: {
      'no-console': 'error',
      'no-restricted-imports': ['error', {
        paths: [{ name: 'expo-sqlite/kv-store', message: STORAGE_MESSAGE }, { name: 'expo-sqlite/localStorage/install', message: STORAGE_MESSAGE }],
        patterns: [{ group: ['*async-storage*', '@*/async-storage'], message: STORAGE_MESSAGE }],
      }],
      'no-restricted-globals': ['error', { name: 'localStorage', message: STORAGE_MESSAGE }, { name: 'sessionStorage', message: STORAGE_MESSAGE }],
      'no-restricted-properties': ['error',
        { object: 'window', property: 'localStorage', message: STORAGE_MESSAGE },
        { object: 'window', property: 'sessionStorage', message: STORAGE_MESSAGE },
        { object: 'globalThis', property: 'localStorage', message: STORAGE_MESSAGE },
        { object: 'globalThis', property: 'sessionStorage', message: STORAGE_MESSAGE }],
    },
  },
]);
