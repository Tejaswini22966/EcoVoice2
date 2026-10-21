// test-audit.js — Comprehensive verification of all 10 critical EcoVoice audit points
const http = require('http');

const BASE = 'http://localhost:3000';

function req(path, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE);
    const opts = {
      method: options.method || 'GET',
      headers: options.headers || {},
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search
    };
    if (body && typeof body === 'object') {
      body = JSON.stringify(body);
      opts.headers['Content-Type'] = 'application/json';
    }
    const r = http.request(opts, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch (e) { json = data; }
        resolve({ status: res.statusCode, headers: res.headers, data: json });
      });
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

async function runTests() {
  console.log('🧪 Starting EcoVoice Comprehensive Audit Verification...\n');
  const results = {};

  // ----------------------------------------------------
  // TEST 1: Map search coordinates & report creation
  // ----------------------------------------------------
  try {
    console.log('--- TEST 1: Map search coordinates in report creation ---');
    const createRes = await req('/report', { method: 'POST' }, {
      title: 'Chemical Effluent in Mula-Mutha River',
      description: 'Industrial discharge observed near Bund Garden bridge.',
      category: 'water_pollution',
      userEmail: 'citizen@ecovoice.org',
      locality: 'Bund Garden',
      city: 'Pune',
      state: 'Maharashtra',
      issueLatitude: 18.5362,
      issueLongitude: 73.8789
    });
    const rep = createRes.data.report;
    const test1Pass = (
      createRes.status === 201 &&
      rep.issueLatitude === 18.5362 &&
      rep.issueLongitude === 73.8789 &&
      rep.locality === 'Bund Garden' &&
      rep.city === 'Pune'
    );
    results['1_map_search_coordinates'] = {
      passed: test1Pass,
      details: test1Pass
        ? `Report created with exact coordinates (${rep.issueLatitude}, ${rep.issueLongitude}) and locality (${rep.locality}, ${rep.city})`
        : `Failed to set coordinates correctly: ${JSON.stringify(createRes.data)}`
    };
    console.log(test1Pass ? '✅ TEST 1 PASSED' : '❌ TEST 1 FAILED');
    var testReportId = rep._id;
  } catch (err) {
    results['1_map_search_coordinates'] = { passed: false, details: err.message };
    console.error('❌ TEST 1 FAILED:', err);
  }

  // ----------------------------------------------------
  // TEST 2: Voting up to 11 votes and authority escalation
  // ----------------------------------------------------
  try {
    console.log('\n--- TEST 2: Voting up to 11 votes & authority escalation ---');
    let finalVoteCount = 0;
    let finalEscalated = false;
    for (let i = 1; i <= 11; i++) {
      const voteRes = await req(`/vote/${testReportId}`, { method: 'POST' }, {
        userEmail: `voter_${i}@pune-citizens.org`
      });
      if (voteRes.status === 200) {
        finalVoteCount = voteRes.data.votes;
        finalEscalated = voteRes.data.escalated;
      }
    }

    // Now query reports as worker (authority dashboard)
    const authRes = await req('/reports?userRole=worker');
    const foundInAuth = (authRes.data || []).find(r => r._id === testReportId);
    const test2Pass = (
      finalVoteCount === 11 &&
      finalEscalated === true &&
      foundInAuth &&
      foundInAuth.escalated === true &&
      foundInAuth.votes === 11 &&
      foundInAuth.escalatedToMunicipalCorp.includes('Pune Municipal Corporation')
    );

    results['2_authority_dashboard_11_votes'] = {
      passed: test2Pass,
      details: test2Pass
        ? `Report reached 11 votes, escalated=true, escalatedTo='${foundInAuth.escalatedToMunicipalCorp}', visible in worker feed`
        : `Failed: votes=${finalVoteCount}, escalated=${finalEscalated}`
    };
    console.log(test2Pass ? '✅ TEST 2 PASSED' : '❌ TEST 2 FAILED');
  } catch (err) {
    results['2_authority_dashboard_11_votes'] = { passed: false, details: err.message };
    console.error('❌ TEST 2 FAILED:', err);
  }

  // ----------------------------------------------------
  // TEST 3: Authority report details display correct location
  // ----------------------------------------------------
  try {
    console.log('\n--- TEST 3: Authority report details display location ---');
    const repRes = await req(`/report/${testReportId}`);
    const r = repRes.data;
    const test3Pass = (
      r.locality === 'Bund Garden' &&
      r.city === 'Pune' &&
      r.state === 'Maharashtra' &&
      r.issueLatitude === 18.5362 &&
      r.issueLongitude === 73.8789 &&
      r.escalatedToMunicipalCorp === 'Pune Municipal Corporation'
    );
    results['3_authority_report_location'] = {
      passed: test3Pass,
      details: test3Pass
        ? `Location matches: Bund Garden, Pune, Maharashtra (${r.issueLatitude}, ${r.issueLongitude})`
        : `Location mismatch: ${JSON.stringify(r)}`
    };
    console.log(test3Pass ? '✅ TEST 3 PASSED' : '❌ TEST 3 FAILED');
  } catch (err) {
    results['3_authority_report_location'] = { passed: false, details: err.message };
    console.error('❌ TEST 3 FAILED:', err);
  }

  // ----------------------------------------------------
  // TEST 4: Upvote deduplication & non-duplicated escalation
  // ----------------------------------------------------
  try {
    console.log('\n--- TEST 4: Duplicate upvote rejection ---');
    // Try to vote again with voter_1
    const dupRes = await req(`/vote/${testReportId}`, { method: 'POST' }, {
      userEmail: 'voter_1@pune-citizens.org'
    });
    // Check votes did not increase
    const checkRes = await req(`/report/${testReportId}`);
    const test4Pass = (
      dupRes.status === 400 &&
      dupRes.data.message.includes('already upvoted') &&
      checkRes.data.votes === 11
    );
    results['4_upvote_deduplication'] = {
      passed: test4Pass,
      details: test4Pass
        ? `Duplicate vote correctly rejected with 400 ('${dupRes.data.message}'). Vote count remained 11.`
        : `Duplicate vote was allowed or wrong response: ${dupRes.status} ${JSON.stringify(dupRes.data)}`
    };
    console.log(test4Pass ? '✅ TEST 4 PASSED' : '❌ TEST 4 FAILED');
  } catch (err) {
    results['4_upvote_deduplication'] = { passed: false, details: err.message };
    console.error('❌ TEST 4 FAILED:', err);
  }

  // ----------------------------------------------------
  // TEST 5: Community messages persistence on refresh
  // ----------------------------------------------------
  try {
    console.log('\n--- TEST 5: Community messages persistence ---');
    const msgRes = await req('/community/messages', { method: 'POST' }, {
      senderEmail: 'citizen@ecovoice.org',
      senderName: 'Aarav Sharma',
      senderRole: 'citizen',
      message: 'Citizen vigilance group active near Mutha river clean-up drive this Sunday!',
      locality: 'Pune Central'
    });
    // Refresh (GET)
    const getMsgs = await req('/community/messages');
    const foundMsg = (getMsgs.data || []).find(m => m.message.includes('Mutha river clean-up drive'));
    const test5Pass = (
      msgRes.status === 201 &&
      foundMsg !== undefined &&
      foundMsg.senderName === 'Aarav Sharma'
    );
    results['5_community_messages_persistence'] = {
      passed: test5Pass,
      details: test5Pass
        ? `Message persisted in MongoDB and retrieved on fresh GET /community/messages (Total stored: ${getMsgs.data.length})`
        : `Failed to retrieve persisted message: ${JSON.stringify(getMsgs.data)}`
    };
    console.log(test5Pass ? '✅ TEST 5 PASSED' : '❌ TEST 5 FAILED');
  } catch (err) {
    results['5_community_messages_persistence'] = { passed: false, details: err.message };
    console.error('❌ TEST 5 FAILED:', err);
  }

  // ----------------------------------------------------
  // TEST 6: E-Waste lifecycle persistence (pending -> accepted -> collected -> recycled)
  // ----------------------------------------------------
  try {
    console.log('\n--- TEST 6: E-Waste lifecycle persistence ---');
    // Create new e-waste request
    const ewRes = await req('/ewaste/request', { method: 'POST' }, {
      itemType: 'Smartphone & Li-Ion Batteries',
      category: 'consumer_electronics',
      quantity: 3,
      condition: 'damaged',
      address: 'Flat 402, Shivajinagar, Pune',
      preferredDate: '2026-10-25',
      citizenEmail: 'citizen@ecovoice.org',
      citizenName: 'Aarav Sharma',
      citizenPhone: '9876543210'
    });
    const ewId = ewRes.data.request._id;

    // Accept by certified handler
    const acceptRes = await req(`/ewaste/accept/${ewId}`, { method: 'POST' }, {
      handlerEmail: 'handler@ecorecycle.com',
      handlerName: 'EcoRecycle Solutions',
      role: 'ewaste_handler'
    });

    // Collect
    const collectRes = await req(`/ewaste/collect/${ewId}`, { method: 'POST' }, {
      handlerEmail: 'handler@ecorecycle.com',
      role: 'ewaste_handler'
    });

    // Recycle
    const recycleRes = await req(`/ewaste/recycle/${ewId}`, { method: 'POST' }, {
      handlerEmail: 'handler@ecorecycle.com',
      role: 'ewaste_handler'
    });

    // Query persistence from DB
    const myEWaste = await req('/ewaste/my-requests?citizenEmail=citizen@ecovoice.org');
    const savedItem = (myEWaste.data || []).find(x => x._id === ewId);

    const test6Pass = (
      acceptRes.status === 200 &&
      collectRes.status === 200 &&
      recycleRes.status === 200 &&
      savedItem &&
      savedItem.status === 'recycled' &&
      savedItem.handlerName === 'EcoRecycle Solutions'
    );
    results['6_ewaste_lifecycle_persistence'] = {
      passed: test6Pass,
      details: test6Pass
        ? `E-Waste went through pending -> accepted -> collected -> recycled, successfully persisted in MongoDB`
        : `Lifecycle transition failed: ${JSON.stringify(savedItem)}`
    };
    console.log(test6Pass ? '✅ TEST 6 PASSED' : '❌ TEST 6 FAILED');
  } catch (err) {
    results['6_ewaste_lifecycle_persistence'] = { passed: false, details: err.message };
    console.error('❌ TEST 6 FAILED:', err);
  }

  // ----------------------------------------------------
  // TEST 7: EcoPoints idempotency (cannot be awarded repeatedly for same event)
  // ----------------------------------------------------
  try {
    console.log('\n--- TEST 7: EcoPoints idempotency ---');
    const initialPtsRes = await req('/user/points/citizen@ecovoice.org');
    const initialPts = initialPtsRes.data.ecoPoints;

    // Trigger an upvote from citizen on a different report
    // First create a report
    const r2 = await req('/report', { method: 'POST' }, {
      title: 'Smoke from Open Dump in Hadapsar',
      description: 'Garbage burnt openly causing toxic smog',
      category: 'air_pollution',
      userEmail: 'voter_99@ecovoice.org'
    });
    const r2Id = r2.data.report._id;

    // First vote by citizen awards 10 points
    const v1 = await req(`/vote/${r2Id}`, { method: 'POST' }, { userEmail: 'citizen@ecovoice.org' });
    const afterFirstVote = await req('/user/points/citizen@ecovoice.org');
    const pointsAfterFirst = afterFirstVote.data.ecoPoints;

    // Second vote attempt (rejected by deduplication)
    const v2 = await req(`/vote/${r2Id}`, { method: 'POST' }, { userEmail: 'citizen@ecovoice.org' });
    const afterSecondVote = await req('/user/points/citizen@ecovoice.org');
    const pointsAfterSecond = afterSecondVote.data.ecoPoints;

    const test7Pass = (
      pointsAfterFirst === initialPts + 10 &&
      pointsAfterSecond === pointsAfterFirst
    );
    results['7_ecopoints_idempotency'] = {
      passed: test7Pass,
      details: test7Pass
        ? `EcoPoints awarded once (+10 points for vote on ${r2Id}). Second attempt rejected; balance stayed at ${pointsAfterSecond}`
        : `EcoPoints duplicated or wrong count: initial=${initialPts}, after1st=${pointsAfterFirst}, after2nd=${pointsAfterSecond}`
    };
    console.log(test7Pass ? '✅ TEST 7 PASSED' : '❌ TEST 7 FAILED');
  } catch (err) {
    results['7_ecopoints_idempotency'] = { passed: false, details: err.message };
    console.error('❌ TEST 7 FAILED:', err);
  }

  // ----------------------------------------------------
  // TEST 8: Button handlers and backend endpoints
  // ----------------------------------------------------
  try {
    console.log('\n--- TEST 8: Button handlers & backend endpoints ---');
    // Test comments endpoint
    const commentRes = await req(`/comment/${testReportId}`, { method: 'POST' }, {
      userEmail: 'worker@ecovoice.org',
      authorName: 'Sunil Jadhav',
      isWorker: true,
      workerOrg: 'Pune Municipal Corporation Green Squad',
      text: 'Inspected the Bund Garden riverbank site. Containment barriers deployed.'
    });

    // Test fund request creation
    const fundRes = await req(`/report/${testReportId}/fund-request`, { method: 'POST' }, {
      requestedBy: 'Sunil Jadhav',
      estimatedAmount: 250000,
      justification: 'Deploying high-capacity aeration pumps and toxic sludge barrier'
    });

    // Test severity radar analytics endpoint
    const radarRes = await req('/analytics/severity?locality=Bund%20Garden&state=Maharashtra');

    const test8Pass = (
      commentRes.status === 201 &&
      fundRes.status === 200 &&
      radarRes.status === 200 &&
      radarRes.data.locality &&
      radarRes.data.locality.severityScore !== undefined
    );
    results['8_functional_buttons_and_operations'] = {
      passed: test8Pass,
      details: test8Pass
        ? `All action handlers responded with 200/201: comment (${commentRes.status}), fund-request (${fundRes.status}), severity-radar (${radarRes.status})`
        : `One or more action handlers failed`
    };
    console.log(test8Pass ? '✅ TEST 8 PASSED' : '❌ TEST 8 FAILED');
  } catch (err) {
    results['8_functional_buttons_and_operations'] = { passed: false, details: err.message };
    console.error('❌ TEST 8 FAILED:', err);
  }

  // ----------------------------------------------------
  // TEST 9: Role-based authorization enforcement
  // ----------------------------------------------------
  try {
    console.log('\n--- TEST 9: Role-based authorization enforcement ---');
    // Citizen attempts worker-only status update
    const unauthStatus = await req(`/report/${testReportId}/status`, { method: 'PATCH' }, {
      status: 'solved',
      role: 'citizen',
      workerEmail: 'citizen@ecovoice.org'
    });

    // Citizen attempts handler-only ewaste action
    const unauthEWaste = await req('/ewaste/accept/some-fake-id', { method: 'POST' }, {
      role: 'citizen',
      handlerEmail: 'citizen@ecovoice.org'
    });

    // Worker performs valid status update
    const authStatus = await req(`/report/${testReportId}/status`, { method: 'PATCH' }, {
      status: 'in-progress',
      role: 'worker',
      workerEmail: 'worker@ecovoice.org',
      workerName: 'Sunil Jadhav'
    });

    const test9Pass = (
      unauthStatus.status === 403 &&
      unauthEWaste.status === 403 &&
      authStatus.status === 200 &&
      authStatus.data.status === 'in-progress'
    );
    results['9_role_authorization_enforcement'] = {
      passed: test9Pass,
      details: test9Pass
        ? `Non-worker denied status change (403). Non-handler denied ewaste accept (403). Valid worker allowed (200).`
        : `Authorization bypass detected! unauthStatus=${unauthStatus.status}, unauthEWaste=${unauthEWaste.status}, authStatus=${authStatus.status}`
    };
    console.log(test9Pass ? '✅ TEST 9 PASSED' : '❌ TEST 9 FAILED');
  } catch (err) {
    results['9_role_authorization_enforcement'] = { passed: false, details: err.message };
    console.error('❌ TEST 9 FAILED:', err);
  }

  // ----------------------------------------------------
  // TEST 10: Existing EcoVoice features health
  // ----------------------------------------------------
  try {
    console.log('\n--- TEST 10: Health check of existing EcoVoice features ---');
    const indexRes = await req('/index.html');
    const mainRes = await req('/main.html');
    const createRes = await req('/create.html');
    const mapRes = await req('/map-view.html');
    const ewasteRes = await req('/ewaste.html');
    const commRes = await req('/community.html');
    const fundRes = await req('/fund-requests.html');
    const actRes = await req('/activity.html');
    const profRes = await req('/profile.html');

    // Check that index has the powerful line and fishbone section
    const hasHeroLine = indexRes.data.includes('Divided We Suffer, United We Transform');
    const hasReportDesc = indexRes.data.includes('id="report_desc"');
    const hasReportExtra = indexRes.data.includes('id="report_extra"');
    const hasFishbone = indexRes.data.includes('Ishikawa Systemic Framework');

    const test10Pass = (
      indexRes.status === 200 &&
      mainRes.status === 200 &&
      createRes.status === 200 &&
      mapRes.status === 200 &&
      ewasteRes.status === 200 &&
      commRes.status === 200 &&
      fundRes.status === 200 &&
      actRes.status === 200 &&
      profRes.status === 200 &&
      hasHeroLine &&
      hasReportDesc &&
      hasReportExtra &&
      hasFishbone
    );
    results['10_existing_features_health'] = {
      passed: test10Pass,
      details: test10Pass
        ? `All 9 web routes respond 200 OK. Landing page contains requested hero copy, #report_desc, #report_extra, and Fishbone Root Cause diagram.`
        : `One or more routes or hero elements failed`
    };
    console.log(test10Pass ? '✅ TEST 10 PASSED' : '❌ TEST 10 FAILED');
  } catch (err) {
    results['10_existing_features_health'] = { passed: false, details: err.message };
    console.error('❌ TEST 10 FAILED:', err);
  }

  console.log('\n========================================');
  console.log('AUDIT RESULTS SUMMARY:');
  console.log('========================================');
  let passCount = 0;
  for (const [k, v] of Object.entries(results)) {
    const icon = v.passed ? '✅ PASS' : '❌ FAIL';
    console.log(`${icon} [${k}]: ${v.details}`);
    if (v.passed) passCount++;
  }
  console.log(`\nTOTAL: ${passCount} / ${Object.keys(results).length} TESTS PASSED.`);
  process.exit(passCount === 10 ? 0 : 1);
}

runTests();
