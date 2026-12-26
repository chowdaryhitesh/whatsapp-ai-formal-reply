'use strict';

const { getPublicStyles } = require('../services/prompt-builder');
const { sendJson } = require('../middleware/security');

function handleStyles(_req, res) {
  sendJson(res, 200, {
    ok: true,
    styles: getPublicStyles(),
  });
}

module.exports = { handleStyles };
