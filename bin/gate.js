#!/usr/bin/env node
'use strict';
// Prints go=true/false for the workflow: before installing the browser, is there anything to do?
const fs = require('fs');
const { decide } = require('../lib/gate');
const kind = process.argv[2];
if (!['story', 'carousel'].includes(kind)) { console.error('usage: gate.js story|carousel'); process.exit(2); }
const d = decide(kind);
console.log(`${kind} ${d.today} ${String(d.now.hour).padStart(2, '0')}:${String(d.now.minute).padStart(2, '0')} Dublin, ${d.live ? 'LIVE' : 'dry run'}: ${d.go ? 'going ahead' : d.reason}`);
if (!d.go && process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${d.reason}\n`);
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `go=${d.go}\n`);
