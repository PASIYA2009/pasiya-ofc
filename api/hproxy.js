import h from '../site/hproxy.js';
export default { fetch: (request) => h(request, '/bot/config.js') };
