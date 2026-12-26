'use strict';

module.exports = {
  test: {
    globals: true,
    include: ['tests/unit/**/*.test.js', 'tests/integration/**/*.test.js'],
    testTimeout: 15000,
    clearMocks: true,
  },
};
