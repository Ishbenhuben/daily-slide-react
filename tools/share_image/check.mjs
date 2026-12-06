// Checks the link preview image before it ships: the local PNG, and the
// shareImageUrl each entrypoint in devvit.json points at.
//
//   node tools/share_image/check.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const WIDTH = 1200;
const HEIGHT = 630;
// WhatsApp drops previews over roughly 300 KB; others allow more.
const MAX_BYTES = 300 * 1024;

let failed = false;
const report = (ok, message) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${message}`);
  failed ||= !ok;
};

/** Width and height from a PNG's IHDR chunk. */
function pngSize(bytes) {
  const isPng =
    bytes.length > 24 &&
    bytes.readUInt32BE(0) === 0x89504e47 &&
    bytes.toString('ascii', 12, 16) === 'IHDR';
  return isPng
    ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
    : undefined;
}

function checkImage(label, bytes) {
  const size = pngSize(bytes);
  report(size !== undefined, `${label} is a PNG`);
  if (size) {
    report(
      size.width === WIDTH && size.height === HEIGHT,
      `${label} is ${size.width}×${size.height} (want ${WIDTH}×${HEIGHT})`
    );
  }
  report(
    bytes.length <= MAX_BYTES,
    `${label} is ${Math.round(bytes.length / 1024)} KB (max ${MAX_BYTES / 1024} KB)`
  );
  return bytes;
}

const local = checkImage(
  'assets/share-image.png',
  readFileSync(join(root, 'assets/share-image.png'))
);

const config = JSON.parse(readFileSync(join(root, 'devvit.json'), 'utf8'));
const urls = new Set();
for (const [name, entry] of Object.entries(config.post?.entrypoints ?? {})) {
  const url = entry.styles?.shareImageUrl;
  report(url !== undefined, `entrypoint "${name}" sets shareImageUrl`);
  if (url) {
    urls.add(url);
  }
}

for (const url of urls) {
  report(url.startsWith('https://'), `${url} is HTTPS`);
  const response = await fetch(url).catch((error) => error);
  if (!(response instanceof Response) || !response.ok) {
    report(
      false,
      `${url} loads (${response.status ?? response.message}); push assets/share-image.png first`
    );
    continue;
  }
  report(
    response.headers.get('content-type') === 'image/png',
    `${url} is served as ${response.headers.get('content-type')}`
  );
  const remote = checkImage(url, Buffer.from(await response.arrayBuffer()));
  report(
    remote.equals(local),
    `${url} matches the local image${remote.equals(local) ? '' : ' (push the latest one)'}`
  );
}

process.exitCode = failed ? 1 : 0;
