// ============================================================
// test-new-features.js — Comprehensive Verification of User Requirements
// 1. Regional Statistical Analysis (Total complaints & percentage-wise dominant problem)
// 2. Real-time Root Cause Analysis with LangChain & Fishbone Decomposition
// 3. Dual Photo Upload (Media file & Live GeoTag Camera with burned-in stamp)
// ============================================================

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

async function run() {
  console.log('🧪 Verifying New EcoVoice Features...\n');
  let passCount = 0;
  const total = 5;

  // 1. Verify /api/analytics/regions
  try {
    console.log('--- TEST 1: Regional Statistical Analysis Endpoint ---');
    const res = await req('/api/analytics/regions');
    const valid = (
      res.status === 200 &&
      res.data &&
      res.data.summary &&
      typeof res.data.summary.totalComplaints === 'number' &&
      Array.isArray(res.data.regions) &&
      res.data.regions.length > 0 &&
      typeof res.data.regions[0].totalComplaints === 'number' &&
      res.data.regions[0].mostAffectedProblem &&
      typeof res.data.regions[0].mostAffectedProblem.percentage === 'number' &&
      Array.isArray(res.data.regions[0].breakdown)
    );

    if (valid) {
      const topReg = res.data.regions[0];
      console.log(`✅ TEST 1 PASSED: Region "${topReg.region}" has ${topReg.totalComplaints} complaints. Most affected problem: ${topReg.mostAffectedProblem.label} (${topReg.mostAffectedProblem.percentage}%).`);
      passCount++;
    } else {
      console.error('❌ TEST 1 FAILED: Unexpected response structure:', res.data);
    }
  } catch (e) {
    console.error('❌ TEST 1 FAILED:', e.message);
  }

  // 2. Verify POST /api/ai/root-cause with LangChain
  try {
    console.log('\n--- TEST 2: Real-Time LangChain Root Cause Analysis ---');
    const res = await req('/api/ai/root-cause', { method: 'POST' }, {
      title: 'Untreated chemical runoff near industrial zone',
      description: 'Pungent acidic effluent leaking into irrigation ditch from adjacent metal fabrication workshops during late hours.',
      category: 'water_pollution',
      locality: 'Bhosari Industrial Area',
      city: 'Pune',
      state: 'Maharashtra',
      issueLatitude: 18.6272,
      issueLongitude: 73.8447
    });

    const fb = res.data?.analysis?.fishbone;
    const valid = (
      res.status === 200 &&
      res.data?.success === true &&
      res.data?.analysis?.primaryRootCause &&
      res.data?.analysis?.confidenceScore > 0 &&
      fb &&
      Array.isArray(fb.methods) && fb.methods.length > 0 &&
      Array.isArray(fb.manpower) && fb.manpower.length > 0 &&
      Array.isArray(fb.materials) && fb.materials.length > 0 &&
      Array.isArray(fb.machinery) && fb.machinery.length > 0 &&
      Array.isArray(fb.measurement) && fb.measurement.length > 0 &&
      Array.isArray(fb.environment) && fb.environment.length > 0 &&
      res.data?.analysis?.remediationRoadmap?.immediate
    );

    if (valid) {
      console.log(`✅ TEST 2 PASSED: LangChain synthesized 6M Fishbone. Confidence: ${res.data.analysis.confidenceScore}%, Urgency: ${res.data.analysis.urgency}.`);
      console.log(`   Primary Root Cause: "${res.data.analysis.primaryRootCause.substring(0, 90)}..."`);
      passCount++;
    } else {
      console.error('❌ TEST 2 FAILED: Response invalid:', res.data);
    }
  } catch (e) {
    console.error('❌ TEST 2 FAILED:', e.message);
  }

  // 3. Verify POST /report attaches real-time LangChain analysis
  try {
    console.log('\n--- TEST 3: Report Creation with Automatic Real-Time Root Cause ---');
    const createRes = await req('/report', { method: 'POST' }, {
      title: 'Illegal Plastic Waste Burning at Open Plot',
      description: 'Thick toxic black smoke and burning plastic smell choking residents nearby every evening.',
      category: 'air_pollution',
      userEmail: 'auditor@ecovoice.org',
      locality: 'Kothrud',
      city: 'Pune',
      state: 'Maharashtra',
      issueLatitude: 18.5074,
      issueLongitude: 73.8077
    });

    const rep = createRes.data?.report;
    const aiAnalysis = createRes.data?.aiAnalysis || rep?.aiAnalysis;
    const valid = (
      createRes.status === 201 &&
      createRes.data?.reportId &&
      aiAnalysis &&
      aiAnalysis.fishbone &&
      Array.isArray(aiAnalysis.fishbone.methods)
    );

    if (valid) {
      console.log(`✅ TEST 3 PASSED: Report ${createRes.data.reportId} created and attached real-time AI root cause.`);
      passCount++;
    } else {
      console.error('❌ TEST 3 FAILED: AI analysis missing in report response:', createRes.data);
    }
  } catch (e) {
    console.error('❌ TEST 3 FAILED:', e.message);
  }

  // 4. Verify Static Scripts & UI Components for Geotag Camera and Fishbone
  try {
    console.log('\n--- TEST 4: Frontend Script Assets (Fishbone & Geotag Camera) ---');
    const fbRes = await req('/js/fishbone-generator.js');
    const camRes = await req('/js/geotag-camera.js');
    const valid = (
      fbRes.status === 200 &&
      fbRes.data.includes('renderFishboneSVG') &&
      fbRes.data.includes('renderFishboneModalContent') &&
      camRes.status === 200 &&
      camRes.data.includes('openGeoTagCamera') &&
      camRes.data.includes('VERIFIED CIVIC EVIDENCE')
    );

    if (valid) {
      console.log('✅ TEST 4 PASSED: fishbone-generator.js and geotag-camera.js are served 200 OK with correct exports.');
      passCount++;
    } else {
      console.error('❌ TEST 4 FAILED: Scripts missing or corrupted.');
    }
  } catch (e) {
    console.error('❌ TEST 4 FAILED:', e.message);
  }

  // 5. Verify HTML Integration in create.html and main.html
  try {
    console.log('\n--- TEST 5: HTML Integration Verification ---');
    const createHtml = await req('/create.html');
    const mainHtml = await req('/main.html');

    const hasDualButtons = createHtml.data.includes('btnChooseMedia') && createHtml.data.includes('btnOpenLiveCamera');
    const hasLiveAiBtn = createHtml.data.includes('btnLiveRootCause') || createHtml.data.includes('triggerLiveAiRootCause');
    const hasGeotagBadge = createHtml.data.includes('geotagStatusBadge');
    const hasRegionalWidget = mainHtml.data.includes('regionalAnalyticsSection') && mainHtml.data.includes('regionalSummaryBar');

    const valid = (
      createHtml.status === 200 &&
      mainHtml.status === 200 &&
      hasDualButtons &&
      hasLiveAiBtn &&
      hasGeotagBadge &&
      hasRegionalWidget
    );

    if (valid) {
      console.log('✅ TEST 5 PASSED: create.html has dual photo options (Media + GeoTag Camera) & live AI trigger; main.html has Regional Analysis dashboard.');
      passCount++;
    } else {
      console.error('❌ TEST 5 FAILED:', { hasDualButtons, hasLiveAiBtn, hasGeotagBadge, hasRegionalWidget });
    }
  } catch (e) {
    console.error('❌ TEST 5 FAILED:', e.message);
  }

  console.log('\n========================================');
  console.log(`FEATURE TESTS RESULT: ${passCount} / ${total} PASSED`);
  console.log('========================================');
  process.exit(passCount === total ? 0 : 1);
}

run();
