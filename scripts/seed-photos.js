'use strict';

/**
 * Donation photos for seeded sample offers.
 *
 * The browser normally downscales uploads and stores them as inline data URLs.
 * Seeded offers use compressed local photographs so a fresh database still
 * shows real imagery without calling an external image host.
 */

const fs = require('fs');
const path = require('path');

const PHOTO_DIR = path.join(__dirname, '..', 'web', 'public', 'images', 'seed');
const PHOTO_FILES = ['seed-1.jpg', 'seed-2.jpg', 'seed-3.jpg', 'seed-4.jpg'];
const cache = new Map();

function donationPhoto({ index = 0 } = {}) {
  const file = PHOTO_FILES[Math.abs(Number(index) || 0) % PHOTO_FILES.length];
  if (!cache.has(file)) {
    const bytes = fs.readFileSync(path.join(PHOTO_DIR, file));
    cache.set(file, `data:image/jpeg;base64,${bytes.toString('base64')}`);
  }
  return cache.get(file);
}

module.exports = { donationPhoto };
