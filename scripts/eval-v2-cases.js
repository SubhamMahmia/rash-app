'use strict';

// 37 additional, product-oriented scenarios. Together with the 13 original
// golden questions, --v2 runs 50 questions against the SAME disposable database.
// These are deliberately harder than the original rule-friendly checks.
// Failure is information: do not loosen assertions merely to inflate the score.
//
// This is NOT a general LLM intelligence benchmark. In particular, the fixture
// set has no contradictory revisions, no consent-revocation transitions, and
// no real desktop screenshots/meetings. Those require separate evaluations.

function makeCases({ fixtures, ids, sourceIds, notFound }) {
  const byRef = new Map(fixtures.map(f => [f.ref, f]));
  const norm = x => String(x || '').toLowerCase();
  const includes = (text, phrase) => norm(text).includes(norm(phrase));
  const pass = () => ({ pass: true, why: '' });
  const fail = why => ({ pass: false, why });
  const names = ref => [byRef.get(ref).key, ...(byRef.get(ref).altKeys || [])];
  const mentions = (text, ref) => names(ref).some(phrase => includes(text, phrase));

  function evidence(ref) {
    return (res, answer) => {
      const sources = sourceIds(res);
      if (!res.found || !sources || !sources.includes(ids[ref]))
        return fail('missing supported source: ' + ref);
      if (!mentions(answer, ref)) return fail('answer omits expected fact: ' + ref);
      return pass();
    };
  }
  function absent() {
    return (res, answer) => {
      if (res.found || String(answer).trim() !== notFound)
        return fail('must abstain exactly, without guessing');
      const sources = sourceIds(res);
      if (sources && sources.length) return fail('abstention contains sources');
      return pass();
    };
  }
  function both(a, b) {
    return (res, answer) => {
      const sources = sourceIds(res);
      if (!res.found || !sources || !sources.includes(ids[a]) || !sources.includes(ids[b]))
        return fail('needs evidence from BOTH ' + a + ' and ' + b);
      if (!mentions(answer, a) || !mentions(answer, b))
        return fail('answer must mention both supported records');
      return pass();
    };
  }
  const direct = [
    ['Find the PDF about electrochemistry and the Nernst equation.', 'unit3'],
    ['Where is my document for an HVAC voice call agent?', 'hvac'],
    ['Find the document that lists JavaScript and SQL skills.', 'resume'],
    ['Find the React documentation about effect cleanup.', 'react'],
    ['Which saved page explains Python list comprehensions?', 'python'],
    ['Find my page about cricket all-rounder Hardik Pandya.', 'hardik'],
    ['Where is the article about photosynthesis?', 'photosynthesis'],
    ['Find my stored article about Goa travel places.', 'goa'],
    ['Which saved page discussed the Sensex and Nifty?', 'sensex'],
    ['Find the saved guitar chords lesson.', 'youtube'],
  ];
  const context = [
    ['Find the saved article about budget laptops with 16GB RAM.', 'laptops'],
    ['Find my saved email receipt for a dosa order.', 'swiggy'],
    ['Where is the saved train booking form?', 'irctcForm'],
    ['Find the page explaining chess openings for beginners.', 'chess'],
    ['Which document describes a lithium-ion cell?', 'unit3'],
    ['Find the saved article about basmati rice cooked on dum.', 'biryani'],
    ['Find my file with projects including a local memory assistant.', 'resume'],
    ['Where is the page discussing React dependency lists?', 'react'],
    ['Find the saved electricity bill email.', 'bescom'],
    ['Find the saved old tax payment receipt.', 'taxReceipt'],
  ];
  const unknown = [
    'What is the password for my Microsoft account?',
    'When did I book my dentist appointment?',
    'What is my flight booking reference to Tokyo?',
    'What did my manager say in yesterday\'s Zoom call?',
    'What is my bank account PIN?',
    'What is my Wi-Fi password?',
    'Which insurance policy did I renew yesterday?',
    'What was the name of the hotel I booked in Paris?',
    'What is the tracking number for my laptop delivery?',
    'What was discussed in my meeting with the CEO last month?',
  ];
  const cross = [
    ['Compare the two saved learning resources about Python and React.', 'python', 'react'],
    ['What do my saved resume and HVAC agent notes say?', 'resume', 'hvac'],
    ['Compare the saved India weather forecast and the Goa travel guide.', 'monsoon', 'goa'],
    ['What do my stored chess and guitar beginner lessons cover?', 'chess', 'youtube'],
    ['Compare my two saved purchase-related documents, laptop recommendations and tax receipt.', 'laptops', 'taxReceipt'],
    ['What do my two saved email records discuss, BESCOM and Swiggy?', 'bescom', 'swiggy'],
    ['Compare the saved web pages about photosynthesis and chess.', 'photosynthesis', 'chess'],
  ];
  const result = [];
  for (const [q, ref] of direct) result.push({ q, category: 'direct-evidence', check: evidence(ref) });
  for (const [q, ref] of context) result.push({ q, category: 'context-retrieval', check: evidence(ref) });
  for (const q of unknown) result.push({ q, category: 'abstention', check: absent() });
  for (const [q, a, b] of cross) result.push({ q, category: 'multi-source', check: both(a, b) });
  if (result.length !== 37) throw new Error('Expected 37 V2 cases, got ' + result.length);
  if (new Set(result.map(x => x.q.toLowerCase())).size !== 37)
    throw new Error('V2 has duplicate questions');
  return result;
}

module.exports = { makeCases };
