// Computes a release version that is unique per CI run:
//   <MAJOR.MINOR>.<github.run_number>
//
// The MAJOR.MINOR part is read from module.json's "version" field —
// the patch segment there is intentionally ignored, because the patch
// is managed automatically by the GitHub Actions run number. This
// guarantees that every push to main produces a NEW, strictly
// increasing version (e.g. 0.1.0 -> 0.1.3 -> 0.1.4 ...) instead of
// overwriting an existing release.
//
// To cut a "significant" release (minor/major bump), just raise the
// MAJOR.MINOR portion in module.json (e.g. "0.2.0"); the next run then
// publishes "0.2.<run_number>".
//
// The computed version is written back into module.json so the manifest
// that ships in the release (and that Foundry fetches via the manifest
// URL) carries the exact version matching the git tag. The version is
// also printed to stdout for the workflow step to consume.
var fs = require('fs');
var path = './module.json';

var runNumber = process.env.RUN_NUMBER || process.env.GITHUB_RUN_NUMBER || '0';
// Strip any non-digits just in case the env ever carries something odd.
runNumber = String(runNumber).replace(/[^0-9]/g, '') || '0';

var manifest = JSON.parse(fs.readFileSync(path, 'utf8'));
var base = String(manifest.version || '0.1.0');
var segments = base.split('.');
// Keep the first two segments (MAJOR.MINOR); ignore the rest.
var majorMinor = segments.slice(0, 2).join('.');
if (!majorMinor || majorMinor === '.') {
    majorMinor = '0.1';
}
var version = majorMinor + '.' + runNumber;

manifest.version = version;
fs.writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');

console.log(version);
