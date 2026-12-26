'use strict';

const { createApp } = require('./app');
const { createProvider } = require('./services/providers');

const { server, config } = createApp();

server.listen(config.port, config.host, () => {
  let configured = false;
  let model = '';
  try {
    const provider = createProvider(config.aiProvider, config);
    configured = provider.isConfigured();
    model = provider.defaultModel || '';
  } catch {
    configured = false;
  }

  // Startup banner intentionally omits all API keys and secret tokens.
  console.log(
    `[whatsapp-ai-formal-reply] Backend listening on http://${config.host}:${config.port} ` +
    `(provider=${config.aiProvider}, model=${model || 'unset'}, configured=${configured})`
  );
});

function shutdown(signal) {
  console.log(`[whatsapp-ai-formal-reply] Received ${signal}, shutting down...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
