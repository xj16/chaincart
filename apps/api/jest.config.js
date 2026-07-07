/**
 * Root Jest config used for the combined coverage run (`npm run test:cov`).
 *
 * It runs BOTH the unit specs (src/**.spec.ts) and the e2e specs
 * (test/**.e2e-spec.ts) as separate projects, then reports a single coverage
 * number across the whole API — controllers and the validation/webhook wiring
 * are exercised by the e2e suite, so a unit-only number understates coverage.
 */
module.exports = {
  rootDir: '.',
  coverageDirectory: '<rootDir>/coverage',
  collectCoverageFrom: [
    'src/**/*.(t|j)s',
    '!src/**/*.module.ts',
    '!src/main.ts',
  ],
  coverageReporters: ['text', 'text-summary', 'lcov', 'json-summary'],
  projects: [
    {
      displayName: 'unit',
      testEnvironment: 'node',
      rootDir: '.',
      testMatch: ['<rootDir>/src/**/*.spec.ts'],
      transform: { '^.+\\.(t|j)s$': 'ts-jest' },
      setupFiles: ['<rootDir>/test/jest-setup.ts'],
    },
    {
      displayName: 'e2e',
      testEnvironment: 'node',
      rootDir: '.',
      testMatch: ['<rootDir>/test/**/*.e2e-spec.ts'],
      transform: { '^.+\\.(t|j)s$': 'ts-jest' },
      setupFiles: ['<rootDir>/test/jest-setup.ts'],
      moduleNameMapper: { '^src/(.*)$': '<rootDir>/src/$1' },
    },
  ],
};
