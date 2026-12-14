module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  globalSetup: './globalSetup.js',
  testMatch: ['<rootDir>/src/**/*.test.ts'],
};
