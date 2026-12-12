'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const names = require('../lib/names');

test('venues.json: the three starting names, applied with or without ", Dublin"', () => {
  const map = names.loadVenues();
  assert.strictEqual(names.displayVenue(map, '3Olympia Theatre, Dublin'), 'Olympia Theatre');
  assert.strictEqual(names.displayVenue(map, 'Whelans, Dublin'), "Whelan's");
  assert.strictEqual(names.displayVenue(map, 'Upstairs At Whelans'), "Upstairs at Whelan's");
  assert.strictEqual(names.displayVenue(map, 'Vicar Street, Dublin'), 'Vicar Street');
});

test('venues.json: an empty display name stops the run', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'v-')), 'v.json');
  fs.writeFileSync(f, JSON.stringify({ names: { X: '' } }));
  assert.throws(() => names.loadVenues(f), /needs a display name/);
});

test('odd venue names: leading digits, ALL CAPS, sponsor prefix; mapped ones are not reported', () => {
  assert.strictEqual(names.oddVenue('3Arena'), 'leading digits');
  assert.strictEqual(names.oddVenue('BELLOBAR'), 'ALL CAPS');
  assert.strictEqual(names.oddVenue('Bord Gáis Energy Theatre'), 'sponsor prefix');
  assert.strictEqual(names.oddVenue('Vicar Street'), null);
  assert.strictEqual(names.oddVenue('The Academy'), null);
  const map = names.loadVenues();
  const odd = names.oddVenues(map, [{ v: '3Olympia Theatre, Dublin' }, { v: '3Arena, Dublin' }, { v: '9Lives Bar, Dublin' }, { v: '9Lives Bar' }, { v: 'Vicar Street' }]);
  assert.deepStrictEqual(odd, [{ name: '9Lives Bar', why: 'leading digits' }]);   // 3Olympia and 3Arena are in venues.json
});

test('titles: tails repeating the venue, a date or Live/Tour are dropped', () => {
  const t = (n, v) => names.displayTitle(n, [v]);
  assert.strictEqual(t('Paddy Casey & Mundy - Fitzpatrick Castle - Dec 12th', 'Fitzpatrick Castle Hotel'), 'Paddy Casey & Mundy');
  assert.strictEqual(t('Picturehouse Live in Lucan - Dec 12', "Courtney's of Lucan"), 'Picturehouse Live in Lucan');
  assert.strictEqual(t("Razorlight - 'America' 20th Anniversary Tour", 'Olympia Theatre'), 'Razorlight');
  assert.strictEqual(t('Band | Live at Whelans', "Whelan's"), 'Band');
  assert.strictEqual(t('Band - Saturday 14/03', 'X'), 'Band');
  assert.strictEqual(t('Roll With It - The Ultimate Oasis Tribute Doors 730pm', 'Abbey Tavern'), 'Roll With It - The Ultimate Oasis Tribute');
  // kept: the tail says something else
  assert.strictEqual(t('Celine Byrne - a Christmas Celebration', 'Bord Gáis Energy Theatre'), 'Celine Byrne - a Christmas Celebration');
  assert.strictEqual(t('Roll With It - The Ultimate Oasis Tribute', 'Abbey Tavern'), 'Roll With It - The Ultimate Oasis Tribute');
  // never empty
  assert.strictEqual(t('Live', 'X'), 'Live');
  assert.strictEqual(t('Tour - 2027', 'X'), 'Tour');
});

test('"with guests X" short form, only offered when there is one', () => {
  assert.strictEqual(names.shortTitle('Beoga with guests Aldoc'), 'Beoga');
  assert.strictEqual(names.shortTitle('Beoga with special guest MayKay'), 'Beoga');
  assert.strictEqual(names.shortTitle('Beoga'), null);
});

test('forDisplay: copies, with display venue and title', () => {
  const src = [{ n: 'Act - Live at Whelans', v: 'Whelans, Dublin' }];
  const [g] = names.forDisplay(names.loadVenues(), src);
  assert.strictEqual(g.v, "Whelan's");
  assert.strictEqual(g.title, 'Act');
  assert.strictEqual(src[0].v, 'Whelans, Dublin');
});

test('title rules do not over-reach', () => {
  const t = (n, v = 'X') => names.displayTitle(n, [v]);
  assert.strictEqual(t('The Doors 2026'), 'The Doors 2026');
  assert.strictEqual(t('Red Door 10'), 'Red Door 10');
  assert.strictEqual(t('Band - 10th Anniversary'), 'Band - 10th Anniversary');
  assert.strictEqual(t('Band - Mid-May Show'), 'Band - Mid-May Show');
  assert.strictEqual(t('Band - Sun Kil Moon', 'Whelan\'s'), 'Band - Sun Kil Moon');
  assert.strictEqual(t('Band - Club', "The Workman's Club"), 'Band - Club');
  assert.strictEqual(t('Band - Workmans Club', "The Workman's Club"), 'Band');
  assert.strictEqual(t('Band - 12-14 May'), 'Band');
  assert.strictEqual(t('Act - Doors 8pm - Whelans', "Whelan's"), 'Act');
  assert.strictEqual(t('Act (Doors: 7:30pm)'), 'Act');
  assert.strictEqual(t('Act - Doors 8pm 🎸'), 'Act');
  assert.strictEqual(t('Act Name - 🔥'), 'Act Name');
  assert.strictEqual(t('Act 🇮🇪 👍🏽'), 'Act');
  assert.strictEqual(names.displayTitle(undefined), '');
});

test('"with guests" short form handles punctuation and brackets', () => {
  assert.strictEqual(names.shortTitle('Band, with special guest X'), 'Band');
  assert.strictEqual(names.shortTitle('Band - with guests X'), 'Band');
  assert.strictEqual(names.shortTitle('Band (with special guest X)'), 'Band');
  assert.strictEqual(names.shortTitle('Band with very special guest X'), 'Band');
  assert.strictEqual(names.shortTitle('Band '), null);
});

test('odd venue checks trim and see accented capitals', () => {
  assert.strictEqual(names.oddVenue('  3Arena'), 'leading digits');
  assert.strictEqual(names.oddVenue('Éire Óg'), null);
  assert.strictEqual(names.oddVenue('ÉIRE ÓG'), 'ALL CAPS');
});
