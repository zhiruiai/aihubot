'use strict';
const photometry = require('./photometry.cjs');
const slides = require('./slides.cjs');
const review = require('./review.cjs');

function reviewScript() {
  return (
    '(async (input) => (' +
    review.toString() +
    ')(input, (' +
    photometry.toString() +
    ')(), (' +
    slides.toString() +
    ')(input.language === "en")))'
  );
}
module.exports = { reviewScript };
