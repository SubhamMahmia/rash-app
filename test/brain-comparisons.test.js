'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { comparisonTopics } = require('../smart-recall');

test('splits independent evidence targets rather than searching for both together', () => {
  assert.deepEqual(comparisonTopics('Compare the saved Python and React learning resources.'), ['python', 'react']);
  assert.deepEqual(comparisonTopics('Compare the two saved learning resources about Python and React.'), ['python', 'react']);
  assert.deepEqual(comparisonTopics('Compare the saved web pages about photosynthesis and chess.'), ['photosynthesis', 'chess']);
  assert.deepEqual(comparisonTopics('Compare my two saved purchase-related documents, laptop recommendations and tax receipt.'), ['laptop recommendations', 'tax receipt']);
});

test('does not force the comparison route for regular requests', () => {
  assert.equal(comparisonTopics('Where did I put my React assignment?'), null);
  assert.equal(comparisonTopics('Show me last 3 files'), null);
  assert.equal(comparisonTopics('Compare the saved React documentation.'), null);
  assert.equal(comparisonTopics('Compare X and X'), null);
});
