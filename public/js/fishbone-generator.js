// ============================================================
// fishbone-generator.js — Simple, Clean, Non-Congested Ishikawa (Fishbone) Engine
// - Moderate Light Green Theme: friendly, soothing, clean
// - Short, simple plain-English causes (3-4 words max)
// - Zero congestion: generous buffers between all ribs and the head box
// - 100% visible text: ample card height so no text is ever clipped or half-visible
// ============================================================

(function (window) {
  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Shorten any verbose string to a clean, simple 3-4 word phrase (max 28 chars)
  function simplifyPhrase(text) {
    if (!text) return '';
    let s = String(text).trim()
      .replace(/^[-*•\d.]+\s*/, '')
      .replace(/\.{2,}$/g, '')
      .replace(/[.;,]+$/, '')
      .replace(/\s+/g, ' ');

    // Normalize known long verbose patterns from previous mock/database entries
    const lower = s.toLowerCase();
    if (lower.includes('door-to-door') || lower.includes('collection schedule')) {
      return 'Delayed waste collection';
    }
    if (lower.includes('operating procedures') || lower.includes('commercial waste')) {
      return 'Missing evening retrieval';
    }
    if (lower.includes('informal') && lower.includes('burning')) {
      return 'Open trash burning';
    }
    if (lower.includes('bin') && (lower.includes('overflow') || lower.includes('capacity'))) {
      return 'Overflowing garbage bins';
    }
    if (lower.includes('drain') || lower.includes('sewage') || lower.includes('pipe')) {
      return 'Blocked sewage drain';
    }

    // Split words and remove useless stopwords if too long
    const words = s.split(/\s+/);
    if (words.length <= 4 && s.length <= 28) {
      return s.charAt(0).toUpperCase() + s.slice(1);
    }

    // Take at most 4 concise words
    const filtered = words.filter(w => !['the', 'and', 'for', 'are', 'in', 'of', 'at', 'on', 'with', 'to'].includes(w.toLowerCase()));
    const shortWords = (filtered.length >= 3 ? filtered : words).slice(0, 4);
    let result = shortWords.join(' ');
    if (result.length > 28) {
      result = shortWords.slice(0, 3).join(' ');
    }
    return result.charAt(0).toUpperCase() + result.slice(1);
  }

  /**
   * Normalizes any analysis payload into 6 standardized, uncluttered Ishikawa branches
   */
  function normalizeFishboneBranches(analysis) {
    if (!analysis) return [];

    const schema6M = [
      { id: 'methods', label: 'Methods & Rules', icon: '🏛️', color: '#0284c7' },
      { id: 'manpower', label: 'People & Habits', icon: '👥', color: '#6366f1' },
      { id: 'machinery', label: 'Equipment & Bins', icon: '🚜', color: '#d97706' },
      { id: 'materials', label: 'Waste Materials', icon: '🏭', color: '#9333ea' },
      { id: 'measurement', label: 'Inspection Checks', icon: '📏', color: '#059669' },
      { id: 'environment', label: 'Site & Weather', icon: '🌿', color: '#16a34a' }
    ];

    const fb = analysis.fishbone || {};
    const existingMap = {};
    if (Array.isArray(analysis.fishboneBranches)) {
      analysis.fishboneBranches.forEach(b => {
        if (b && b.id) existingMap[b.id] = b;
      });
    }

    return schema6M.map(s => {
      let rawCauses = [];
      if (existingMap[s.id] && Array.isArray(existingMap[s.id].causes) && existingMap[s.id].causes.length > 0) {
        rawCauses = existingMap[s.id].causes;
      } else if (Array.isArray(fb[s.id]) && fb[s.id].length > 0) {
        rawCauses = fb[s.id];
      }

      // Exactly 2 short causes per category for clean, non-congested readability
      const simplifiedCauses = (rawCauses.length > 0 ? rawCauses : [
        'Regular service checks needed',
        'Staff compliance review'
      ]).slice(0, 2).map((item, idx) => {
        const rawStmt = typeof item === 'string' ? item : (item.statement || item.text || '');
        const isObserved = (typeof item === 'object' && item.type === 'observed');
        return {
          statement: simplifyPhrase(rawStmt),
          type: isObserved ? 'observed' : 'potential'
        };
      });

      return {
        id: s.id,
        label: s.label,
        icon: s.icon,
        color: s.color,
        causes: simplifiedCauses
      };
    });
  }

  /**
   * Generates interactive SVG Fishbone Diagram HTML string
   * Moderate Light Green Theme, spacious layout, 100% visible text
   */
  function renderFishboneSVG(analysis, options = {}) {
    if (!analysis) {
      return `<div style="padding:2.5rem; text-align:center; color:var(--text-muted); font-size:0.95rem;">
        <i class="fas fa-brain fa-spin" style="margin-right:8px; color:var(--emerald);"></i>
        Awaiting root cause analysis data...
      </div>`;
    }

    const title = analysis.reportTitle || 'Reported Issue';
    const locality = analysis.location || 'Local Area';
    const modelUsed = analysis.modelUsed || 'AI Causal Engine';
    const urgency = analysis.urgency || 'High';
    const confidence = analysis.confidenceScore || 90;
    const branches = normalizeFishboneBranches(analysis);
    const animate = options.animate !== false;
    const diagramId = options.diagramId || ('fb-' + Math.random().toString(36).substring(2, 9));

    // Top 3 branches (Methods, Manpower, Machinery)
    const topBranches = branches.slice(0, 3);
    // Bottom 3 branches (Materials, Measurement, Environment)
    const bottomBranches = branches.slice(3, 6);

    // Spacious canvas geometry to prevent ANY congestion
    const svgWidth = 1360;
    const svgHeight = 580;
    const spineStartX = 70;
    const spineEndX = 970;
    const spineY = 290;

    // 3 rib columns with generous spacing:
    // Gap from Rib 3 (840) to Head Box (1025) is 185px! Zero overlap possible!
    const ribColumns = [
      { rootX: 320, startX: 210 },
      { rootX: 580, startX: 470 },
      { rootX: 840, startX: 730 }
    ];

    let svgMarkup = `
      <div class="fishbone-diagram-wrapper" style="position:relative; width:100%; border-radius:16px; overflow:hidden; box-shadow:0 6px 24px rgba(18,60,47,0.08);">
        <!-- Clean Header Bar (Moderate Light Green Theme) -->
        <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 16px; background:#EAF3EE; border:1.5px solid #BED8C8; border-bottom:none; border-top-left-radius:16px; border-top-right-radius:16px; flex-wrap:wrap; gap:8px;">
          <div style="display:flex; align-items:center; gap:8px; font-size:0.8rem;">
            <span style="display:inline-flex; align-items:center; gap:6px; background:rgba(22,132,91,0.12); border:1px solid rgba(22,132,91,0.3); padding:4px 12px; border-radius:999px; color:#16845B; font-weight:700;">
              <span style="width:7px; height:7px; border-radius:50%; background:#16845B; display:inline-block;"></span>
              REAL-TIME ISHIKAWA (6M)
            </span>
            <span style="color:#527962; font-size:0.75rem; font-weight:600;">
              ⚡ ${escapeHtml(modelUsed)}
            </span>
          </div>

          <div style="display:flex; align-items:center; gap:8px;">
            <button onclick="window.replayFishboneDrawing && window.replayFishboneDrawing('${diagramId}')" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding:5px 12px; background:#FFFFFF; border:1px solid #BED8C8; color:#11291D; font-weight:600; border-radius:8px; cursor:pointer;" title="Re-draw fishbone animation">
              <i class="fas fa-play" style="color:#16845B; margin-right:4px;"></i> Re-draw
            </button>
            <button onclick="window.downloadFishboneSVG && window.downloadFishboneSVG('${diagramId}')" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding:5px 12px; background:#FFFFFF; border:1px solid #BED8C8; color:#11291D; font-weight:600; border-radius:8px; cursor:pointer;" title="Download SVG diagram">
              <i class="fas fa-download" style="color:#16845B; margin-right:4px;"></i> SVG
            </button>
          </div>
        </div>

        <svg id="${diagramId}" class="fishbone-svg-interactive" viewBox="0 0 ${svgWidth} ${svgHeight}" xmlns="http://www.w3.org/2000/svg" style="width:100%; height:auto; min-width:880px; font-family:'Inter', system-ui, -apple-system, BlinkMacSystemFont, sans-serif; background:radial-gradient(ellipse at 50% 50%, #F5FAF7 0%, #E3EFE7 100%); border:1.5px solid #BED8C8; border-bottom-left-radius:16px; border-bottom-right-radius:16px; display:block;">
          <defs>
            <linearGradient id="fbSpineGrad_${diagramId}" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#16845B" stop-opacity="0.4"/>
              <stop offset="60%" stop-color="#16845B" stop-opacity="0.95"/>
              <stop offset="100%" stop-color="#22c55e" stop-opacity="1"/>
            </linearGradient>

            <filter id="fbShadow_${diagramId}" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="#123C2F" flood-opacity="0.10"/>
            </filter>

            <style>
              .fb-draw-spine {
                stroke-dasharray: 1000;
                stroke-dashoffset: ${animate ? '1000' : '0'};
                animation: ${animate ? 'fbSpineAnim 0.8s ease-out forwards' : 'none'};
              }
              .fb-draw-rib {
                stroke-dasharray: 400;
                stroke-dashoffset: ${animate ? '400' : '0'};
                animation: ${animate ? 'fbRibAnim 0.6s ease-out forwards' : 'none'};
              }
              .fb-fade-node {
                opacity: ${animate ? '0' : '1'};
                animation: ${animate ? 'fbFadeIn 0.4s ease-out forwards' : 'none'};
              }
              @keyframes fbSpineAnim { to { stroke-dashoffset: 0; } }
              @keyframes fbRibAnim { to { stroke-dashoffset: 0; } }
              @keyframes fbFadeIn { to { opacity: 1; } }
            </style>
          </defs>

          <!-- Watermark Details -->
          <text x="35" y="32" fill="#527962" font-size="10.5" font-weight="700" letter-spacing="1">
            ISHIKAWA SYSTEMIC DECOMPOSITION (6M)
          </text>
          <text x="${svgWidth - 35}" y="32" text-anchor="end" fill="#527962" font-size="10.5" font-weight="700">
            📍 ${escapeHtml(locality)} · AI Confidence: ${confidence}%
          </text>

          <!-- Tail Fin (Left) -->
          <g class="fb-fade-node" style="animation-delay: 0.1s;">
            <path d="M 35 235 L 70 ${spineY} L 35 345 L 55 ${spineY} Z" fill="#D9EFE3" stroke="#16845B" stroke-width="2" filter="url(#fbShadow_${diagramId})"/>
            <circle cx="58" cy="${spineY}" r="4" fill="#16845B"/>
          </g>

          <!-- Central Spine Line -->
          <line class="fb-draw-spine" x1="${spineStartX}" y1="${spineY}" x2="${spineEndX}" y2="${spineY}" stroke="url(#fbSpineGrad_${diagramId})" stroke-width="6" stroke-linecap="round"/>

          <!-- Arrowhead pointing to Problem Head Box -->
          <polygon class="fb-fade-node" style="animation-delay: 0.7s;" points="${spineEndX},${spineY - 10} ${spineEndX + 20},${spineY} ${spineEndX},${spineY + 10}" fill="#16845B"/>

          <!-- Problem Effect Head Box (Spacious Far Right, No overlap, Light Theme) -->
          <g class="fb-fade-node" style="animation-delay: 0.5s;" transform="translate(1025, ${spineY - 85})">
            <rect width="255" height="170" rx="16" fill="#FFFFFF" stroke="#16845B" stroke-width="2.5" filter="url(#fbShadow_${diagramId})"/>
            <rect x="0" y="0" width="255" height="32" rx="16" fill="#E8F4EC"/>
            <text x="127" y="21" fill="#16845B" font-size="10.5" font-weight="800" text-anchor="middle" letter-spacing="0.8">
              🎯 REPORTED ISSUE / EFFECT
            </text>

            <foreignObject x="14" y="40" width="227" height="84">
              <div xmlns="http://www.w3.org/1999/xhtml" style="font-size:12px; font-weight:700; color:#11291D; line-height:1.35; text-align:center; display:flex; align-items:center; justify-content:center; height:100%; word-break:break-word;">
                ${escapeHtml(title)}
              </div>
            </foreignObject>

            <rect x="27" y="130" width="200" height="26" rx="6" fill="${urgency === 'Critical' ? '#FEE2E2' : '#FEF3C7'}" stroke="${urgency === 'Critical' ? '#EF4444' : '#F59E0B'}" stroke-width="1.2"/>
            <text x="127" y="147" fill="${urgency === 'Critical' ? '#B91C1C' : '#B45309'}" font-size="10" font-weight="800" text-anchor="middle" letter-spacing="0.5">
              ${urgency.toUpperCase()} SEVERITY
            </text>
          </g>
    `;

    // ----------------------------------------------------
    // Top 3 Ribs (Methods, Manpower, Machinery)
    // ----------------------------------------------------
    topBranches.forEach((branch, idx) => {
      const col = ribColumns[idx];
      const ribRootX = col.rootX;
      const ribStartX = col.startX;
      const ribStartY = 75;
      const ribDelay = 0.2 + idx * 0.15;

      svgMarkup += `
        <!-- Top Rib ${idx + 1}: ${branch.label} -->
        <line class="fb-draw-rib" style="animation-delay: ${ribDelay}s;" x1="${ribStartX}" y1="${ribStartY}" x2="${ribRootX}" y2="${spineY}" stroke="${branch.color}" stroke-width="3" stroke-linecap="round"/>
        <circle class="fb-fade-node" style="animation-delay: ${ribDelay + 0.2}s;" cx="${ribRootX}" cy="${spineY}" r="5" fill="${branch.color}" stroke="#FFFFFF" stroke-width="2"/>

        <!-- Header Capsule (Light Theme) -->
        <g class="fb-fade-node" style="animation-delay: ${ribDelay + 0.1}s;">
          <rect x="${ribStartX - 90}" y="${ribStartY - 24}" width="180" height="28" rx="8" fill="#FFFFFF" stroke="${branch.color}" stroke-width="2" filter="url(#fbShadow_${diagramId})"/>
          <text x="${ribStartX}" y="${ribStartY - 6}" fill="#11291D" font-size="10.5" font-weight="800" text-anchor="middle">
            ${branch.icon} ${escapeHtml(branch.label)}
          </text>
        </g>
      `;

      // Exactly 2 sub-causes spaced with large vertical gap
      const causes = (branch.causes || []).slice(0, 2);
      causes.forEach((c, subIdx) => {
        const t = subIdx === 0 ? 0.35 : 0.72;
        const subX = ribStartX + (ribRootX - ribStartX) * t;
        const subY = ribStartY + (spineY - ribStartY) * t;

        const cardWidth = 185;
        const cardHeight = 54; // Generous height: NO TEXT CHOPPED OFF
        const cardX = subX - cardWidth - 12;
        const cardY = subY - (cardHeight / 2);

        const isObserved = c.type === 'observed';
        const badgeColor = isObserved ? '#16845B' : branch.color;
        const badgeLabel = isObserved ? '👁️ OBSERVED' : '🔍 POTENTIAL';
        const cardDelay = ribDelay + 0.25 + subIdx * 0.12;

        svgMarkup += `
          <!-- Sub-connector line -->
          <line class="fb-fade-node" style="animation-delay: ${cardDelay}s;" x1="${cardX + cardWidth}" y1="${subY}" x2="${subX}" y2="${subY}" stroke="${branch.color}" stroke-width="1.5" stroke-dasharray="3,3"/>
          <circle class="fb-fade-node" style="animation-delay: ${cardDelay}s;" cx="${subX}" cy="${subY}" r="3.5" fill="${branch.color}"/>

          <!-- Cause Card with 100% visible text (Crisp White + Dark Readable Font) -->
          <foreignObject class="fb-fade-node" style="animation-delay: ${cardDelay}s;" x="${cardX}" y="${cardY}" width="${cardWidth}" height="${cardHeight}">
            <div xmlns="http://www.w3.org/1999/xhtml" style="background:#FFFFFF; border:1.5px solid #BED8C8; border-left:4px solid ${badgeColor}; border-radius:9px; padding:5px 8px; box-shadow:0 3px 10px rgba(18,60,47,0.08); height:${cardHeight}px; display:flex; flex-direction:column; justify-content:center; box-sizing:border-box; overflow:visible;">
              <div style="font-size:8px; font-weight:800; color:${badgeColor}; text-transform:uppercase; margin-bottom:2px; letter-spacing:0.4px; line-height:1.1;">
                ${badgeLabel}
              </div>
              <div style="font-size:10.5px; color:#11291D; line-height:1.25; font-weight:700; word-break:break-word;">
                ${escapeHtml(c.statement || c)}
              </div>
            </div>
          </foreignObject>
        `;
      });
    });

    // ----------------------------------------------------
    // Bottom 3 Ribs (Materials, Measurement, Environment)
    // ----------------------------------------------------
    bottomBranches.forEach((branch, idx) => {
      const col = ribColumns[idx];
      const ribRootX = col.rootX;
      const ribStartX = col.startX;
      const ribStartY = 505;
      const ribDelay = 0.3 + idx * 0.15;

      svgMarkup += `
        <!-- Bottom Rib ${idx + 1}: ${branch.label} -->
        <line class="fb-draw-rib" style="animation-delay: ${ribDelay}s;" x1="${ribStartX}" y1="${ribStartY}" x2="${ribRootX}" y2="${spineY}" stroke="${branch.color}" stroke-width="3" stroke-linecap="round"/>
        <circle class="fb-fade-node" style="animation-delay: ${ribDelay + 0.2}s;" cx="${ribRootX}" cy="${spineY}" r="5" fill="${branch.color}" stroke="#FFFFFF" stroke-width="2"/>

        <!-- Header Capsule (Light Theme) -->
        <g class="fb-fade-node" style="animation-delay: ${ribDelay + 0.1}s;">
          <rect x="${ribStartX - 90}" y="${ribStartY - 2}" width="180" height="28" rx="8" fill="#FFFFFF" stroke="${branch.color}" stroke-width="2" filter="url(#fbShadow_${diagramId})"/>
          <text x="${ribStartX}" y="${ribStartY + 16}" fill="#11291D" font-size="10.5" font-weight="800" text-anchor="middle">
            ${branch.icon} ${escapeHtml(branch.label)}
          </text>
        </g>
      `;

      // Exactly 2 sub-causes
      const causes = (branch.causes || []).slice(0, 2);
      causes.forEach((c, subIdx) => {
        const t = subIdx === 0 ? 0.35 : 0.72;
        const subX = ribStartX + (ribRootX - ribStartX) * t;
        const subY = ribStartY + (spineY - ribStartY) * t;

        const cardWidth = 185;
        const cardHeight = 54; // Generous height: NO TEXT CHOPPED OFF
        const cardX = subX - cardWidth - 12;
        const cardY = subY - (cardHeight / 2);

        const isObserved = c.type === 'observed';
        const badgeColor = isObserved ? '#16845B' : branch.color;
        const badgeLabel = isObserved ? '👁️ OBSERVED' : '🔍 POTENTIAL';
        const cardDelay = ribDelay + 0.25 + subIdx * 0.12;

        svgMarkup += `
          <!-- Sub-connector line -->
          <line class="fb-fade-node" style="animation-delay: ${cardDelay}s;" x1="${cardX + cardWidth}" y1="${subY}" x2="${subX}" y2="${subY}" stroke="${branch.color}" stroke-width="1.5" stroke-dasharray="3,3"/>
          <circle class="fb-fade-node" style="animation-delay: ${cardDelay}s;" cx="${subX}" cy="${subY}" r="3.5" fill="${branch.color}"/>

          <!-- Cause Card with 100% visible text -->
          <foreignObject class="fb-fade-node" style="animation-delay: ${cardDelay}s;" x="${cardX}" y="${cardY}" width="${cardWidth}" height="${cardHeight}">
            <div xmlns="http://www.w3.org/1999/xhtml" style="background:#FFFFFF; border:1.5px solid #BED8C8; border-left:4px solid ${badgeColor}; border-radius:9px; padding:5px 8px; box-shadow:0 3px 10px rgba(18,60,47,0.08); height:${cardHeight}px; display:flex; flex-direction:column; justify-content:center; box-sizing:border-box; overflow:visible;">
              <div style="font-size:8px; font-weight:800; color:${badgeColor}; text-transform:uppercase; margin-bottom:2px; letter-spacing:0.4px; line-height:1.1;">
                ${badgeLabel}
              </div>
              <div style="font-size:10.5px; color:#11291D; line-height:1.25; font-weight:700; word-break:break-word;">
                ${escapeHtml(c.statement || c)}
              </div>
            </div>
          </foreignObject>
        `;
      });
    });

    svgMarkup += `
        </svg>
      </div>
    `;

    return svgMarkup;
  }

  /**
   * Generates complete modal content with:
   * - Animated, clean, non-congested Ishikawa diagram in moderate light green theme
   * - Simple short causes in plain English
   * - 3-tier practical remediation plan
   */
  function renderFishboneModalContent(analysis, reportId = null) {
    if (!analysis) {
      return `<p style="padding:2rem; text-align:center; color:var(--text-muted);">Root cause analysis data is not available.</p>`;
    }

    const primaryCause = analysis.primaryRootCause || 'Unresolved civic issue requiring municipal inspection.';
    const confidence = analysis.confidenceScore || 90;
    const urgency = analysis.urgency || 'High';
    const urgencyColor = urgency === 'Critical' ? '#ef4444' : (urgency === 'High' ? '#f59e0b' : '#0284c7');
    const roadmap = analysis.remediationRoadmap || {};
    const observedEvidence = analysis.observedEvidence || [];
    const branches = normalizeFishboneBranches(analysis);
    const modelUsed = analysis.modelUsed || 'AI Causal Engine';

    return `
      <!-- Header with AI Badge (Moderate Light Green Theme) -->
      <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:1.25rem; flex-wrap:wrap; gap:12px;">
        <div>
          <div style="display:inline-flex; align-items:center; gap:8px; background:rgba(22,132,91,0.12); border:1px solid rgba(22,132,91,0.3); border-radius:999px; padding:4px 14px; font-size:0.75rem; color:#16845B; font-weight:700; margin-bottom:6px;">
            <span>🌿 REAL-TIME AI ISHIKAWA DECOMPOSITION</span>
            <span>·</span>
            <span style="color:#123C2F;">${escapeHtml(modelUsed)}</span>
          </div>
          <h2 style="font-size:1.35rem; color:var(--text-primary); margin:0 0 4px 0; font-weight:800;">
            Root Cause &amp; Contributing Factors
          </h2>
          <div style="font-size:0.85rem; color:var(--text-muted);">
            📍 ${escapeHtml(analysis.location || 'Local Ward')}
          </div>
        </div>

        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-size:0.8rem; background:var(--bg-surface); padding:5px 12px; border-radius:8px; border:1px solid var(--border-color); color:var(--text-primary);">
            Confidence: <strong style="color:#16845B;">${confidence}%</strong>
          </span>
          <span style="font-size:0.8rem; background:${urgencyColor}18; padding:5px 12px; border-radius:8px; border:1px solid ${urgencyColor}55; color:${urgencyColor}; font-weight:700;">
            ${urgency.toUpperCase()} PRIORITY
          </span>
          ${reportId ? `
            <button onclick="reanalyzeReportRootCause('${reportId}')" id="btnReanalyzeModal" class="btn btn-secondary btn-sm" style="font-size:0.78rem; padding:5px 10px;" title="Refresh analysis in real time">
              <i class="fas fa-sync-alt" style="color:#16845B;"></i> Re-Analyze Live
            </button>
          ` : ''}
        </div>
      </div>

      <!-- Primary Root Cause (Simple & Clear in Light Green Card) -->
      <div style="background:linear-gradient(135deg, #E8F4EC 0%, #F4FAF6 100%); border:1.5px solid #BED8C8; border-radius:14px; padding:1.1rem 1.3rem; margin-bottom:1.25rem; box-shadow:0 3px 12px rgba(18,60,47,0.06);">
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
          <span style="font-size:1.2rem;">🎯</span>
          <strong style="font-size:0.85rem; color:#16845B; text-transform:uppercase; letter-spacing:0.04em;">Main Root Cause:</strong>
        </div>
        <p style="font-size:0.95rem; line-height:1.5; color:#11291D; margin:0; font-weight:700;">
          ${escapeHtml(primaryCause)}
        </p>
      </div>

      <!-- Visual Legend -->
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem; font-size:0.78rem; flex-wrap:wrap; gap:8px;">
        <div style="display:flex; gap:16px; flex-wrap:wrap;">
          <span style="display:flex; align-items:center; gap:6px; color:#16845B; font-weight:700;">
            <span style="width:9px; height:9px; background:#16845B; border-radius:50%; display:inline-block;"></span>
            👁️ Observed Evidence
          </span>
          <span style="display:flex; align-items:center; gap:6px; color:#0284c7; font-weight:700;">
            <span style="width:9px; height:9px; background:#0284c7; border-radius:50%; display:inline-block;"></span>
            🔍 Potential Cause (Short 3-4 word points)
          </span>
        </div>
        <span style="color:var(--text-muted); font-size:0.72rem;">
          ✨ Drag horizontally to view full diagram
        </span>
      </div>

      <!-- Spacious, Non-Congested Animated SVG Diagram -->
      <div style="margin-bottom:1.5rem; overflow-x:auto; border-radius:16px;">
        ${renderFishboneSVG(analysis, { animate: true })}
      </div>

      <!-- Observed Evidence (If any) -->
      ${observedEvidence.length > 0 ? `
        <div style="margin-bottom:1.25rem;">
          <h3 style="font-size:0.95rem; margin:0 0 0.6rem 0; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
            <span>👁️</span> Observed Evidence
          </h3>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:10px;">
            ${observedEvidence.map(oe => `
              <div style="background:#FFFFFF; border:1.5px solid #BED8C8; border-radius:10px; padding:10px 14px; box-shadow:0 2px 8px rgba(18,60,47,0.05);">
                <div style="font-size:0.7rem; color:#16845B; font-weight:700; text-transform:uppercase; margin-bottom:2px;">
                  ● ${escapeHtml(oe.basis || 'Observation')}
                </div>
                <div style="font-size:0.86rem; color:#11291D; line-height:1.4; font-weight:600;">
                  ${escapeHtml(oe.statement)}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <!-- Clean 6M Categorical Cards (Short & Simple, Crisp White on Light Green) -->
      <div style="margin-bottom:1.5rem;">
        <h3 style="font-size:0.95rem; margin:0 0 0.75rem 0; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
          <span>📋</span> 6M Categorical Summary
        </h3>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:12px;">
          ${branches.map(b => `
            <div style="background:#FFFFFF; border:1.5px solid #BED8C8; border-top:3.5px solid ${b.color || '#0284c7'}; border-radius:10px; padding:12px 14px; box-shadow:0 2px 8px rgba(18,60,47,0.06);">
              <div style="display:flex; align-items:center; gap:8px; font-weight:700; color:${b.color || '#0284c7'}; font-size:0.85rem; margin-bottom:8px;">
                <span>${b.icon || '📌'}</span> <span>${escapeHtml(b.label)}</span>
              </div>
              <ul style="margin:0; padding-left:1.1rem; font-size:0.82rem; color:var(--text-secondary); line-height:1.45;">
                ${(b.causes || []).map(c => `
                  <li style="margin-bottom:5px;">
                    <strong style="color:#11291D;">${escapeHtml(c.statement || c)}</strong>
                  </li>
                `).join('')}
              </ul>
            </div>
          `).join('')}
        </div>
      </div>

      <!-- Action Plan (Short & Practical) -->
      <div style="margin-bottom:1rem;">
        <h3 style="font-size:0.95rem; margin:0 0 0.75rem 0; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
          <span>🛠️</span> Action Steps
        </h3>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px;">
          <div style="background:#F0F9FF; border:1.5px solid #BAE6FD; border-radius:10px; padding:12px; box-shadow:0 2px 8px rgba(2,132,199,0.06);">
            <div style="font-weight:700; color:#0369A1; font-size:0.82rem; margin-bottom:4px;">
              ⚡ Immediate (24 Hours)
            </div>
            <p style="font-size:0.8rem; color:#1e293b; line-height:1.4; margin:0; font-weight:500;">
              ${escapeHtml(roadmap.immediate || 'Send cleanup squad to clear the site within 24 hours.')}
            </p>
          </div>

          <div style="background:#FFFBEB; border:1.5px solid #FDE68A; border-radius:10px; padding:12px; box-shadow:0 2px 8px rgba(217,119,6,0.06);">
            <div style="font-weight:700; color:#B45309; font-size:0.82rem; margin-bottom:4px;">
              🏛️ Short-Term (7 Days)
            </div>
            <p style="font-size:0.8rem; color:#1e293b; line-height:1.4; margin:0; font-weight:500;">
              ${escapeHtml(roadmap.administrative || 'Issue notice and repair broken bins or pipes in 7 days.')}
            </p>
          </div>

          <div style="background:#F0FDF4; border:1.5px solid #BBF7D0; border-radius:10px; padding:12px; box-shadow:0 2px 8px rgba(22,163,74,0.06);">
            <div style="font-weight:700; color:#15803D; font-size:0.82rem; margin-bottom:4px;">
              🏗️ Long-Term (30-90 Days)
            </div>
            <p style="font-size:0.8rem; color:#1e293b; line-height:1.4; margin:0; font-weight:500;">
              ${escapeHtml(roadmap.longTerm || 'Install permanent monitoring and weekly inspections.')}
            </p>
          </div>
        </div>
      </div>
    `;
  }

  function replayFishboneDrawing(svgId) {
    const svg = document.getElementById(svgId);
    if (!svg) return;
    const parent = svg.parentElement;
    if (!parent) return;
    const html = parent.outerHTML;
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = html;
    parent.replaceWith(tempDiv.firstElementChild);
  }

  function downloadFishboneSVG(svgId) {
    const svg = document.getElementById(svgId);
    if (!svg) return;
    const serializer = new XMLSerializer();
    let source = serializer.serializeToString(svg);
    if (!source.match(/^<svg[^>]+xmlns="http\:\/\/www\.w3\.org\/2000\/svg"/)) {
      source = source.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fishbone-${Date.now()}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  window.renderFishboneSVG = renderFishboneSVG;
  window.renderFishboneModalContent = renderFishboneModalContent;
  window.normalizeFishboneBranches = normalizeFishboneBranches;
  window.replayFishboneDrawing = replayFishboneDrawing;
  window.downloadFishboneSVG = downloadFishboneSVG;
})(window);
