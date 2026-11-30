// Reads the version field from module.json so the workflow can tag the
// release with the exact version declared in the manifest.
var fs = require('fs');
var manifest = JSON.parse(fs.readFileSync('./module.json', 'utf8'));
console.log(manifest.version);
