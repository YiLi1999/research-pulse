import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeKeywordWeights, rankPapersByRelevance, scorePaper } from './recommendationScorer.js';

const synonyms = 'machine learning OR neural network';
const score = (rule, title, abstract = '') => scorePaper({ title, abstract }, { [rule]: 1 }).score;

test('alternatives share one weight per field, while separate rules remain additive', () => {
  const paper = { title: 'Machine learning with a neural network', abstract: 'Neural network, machine learning.' };
  const result = scorePaper(paper, { [synonyms]: 2.5 });
  assert.equal(result.score, 7.5);
  assert.equal(result.matched_keywords.length, 1);
  assert.deepEqual(result.matched_keywords[0].hits, { title: 1, abstract: 1 });
  assert.equal(score(synonyms, paper.title), score(synonyms, 'machine learning'));
  assert.equal(score(synonyms, '', paper.abstract), 1);
  assert.equal(score(synonyms, 'neural networks'), 0);
  assert.equal(scorePaper(paper, { 'machine learning': 2.5, 'neural network': 2.5 }).score, 15);
});

test('AND spans fields, and only completed branches can contribute title or abstract points', () => {
  assert.equal(score('qubit AND photon', 'Qubit', 'photon'), 3);
  assert.equal(score('qubit AND photon', 'Qubit'), 0);
  assert.equal(score('qubit AND photon OR atom', 'qubit', 'atom'), 1);
  assert.equal(score('qubit OR photon AND atom', 'qubit'), 2);
  assert.equal(score('(qubit OR photon) AND atom', 'qubit'), 0);
  assert.equal(score('(qubit 或 photon) 与 atom 非 ion', 'atom', 'photon'), 3);
});

test('an exclusion checks both fields and cancels only its own rule', () => {
  const rule = '(' + synonyms + ') AND NOT (survey OR review)';
  const ranked = rankPapersByRelevance([
    { id: 'excluded', title: 'Machine learning', abstract: 'A review' },
    { id: 'included', title: 'Experiment', abstract: 'A neural network' }
  ], { [rule]: 3, review: 1 });
  assert.deepEqual(ranked.map(p => [p.id, p.recommendation.score]), [['included', 3], ['excluded', 1]]);
  assert.equal(score('qubit NOT review', 'review', 'qubit'), 0);
  assert.equal(score('qubit AND NOT review', '', 'qubit'), 1);
  assert.equal(score('qubit AND NOT review OR photon', 'qubit review', 'photon'), 1);
});

test('saved expressions retain their meaning and keep literal operators and legacy symbols', () => {
  const rules = normalizeKeywordWeights({ '"Machine Learning" OR "Neural Network"': 2, '"A OR B"': 1 });
  const restored = normalizeKeywordWeights(JSON.parse(JSON.stringify(rules)));
  assert.deepEqual(restored, rules);
  assert.equal(scorePaper({ title: 'NEURAL network and A' }, restored).score, 4);
  assert.equal(scorePaper({ title: 'A or B' }, restored).score, 2);
  assert.equal(score('(magic)', 'magic'), 0);
  assert.equal(score('C++', 'Using C++'), 2);
});

test('malformed and negative-only expressions fail validation before saving', () => {
  for (const rule of ['qubit OR', 'AND qubit', 'qubit AND OR photon', '(qubit OR photon',
    'qubit OR photon)', 'qubit OR ()', '()', '(qubit', 'qubit)', '"qubit" AND "photon', 'qubit AND NOT', 'NOT review']) {
    assert.throws(() => normalizeKeywordWeights({ [rule]: 1 }), { statusCode: 400 }, rule);
  }
});

test('old literal punctuation loads safely and new input is still validated', () => {
  const saved = normalizeKeywordWeights({ 'spin(': 2, 'theory and experiment': 3 }, { stored: true });
  assert.deepEqual(normalizeKeywordWeights(saved), saved);
  assert.equal(scorePaper({ title: 'spin( theory' }, saved).score, 4);
  assert.throws(() => normalizeKeywordWeights({ 'spin(': 2 }), { statusCode: 400 });
  assert.throws(() => normalizeKeywordWeights({ 'abc OR def': 1, 'abc 或 def': 2 }), { statusCode: 400 });
});

test('nested exclusions and quoted scientific notation retain positive evidence', () => {
  assert.equal(score('"SU(2)" OR qubit', 'SU(2) and qubit'), 2);
  assert.equal(score('atom AND NOT (ion AND trap)', 'atom', 'ion'), 2);
  assert.equal(score('atom AND NOT (ion AND trap)', 'atom trap', 'ion'), 0);
  assert.equal(score('NOT NOT atom', 'atom'), 2);
  assert.equal(score('atom OR NOT ion', 'photon'), 0);
});
