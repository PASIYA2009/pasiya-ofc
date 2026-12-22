import assert from 'node:assert/strict';
import endpoints from '../scrapers/cinesubz.js';

const sampleMp4 = 'https://drive3.csplayer2.space/yyWcwGYFD5ZDoDdXlEuGRPwzbFucBh6YAN6zz5w8RpBTY2tjA-xMsmD9aA1wqBi1zdOPcIlmBCXIMnPXpb8rJDeCsdObhqwScZHhy4nBHVfvHenDMu9OrRe1_FmR0WpK_kDoEQWkiap4H7qqMbUDnaCht46izw7-dZwp1NqcxCI2nlKbrdmbRy6oz1e9iJIB3TDECHfP6fCj2eQBGg.mp4';
const gateUrl = 'https://cinesubz.net/zt-links/pd6mk78ecv/';
const direct = endpoints.find((x) => x.path === '/api/cinesubz/direct-download');
const servers = endpoints.find((x) => x.path === '/api/cinesubz/dl-drive-server');
const driveToDirect = endpoints.find((x) => x.path === '/api/cinesubz/dl-drive-to-direct');

const directResult = await direct.run({ url: sampleMp4 });
assert.equal(directResult.result.directDownload, sampleMp4);
assert.equal(directResult.result.downloadUrl, sampleMp4);
assert.equal(directResult.result.isDirect, true);

const serverResult = await servers.run({ url: sampleMp4 });
assert.equal(serverResult.directCount, 1);
assert.equal(serverResult.directLinks[0].url, sampleMp4);

const converted = await driveToDirect.run({ url: sampleMp4 });
assert.equal(converted.result.directDownload, sampleMp4);

assert.equal(direct.params[0].example, gateUrl);
assert.equal(servers.params[0].example, gateUrl);
console.log('CineSubz direct-download tests passed.');
