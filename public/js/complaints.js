// ============================================================
// complaints.js — EcoVoice Environmental Feed & Community Logic
// ============================================================

const userEmail = localStorage.getItem('userEmail') || 'anonymous@user.com';
const userRole  = localStorage.getItem('userRole')  || 'citizen';
const userName  = localStorage.getItem('userFullname') || 'Anonymous Citizen';
const userOrg   = localStorage.getItem('userOrganization') || '';

// Global store of loaded reports
window.allReports = [];

// Category metadata
const categoryMeta = {
  'air_pollution':      { icon: '🌫️', label: 'Air Pollution',       color: '#94a3b8' },
  'water_pollution':    { icon: '💧', label: 'Water Pollution',      color: '#60a5fa' },
  'deforestation':      { icon: '🌳', label: 'Deforestation',        color: '#4ade80' },
  'waste_dumping':      { icon: '🗑️', label: 'Waste Dumping',        color: '#f87171' },
  'noise_pollution':    { icon: '🔊', label: 'Noise Pollution',      color: '#fbbf24' },
  'soil_contamination': { icon: '🌍', label: 'Soil Contamination',   color: '#c084fc' },
  'wildlife_harm':      { icon: '🦅', label: 'Wildlife Harm',        color: '#34d399' },
  'other':              { icon: '⚠️', label: 'Other',                color: '#94a3b8' }
};

// Status metadata
const statusConfig = {
  'unsolved':    { color: '#ef4444', label: 'Unsolved',    icon: '🔴', cssClass: 'unsolved' },
  'in-progress': { color: '#f59e0b', label: 'In Progress', icon: '🟡', cssClass: 'in-progress' },
  'solved':      { color: '#10b981', label: 'Resolved',    icon: '🟢', cssClass: 'solved' }
};

// ---- Load complaints ----
async function loadComplaints() {
  const container = getContainer();
  if (!container) return;

  container.innerHTML = `
    <div style="text-align:center; padding:3rem; color:var(--text-muted);">
      <i class="fas fa-spinner fa-spin fa-2x" style="color:var(--green-400);"></i>
      <p style="margin-top:1rem;">Loading community environmental reports...</p>
    </div>
  `;

  try {
    const res = await fetch(`/reports?userRole=${userRole}`);
    const reports = await res.json();
    window.allReports = reports;
    displayComplaints(reports);
    updateStatsBar(reports);

    // If URL has ?reportId=..., scroll and highlight that card
    const urlParams = new URLSearchParams(window.location.search);
    const targetId = urlParams.get('reportId') || urlParams.get('id');
    if (targetId) {
      setTimeout(() => highlightReport(targetId), 400);
    }
  } catch (err) {
    console.error('Error loading complaints:', err);
    showError('Failed to load reports. Make sure the server is running.');
  }
}

// Update stats bar if present
function updateStatsBar(reports) {
  const tot = document.getElementById('totalReports');
  const esc = document.getElementById('escalatedCount');
  const res = document.getElementById('resolvedCount');
  if (tot) tot.textContent = reports.length;
  if (esc) esc.textContent = reports.filter(r => r.escalated).length;
  if (res) res.textContent = reports.filter(r => r.status === 'solved').length;
  const bar = document.getElementById('statsBar');
  if (bar) bar.style.display = 'grid';
}

// ---- Display complaints ----
function displayComplaints(reports) {
  const container = getContainer();
  if (!container) return;

  if (!reports || reports.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="text-align:center; padding:3rem; background:var(--bg-card); border:1px solid var(--border-color); border-radius:var(--border-radius-lg);">
        <div class="empty-icon" style="font-size:3rem; margin-bottom:1rem;">🌿</div>
        <h3>No environmental reports found</h3>
        <p style="color:var(--text-muted); margin-bottom:1.5rem;">Be the first to report an environmental hazard in your neighborhood!</p>
        <a href="create.html" class="btn btn-primary" style="display:inline-flex;">
          <i class="fas fa-plus-circle"></i> Report an Environmental Issue
        </a>
      </div>
    `;
    return;
  }

  container.innerHTML = reports.map(r => createComplaintCard(r)).join('');
}

// ---- Create complaint card HTML ----
function createComplaintCard(report) {
  const cat    = categoryMeta[report.category] || categoryMeta['other'];
  const status = statusConfig[report.status]   || statusConfig['unsolved'];
  const time   = getTimeAgo(report.createdAt);
  // Category-specific fallback images (matching seeded uploads)
  const categoryImages = {
    water_pollution:    '/uploads/water-pollution-river.jpg',
    air_pollution:      '/uploads/air-pollution-smog.jpg',
    waste_dumping:      '/uploads/waste-dumping-road.jpg',
    soil_contamination: '/uploads/soil-contamination.jpg',
    deforestation:      '/uploads/deforestation-urban.jpg',
    noise_pollution:    '/uploads/noise-pollution-site.jpg',
    wildlife_harm:      '/uploads/water-pollution-river.jpg',
    other:              '/uploads/waste-dumping-road.jpg'
  };
  const imgUrl = (report.image && report.image !== 'evidence-default.jpg' && report.image !== 'air-pollution.jpg')
    ? (report.image.startsWith('http') ? report.image : `/uploads/${report.image}`)
    : (categoryImages[report.category] || '/uploads/waste-dumping-road.jpg');

  const isOwner        = report.userEmail === userEmail;
  const isWorker       = userRole === 'worker';
  const isAssigned     = report.assignedTo === userEmail;
  const canRequestFund = (report.votes > 10 || report.escalated) && !report.fundRequest?.requested;
  const hasFundRequest = report.fundRequest?.requested;
  const hasVoted       = report.votedBy?.includes(userEmail);
  const votesNeeded    = Math.max(0, 11 - (report.votes || 0));

  // Formatted location string and coordinates
  const localityStr     = report.locality || report.city || 'Local Area';
  const fullLocationStr = [report.locality, report.city, report.state].filter(Boolean).join(', ') || 'Neighborhood Report';
  const lat = (report.issueLatitude !== undefined && report.issueLatitude !== null) ? Number(report.issueLatitude) : (report.latitude !== undefined ? Number(report.latitude) : null);
  const lng = (report.issueLongitude !== undefined && report.issueLongitude !== null) ? Number(report.issueLongitude) : (report.longitude !== undefined ? Number(report.longitude) : null);
  const hasCoords = (lat !== null && lng !== null && !isNaN(lat) && !isNaN(lng));

  // Worker name display for assigned banner
  const workerDisplay = report.assignedWorkerName
    ? `${report.assignedWorkerName}${report.assignedWorkerOrg ? ' — ' + report.assignedWorkerOrg : ''}`
    : (isAssigned ? `${userName} (You)` : (report.assignedTo || 'Environmental Squad Member'));

  // Escalation target municipal corp
  const municipalCorp = report.escalatedToMunicipalCorp
    || ((report.city || report.locality || 'Regional') + ' Municipal Corporation');

  // Comments HTML
  const commentsHtml = (report.comments && report.comments.length > 0)
    ? report.comments.map(c => {
        const authorDisplay = c.isWorker
          ? `<strong style="color:var(--green-400);"><i class="fas fa-user-shield"></i> ${escapeHtml(c.authorName || 'Environmental Squad')}${c.workerOrg ? ' <em style="font-weight:400;color:var(--text-muted);">· ' + escapeHtml(c.workerOrg) + '</em>' : ''}</strong>`
          : `<strong>${escapeHtml((c.authorName || c.userEmail || 'User').split('@')[0])}</strong>`;
        return `
          <div class="comment-item" style="padding:8px 12px; background:var(--bg-surface); border:1px solid var(--border-color); border-radius:8px; ${c.isWorker ? 'border-left:3px solid var(--green-600);' : ''}">
            <div style="font-size:0.78rem; color:var(--text-muted); margin-bottom:4px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:4px;">
              <span>${authorDisplay}</span>
              <span>${getTimeAgo(c.createdAt)}</span>
            </div>
            <div style="font-size:0.88rem; color:var(--text-primary); line-height:1.5;">${escapeHtml(c.text)}</div>
          </div>
        `;
      }).join('')
    : '<p class="no-comments-msg" style="text-align:center; color:var(--text-muted); font-size:0.85rem; padding:1rem;">No comments yet. Be the first to share an update or note!</p>';

  return `
    <article class="complaint-card" id="report-card-${report._id}" data-id="${report._id}" style="border-left: 5px solid ${status.color};">

      <!-- Card Header: Category + Status Circle -->
      <div style="display:flex; justify-content:space-between; align-items:center; padding:1rem 1.25rem; border-bottom:1px solid var(--border-color); background:rgba(0,0,0,0.15);">
        <div style="display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap;">
          <span style="font-size:1.3rem;">${cat.icon}</span>
          <span style="font-size:0.85rem; font-weight:700; color:var(--text-primary); text-transform:uppercase; letter-spacing:0.04em;">${cat.label}</span>
          ${(report.escalated || report.votes > 10) ? `<span class="badge badge-warning" style="font-size:0.7rem; font-weight:700; padding:2px 8px; border-radius:999px;">⚡ Escalated</span>` : ''}
          ${report.hasGeoTag ? `<span class="geo-verified"><i class="fas fa-check-circle"></i> Geo-verified</span>` : ''}
        </div>

        <!-- RIGHT TOP CORNER: RED / YELLOW / GREEN STATUS CIRCLE -->
        <div style="display:flex; align-items:center; gap:0.75rem;">
          <div class="corner-status-badge" title="Status: ${status.label}">
            <span class="status-circle-dot ${status.cssClass}"></span>
            <span style="color:${status.color};">${status.label}</span>
          </div>
          <span style="font-size:0.78rem; color:var(--text-muted);">${time}</span>
          ${isOwner ? `<button onclick="deleteComplaint('${report._id}')" class="btn btn-danger btn-sm" title="Delete Report" style="padding:4px 8px;"><i class="fas fa-trash"></i></button>` : ''}
        </div>
      </div>

      <!-- Photo -->
      <div style="position:relative; overflow:hidden; background:#000;">
        <img src="${imgUrl}" alt="${escapeHtml(report.title)}"
             onerror="this.onerror=null;this.src=('/uploads/'+{'air_pollution':'air-pollution-smog.jpg','water_pollution':'water-pollution-river.jpg','waste_dumping':'waste-dumping-road.jpg','deforestation':'deforestation-urban.jpg','noise_pollution':'noise-pollution-site.jpg','soil_contamination':'soil-contamination.jpg','wildlife_harm':'water-pollution-river.jpg'}['${report.category}']||'/uploads/waste-dumping-road.jpg')"
             style="width:100%; max-height:360px; object-fit:cover; display:block; transition:transform 0.3s; cursor:pointer;"
             onclick="window.open('${imgUrl}', '_blank')"
             title="Click to view full image"/>
      </div>

      <!-- LOCATION BAR — directly below photo -->
      <div class="report-location-bar">
        <div class="report-location-info">
          <i class="fas fa-map-marker-alt" style="color:var(--green-400); font-size:1rem;"></i>
          <span>
            <strong>${escapeHtml(localityStr)}</strong>
            <span style="color:var(--text-muted); font-size:0.8rem; margin-left:4px;">(${escapeHtml(fullLocationStr)})</span>
          </span>
        </div>
        ${hasCoords ? `
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-size:0.75rem; background:rgba(34,197,94,0.1); color:var(--green-400); padding:2px 7px; border-radius:6px; font-family:monospace; font-weight:600;">
              📍 ${lat.toFixed(4)}, ${lng.toFixed(4)}
            </span>
            <a href="https://www.google.com/maps?q=${lat},${lng}"
               target="_blank" class="report-location-maps-link">
              <i class="fas fa-external-link-alt"></i> Maps
            </a>
          </div>
        ` : `
          <span style="font-size:0.78rem; color:var(--text-muted);"><i class="fas fa-map-pin"></i> Localized</span>
        `}
      </div>

      <!-- Card Body -->
      <div class="card-body">
        <h3 class="card-title" style="font-size:1.2rem; margin-bottom:0.5rem; color:var(--text-primary);">${escapeHtml(report.title)}</h3>
        <p class="card-desc" style="color:var(--text-secondary); line-height:1.6; margin-bottom:1rem;">${escapeHtml(report.description)}</p>

        <!-- Escalation Status Note -->
        ${(report.escalated || report.votes > 10) ? `
          <div style="font-size:0.83rem; color:var(--text-secondary); margin-bottom:0.75rem; display:flex; align-items:center; gap:6px;">
            <span style="color:#f59e0b;">⚡</span>
            <span>Your report has been escalated to <strong>${escapeHtml(municipalCorp)}</strong>.</span>
          </div>
        ` : (votesNeeded > 0 ? `
          <div style="font-size:0.8rem; color:var(--text-muted); margin-bottom:0.75rem;">
            ${votesNeeded} more upvote${votesNeeded > 1 ? 's' : ''} to escalate to authorities.
          </div>
        ` : '')}

        <!-- ASSIGNED WORKER BADGE -->
        ${report.assignedTo ? `
          <div style="margin-bottom:0.85rem; padding:0.7rem 0.9rem; background:rgba(34,197,94,0.07); border:1px solid rgba(34,197,94,0.3); border-radius:9px;">
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:3px; font-size:0.85rem; color:var(--green-400); font-weight:700;">
              <i class="fas fa-user-shield"></i> Environmental Squad Assigned
            </div>
            <div style="font-size:0.82rem; color:var(--text-secondary); margin-left:22px;">
              👤 <strong>${escapeHtml(workerDisplay)}</strong>
            </div>
          </div>
        ` : ''}

        <!-- FUND REQUEST BANNER -->
        ${hasFundRequest ? `
          <div style="margin-bottom:0.85rem; padding:0.85rem; background:linear-gradient(135deg, rgba(103,126,234,0.15), rgba(118,75,162,0.1)); border:1px solid rgba(103,126,234,0.3); border-radius:10px;">
            <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:0.4rem;">
              <strong style="color:#a78bfa; font-size:0.9rem;"><i class="fas fa-money-bill-wave"></i> Remediation Fund Request Active</strong>
              <span class="badge badge-purple">${report.fundRequest.status.toUpperCase()}</span>
            </div>
            <div style="font-size:0.8rem; color:var(--text-secondary);">
              Estimated: <strong>₹${(report.fundRequest.estimatedAmount || 0).toLocaleString('en-IN')}</strong>
              | ${escapeHtml(report.fundRequest.justification || 'Emergency remediation')}
            </div>
          </div>
        ` : ''}
      </div>

      <!-- ACTION BUTTONS: VOTE | COMMENT | SHARE | FISHBONE | WORKER ACTIONS -->
      <div class="action-row">

        <!-- VOTE -->
        <button class="btn vote-btn ${hasVoted ? 'voted' : 'btn-primary'} btn-sm"
                onclick="voteOnReport('${report._id}', this)"
                ${hasVoted ? 'disabled' : ''}
                title="Upvote to escalate to municipal green squads">
          <i class="fas fa-arrow-up"></i>
          <span class="vote-count">${report.votes}</span>
          <span>${hasVoted ? 'Upvoted' : 'Upvote'}</span>
        </button>

        <!-- COMMENT -->
        <button class="btn btn-secondary btn-sm comment-toggle-btn"
                onclick="toggleComments('${report._id}')"
                title="View and post comments">
          <i class="fas fa-comment"></i>
          <span id="comment-count-${report._id}">${report.comments?.length || 0}</span> Comments
        </button>

        <!-- ROOT CAUSE ANALYSIS (FISHBONE) -->
        <button class="btn btn-secondary btn-sm"
                onclick="openReportFishbone('${report._id}')"
                title="View Root Cause Analysis (Fishbone diagram) for this issue">
          <i class="fas fa-project-diagram" style="color:var(--green-400);"></i> Root Cause
        </button>

        <!-- SHARE -->
        <button class="btn btn-secondary btn-sm"
                onclick="shareReport('${report._id}')"
                title="Share this report link">
          <i class="fas fa-share-nodes"></i> Share
        </button>

        <!-- FUND REQUEST (10+ votes) -->
        ${canRequestFund ? `
          <button onclick="openFundModal('${report._id}')" class="btn btn-sm" style="background:linear-gradient(135deg,#667eea,#764ba2); color:white;">
            <i class="fas fa-hand-holding-usd"></i> Request Funds
          </button>
        ` : ''}

        <!-- WORKER: TAKE TASK -->
        ${isWorker && !report.assignedTo ? `
          <button onclick="takeComplaint('${report._id}')" class="btn btn-sm" style="background:linear-gradient(135deg,#22c55e,#16a34a); color:white; font-weight:600;">
            <i class="fas fa-hand-paper"></i> Take Task
          </button>
        ` : ''}

        <!-- WORKER: STATUS UPDATES (only when assigned to this worker) -->
        ${isWorker && isAssigned ? `
          <button onclick="updateStatus('${report._id}','in-progress')" class="btn btn-sm"
                  style="background:rgba(245,158,11,0.15); color:#fbbf24; border:1px solid rgba(245,158,11,0.4);">
            🟡 Mark In Progress
          </button>
          <button onclick="updateStatus('${report._id}','solved')" class="btn btn-sm"
                  style="background:rgba(34,197,94,0.15); color:var(--green-400); border:1px solid rgba(34,197,94,0.4);">
            🟢 Mark Resolved
          </button>
        ` : ''}
      </div>

      <!-- COMMENTS DRAWER -->
      <div class="comments-section" id="comments-${report._id}" style="display:none; padding:1rem 1.25rem; border-top:1px solid var(--border-color); background:rgba(0,0,0,0.1);">
        <h4 style="font-size:0.95rem; margin-bottom:0.75rem; color:var(--text-primary);">
          <i class="fas fa-comments"></i> Community Feedback &amp; Updates
        </h4>
        <div id="comments-list-${report._id}" style="max-height:280px; overflow-y:auto; margin-bottom:1rem; display:flex; flex-direction:column; gap:8px;">
          ${commentsHtml}
        </div>

        ${isWorker ? `
          <div style="margin-bottom:0.6rem; padding:7px 10px; background:rgba(34,197,94,0.08); border:1px solid rgba(34,197,94,0.25); border-radius:7px; font-size:0.8rem; color:var(--green-400);">
            <i class="fas fa-user-shield"></i> Posting as <strong>Environmental Squad</strong>
            — ${escapeHtml(userName)}${userOrg ? ' · ' + escapeHtml(userOrg) : ''}
          </div>
        ` : ''}

        <div style="display:flex; gap:0.5rem;">
          <input type="text" id="comment-input-${report._id}"
                 class="eco-input"
                 placeholder="${isWorker ? 'Reply as Environmental Squad — post official advisory or update...' : 'Write an update, note, or inquiry...'}"
                 style="flex:1; padding:0.6rem 0.875rem;"
                 onkeypress="if(event.key==='Enter') addComment('${report._id}')"/>
          <button onclick="addComment('${report._id}')" class="btn btn-primary btn-sm">
            <i class="fas fa-paper-plane"></i> Post
          </button>
        </div>
      </div>

    </article>
  `;
}

// ---- Voting Function ----
async function voteOnReport(reportId, btn) {
  if (!btn || btn.disabled) return;
  btn.disabled = true; // Debounce immediately to prevent duplicate requests
  const originalHtml = btn.innerHTML;
  btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Voting...`;

  try {
    const res = await fetch(`/vote/${reportId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userEmail })
    });
    const data = await res.json();
    if (res.ok) {
      btn.innerHTML = `<i class="fas fa-check"></i> <span class="vote-count">${data.votes}</span> Upvoted`;
      btn.className = 'btn vote-btn voted btn-sm';
      btn.disabled = true;
      showToast('✅ Upvote counted! Thank you for raising your voice.');

      // Update local array
      const item = window.allReports.find(r => r._id === reportId);
      if (item) {
        item.votes = data.votes;
        if (!item.votedBy) item.votedBy = [];
        item.votedBy.push(userEmail);
        if (data.escalated) {
          item.escalated = true;
          item.escalatedToMunicipalCorp = data.escalatedToMunicipalCorp;
        }
        if (data.status) item.status = data.status;
      }

      if (data.escalated) {
        showToast(`⚠️ 10+ Upvotes! Issue ESCALATED to ${data.escalatedToMunicipalCorp || 'Municipal Corporation'}!`);
        setTimeout(() => loadComplaints(), 1200);
      }
    } else {
      btn.innerHTML = originalHtml;
      btn.disabled = data.message?.includes('already');
      showToast('ℹ️ ' + data.message);
    }
  } catch (err) {
    btn.innerHTML = originalHtml;
    btn.disabled = false;
    showToast('❌ Failed to record vote. Please check connection.');
  }
}

// ---- Toggle Comments Drawer ----
function toggleComments(reportId) {
  const box = document.getElementById(`comments-${reportId}`);
  if (!box) return;
  const isHidden = box.style.display === 'none' || !box.style.display;
  box.style.display = isHidden ? 'block' : 'none';
  if (isHidden) {
    const input = document.getElementById(`comment-input-${reportId}`);
    if (input) input.focus();
  }
}

// ---- Add Comment Function ----
async function addComment(reportId) {
  const input = document.getElementById(`comment-input-${reportId}`);
  if (!input) return;
  const text = input.value.trim();
  if (!text) {
    showToast('Please type a comment first');
    return;
  }

  try {
    const isWorkerUser = userRole === 'worker';
    const res = await fetch(`/comment/${reportId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userEmail,
        text,
        isWorker: isWorkerUser,
        authorName: userName,
        workerOrg: isWorkerUser ? userOrg : ''
      })
    });
    const data = await res.json();
    if (res.ok) {
      input.value = '';
      const list = document.getElementById(`comments-list-${reportId}`);
      if (list) {
        const noMsg = list.querySelector('.no-comments-msg');
        if (noMsg) noMsg.remove();

        const item = document.createElement('div');
        item.className = 'comment-item';
        item.style.cssText = `padding:8px 12px; background:var(--bg-surface); border:1px solid var(--border-color); border-radius:8px; ${isWorkerUser ? 'border-left:3px solid var(--green-600);' : ''}`;
        const authorDisplay = isWorkerUser
          ? `<strong style="color:var(--green-400);"><i class="fas fa-user-shield"></i> ${escapeHtml(userName)}${userOrg ? ' <em style="font-weight:400;color:var(--text-muted);">· ' + escapeHtml(userOrg) + '</em>' : ''}</strong>`
          : `<strong>${escapeHtml(userName.split('@')[0])} (You)</strong>`;
        item.innerHTML = `
          <div style="font-size:0.78rem; color:var(--text-muted); margin-bottom:4px; display:flex; justify-content:space-between;">
            <span>${authorDisplay}</span>
            <span>Just now</span>
          </div>
          <div style="font-size:0.88rem; color:var(--text-primary); line-height:1.5;">${escapeHtml(text)}</div>
        `;
        list.appendChild(item);
        list.scrollTop = list.scrollHeight;
      }

      const countEl = document.getElementById(`comment-count-${reportId}`);
      if (countEl) countEl.textContent = parseInt(countEl.textContent || '0') + 1;

      showToast('✅ Comment posted successfully!');
    } else {
      showToast('❌ ' + data.message);
    }
  } catch (err) {
    showToast('❌ Failed to post comment.');
  }
}

// ---- Share Report Function ----
function shareReport(reportId) {
  const url = `${window.location.origin}/main.html?reportId=${reportId}`;
  if (navigator.share) {
    navigator.share({
      title: 'EcoVoice Environmental Report',
      text: 'View and upvote this critical environmental issue on EcoVoice:',
      url: url
    }).catch(() => copyToClipboard(url));
  } else {
    copyToClipboard(url);
  }
}

function copyToClipboard(text) {
  navigator.clipboard.writeText(text)
    .then(() => showToast('✅ Report link copied to clipboard! Share with your neighborhood.'))
    .catch(() => showToast('Report Link: ' + text));
}

// ---- Highlight Report Card ----
function highlightReport(reportId) {
  const card = document.getElementById(`report-card-${reportId}`);
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('report-highlight-pulse');
    setTimeout(() => card.classList.remove('report-highlight-pulse'), 5000);
  }
}

// ---- Worker Action: Take Task ----
async function takeComplaint(reportId) {
  if (!confirm('Take responsibility for this environmental complaint?')) return;
  try {
    const res = await fetch(`/report/${reportId}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workerEmail: userEmail,
        workerName: userName,
        workerOrg: userOrg
      })
    });
    const data = await res.json();
    if (res.ok) {
      showToast('✅ You have taken this environmental task. It is now assigned to you.');
      loadComplaints();
    } else {
      showToast('❌ ' + data.message);
    }
  } catch (err) {
    showToast('❌ Failed to assign task.');
  }
}

// ---- Worker Action: Update Status ----
async function updateStatus(reportId, newStatus) {
  try {
    const res = await fetch(`/report/${reportId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: newStatus,
        workerEmail: userEmail,
        workerName: userName,
        workerOrg: userOrg
      })
    });
    const data = await res.json();
    if (res.ok) {
      showToast(`✅ Status updated to: ${newStatus}`);
      loadComplaints();
    } else {
      showToast('❌ ' + data.message);
    }
  } catch (err) {
    showToast('❌ Failed to update status.');
  }
}

// ---- Delete Report ----
async function deleteComplaint(reportId) {
  if (!confirm('Are you sure you want to delete this report? This cannot be undone.')) return;
  try {
    const res = await fetch(`/report/${reportId}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userEmail })
    });
    const data = await res.json();
    if (res.ok) {
      showToast('🗑️ Report deleted successfully.');
      loadComplaints();
    } else {
      showToast('❌ ' + data.message);
    }
  } catch (err) {
    showToast('❌ Failed to delete report.');
  }
}

// ============================================================
// ENVIRONMENTAL PROBLEM SEVERITY FEATURE (LOCALITY & STATE)
// ============================================================

async function renderSeverityRadar(containerId, locality = 'Pune', state = 'Maharashtra') {
  const container = document.getElementById(containerId);
  if (!container) return;

  container.innerHTML = `
    <div class="severity-radar-card">
      <div style="text-align:center; padding:1.5rem; color:var(--text-muted);">
        <i class="fas fa-spinner fa-spin fa-2x" style="color:var(--green-400);"></i>
        <p style="margin-top:0.75rem;">Analyzing environmental hazards for ${escapeHtml(locality)} and ${escapeHtml(state)}...</p>
      </div>
    </div>
  `;

  try {
    const res = await fetch(`/analytics/severity?locality=${encodeURIComponent(locality)}&state=${encodeURIComponent(state)}`);
    const data = await res.json();
    const loc = data.locality;
    const st  = data.state;
    const regional = data.regionalPredictions || [];

    const topRegionsHtml = regional.slice(0, 3).map((reg, i) => `
      <div style="display:flex; align-items:center; gap:10px; padding:8px 12px; background:rgba(255,255,255,0.03); border-radius:8px; ${reg.isEscalated ? 'border:1px solid rgba(239,68,68,0.3);' : 'border:1px solid rgba(255,255,255,0.06);'}">
        <div style="font-size:1.2rem; width:32px; text-align:center;">${reg.dominantIcon}</div>
        <div style="flex:1; min-width:0;">
          <div style="font-size:0.82rem; font-weight:700; color:var(--text-primary);">#${i+1} ${escapeHtml(reg.region)}</div>
          <div style="font-size:0.75rem; color:var(--text-muted);">${escapeHtml(reg.dominantLabel)} · ${reg.totalIncidents} reports · ${reg.totalVotes} votes</div>
        </div>
        ${reg.isEscalated ? `<span style="font-size:0.72rem; background:rgba(239,68,68,0.15); color:#f87171; padding:2px 7px; border-radius:999px; white-space:nowrap;">🏛️ Escalated</span>` : `<span style="font-size:0.72rem; background:rgba(34,197,94,0.1); color:var(--green-400); padding:2px 7px; border-radius:999px; white-space:nowrap;">Priority: ${reg.priorityScore}</span>`}
      </div>
    `).join('');

    container.innerHTML = `
      <div class="severity-radar-card">
        <div class="severity-radar-header">
          <div>
            <h3 style="font-size:1.25rem; color:var(--text-primary); display:flex; align-items:center; gap:8px; margin-bottom:4px;">
              <span>🚨</span> Environmental Hazard & Severity Radar
            </h3>
            <p style="font-size:0.85rem; color:var(--text-muted); margin:0;">
              AI-powered ecological threat assessment — locality &amp; state breakdown
            </p>
          </div>

          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <select id="radarLocalitySelect" class="eco-input" style="padding:6px 12px; font-size:0.85rem;" onchange="renderSeverityRadar('${containerId}', this.value, document.getElementById('radarStateSelect').value)">
              <option value="Pune" ${locality === 'Pune' ? 'selected' : ''}>📍 Pune</option>
              <option value="Mumbai" ${locality === 'Mumbai' ? 'selected' : ''}>📍 Mumbai</option>
              <option value="Thane" ${locality === 'Thane' ? 'selected' : ''}>📍 Thane</option>
              <option value="Nagpur" ${locality === 'Nagpur' ? 'selected' : ''}>📍 Nagpur</option>
              <option value="Delhi" ${locality === 'Delhi' ? 'selected' : ''}>📍 Delhi NCR</option>
            </select>

            <select id="radarStateSelect" class="eco-input" style="padding:6px 12px; font-size:0.85rem;" onchange="renderSeverityRadar('${containerId}', document.getElementById('radarLocalitySelect').value, this.value)">
              <option value="Maharashtra" ${state === 'Maharashtra' ? 'selected' : ''}>🏛️ Maharashtra</option>
              <option value="Karnataka" ${state === 'Karnataka' ? 'selected' : ''}>🏛️ Karnataka</option>
              <option value="Delhi" ${state === 'Delhi' ? 'selected' : ''}>🏛️ Delhi</option>
              <option value="Gujarat" ${state === 'Gujarat' ? 'selected' : ''}>🏛️ Gujarat</option>
            </select>
          </div>
        </div>

        <div class="severity-radar-grid">
          <!-- Locality Severity Box -->
          <div class="severity-box" style="border-top: 4px solid ${loc.severityColor};">
            <div class="severity-box-head">
              <span style="font-size:0.85rem; font-weight:700; color:var(--text-muted); text-transform:uppercase;">
                <i class="fas fa-map-pin" style="color:var(--green-400);"></i> Locality Hazard: ${escapeHtml(loc.areaName)}
              </span>
              <span class="badge" style="background:${loc.severityColor}22; color:${loc.severityColor}; border:1px solid ${loc.severityColor};">
                ${escapeHtml(loc.severityLevel)}
              </span>
            </div>

            <div style="display:flex; align-items:center; gap:12px; margin:0.75rem 0;">
              <span style="font-size:2.4rem;">${loc.topIcon}</span>
              <div>
                <h4 style="font-size:1.15rem; color:var(--text-primary); margin-bottom:2px;">${escapeHtml(loc.topLabel)}</h4>
                <div style="font-size:0.82rem; color:var(--text-muted);">
                  Dominates <strong>${loc.topPercentage}%</strong> of active reports (${loc.totalReports} incidents)
                </div>
              </div>
            </div>

            <div class="severity-meter-bar">
              <div class="severity-meter-fill" style="width:${loc.severityScore}%; background:${loc.severityColor};"></div>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:0.78rem; color:var(--text-muted);">
              <span>Severity Index: <strong>${loc.severityScore}/100</strong></span>
              <span>Squad Remediation Alert Active</span>
            </div>

            <div style="margin-top:1rem; padding:8px 12px; background:rgba(255,255,255,0.03); border-radius:8px; font-size:0.82rem; color:var(--text-secondary);">
              <strong>💡 Citizen Advisory:</strong> Upvote unresolved reports to dispatch municipal cleanup squads to your area.
            </div>
          </div>

          <!-- State Severity Box -->
          <div class="severity-box" style="border-top: 4px solid #3b82f6;">
            <div class="severity-box-head">
              <span style="font-size:0.85rem; font-weight:700; color:var(--text-muted); text-transform:uppercase;">
                <i class="fas fa-landmark" style="color:#60a5fa;"></i> State-wide Hazard: ${escapeHtml(st.areaName)}
              </span>
              <span class="badge" style="background:#3b82f622; color:#60a5fa; border:1px solid #3b82f6;">
                #1: ${escapeHtml(st.topLabel)}
              </span>
            </div>

            <p style="font-size:0.85rem; color:var(--text-secondary); margin:0.5rem 0 0.85rem;">
              Top ecological threats across <strong>${escapeHtml(st.areaName)}</strong>:
            </p>

            <div style="display:flex; flex-direction:column; gap:8px;">
              ${(st.breakdown || []).slice(0, 3).map((item, idx) => `
                <div>
                  <div style="display:flex; justify-content:space-between; font-size:0.82rem; margin-bottom:3px;">
                    <span><strong>#${idx + 1} ${item.icon} ${escapeHtml(item.label)}</strong></span>
                    <span style="color:var(--text-muted);">${item.percentage}% (${item.count} reports)</span>
                  </div>
                  <div style="height:6px; background:rgba(255,255,255,0.08); border-radius:3px; overflow:hidden;">
                    <div style="height:100%; width:${item.percentage}%; background:linear-gradient(90deg, #3b82f6, #10b981); border-radius:3px;"></div>
                  </div>
                </div>
              `).join('')}
            </div>

            ${topRegionsHtml ? `
              <div style="margin-top:1rem;">
                <div style="font-size:0.8rem; font-weight:700; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.04em; margin-bottom:8px;">
                  🗺️ AI Regional Pollution Predictions
                </div>
                <div style="display:flex; flex-direction:column; gap:6px;">
                  ${topRegionsHtml}
                </div>
              </div>
            ` : ''}

            <div style="margin-top:1rem; padding:8px 12px; background:rgba(255,255,255,0.03); border-radius:8px; font-size:0.82rem; color:var(--text-secondary);">
              <strong>🏛️ State Action Status:</strong> State Pollution Control Board has mobilized squads for water testing and e-waste depot setup.
            </div>
          </div>
        </div>
      </div>
    `;
  } catch (err) {
    container.innerHTML = '';
  }
}

// ---- Search Reports ----
async function searchReports(query) {
  if (!query.trim()) { loadComplaints(); return; }
  try {
    const res = await fetch(`/search?query=${encodeURIComponent(query)}`);
    const reports = await res.json();
    displayComplaints(reports);
  } catch { showError('Search failed. Please try again.'); }
}

// ---- Filter Reports ----
function filterReports(filter, el) {
  document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
  if (el) el.classList.add('active');

  const source = window.allReports || [];
  let filtered = source;
  if (filter === 'escalated') {
    filtered = source.filter(r => r.escalated || (r.votes || 0) > 10);
  } else if (filter !== 'all') {
    filtered = source.filter(r => r.category === filter);
  }
  displayComplaints(filtered);
}

// ---- Interactive Report Root Cause Analysis (Fishbone) Modal ----
async function openReportFishbone(reportId) {
  const report = (window.allReports || []).find(r => r._id === reportId);
  if (!report) return;

  let overlay = document.getElementById('reportFishboneOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'reportFishboneOverlay';
    overlay.style.cssText = `
      position:fixed; inset:0; background:rgba(18,60,47,0.45); backdrop-filter:blur(8px);
      z-index:999999; display:flex; align-items:center; justify-content:center; padding:1.5rem;
    `;
    document.body.appendChild(overlay);
  }
  overlay.style.display = 'flex';

  // Loading state
  overlay.innerHTML = `
    <div style="background:var(--bg-card); border:1.5px solid rgba(34,197,94,0.4); border-radius:20px; max-width:650px; width:100%; padding:2.5rem; text-align:center; box-shadow:0 25px 60px rgba(0,0,0,0.8);">
      <i class="fas fa-spinner fa-spin fa-3x" style="color:var(--green-400); margin-bottom:1rem;"></i>
      <h3 style="color:var(--text-primary); margin:0 0 0.5rem;">Analyzing Root Cause in Real-Time...</h3>
      <p style="color:var(--text-muted); font-size:0.9rem; margin:0;">
        LangChain Ishikawa model is evaluating methods, manpower, materials, machinery, measurement &amp; environmental drivers...
      </p>
    </div>
  `;

  try {
    const apiKey = (typeof localStorage !== 'undefined' && localStorage.getItem('ecovoice_gemini_key')) || '';
    const res = await fetch(`/api/ai/root-cause/${reportId}${apiKey ? `?apiKey=${encodeURIComponent(apiKey)}` : ''}`, {
      headers: apiKey ? { 'x-gemini-key': apiKey } : {}
    });
    const data = await res.json();
    const analysis = data.analysis || report.aiAnalysis || null;

    if (analysis && typeof window.renderFishboneModalContent === 'function') {
      overlay.innerHTML = `
        <div style="background:var(--bg-card); border:1.5px solid var(--border-color); border-radius:20px; max-width:980px; width:100%; max-height:92vh; overflow-y:auto; padding:2rem; box-shadow:var(--shadow-lg); position:relative;">
          <button onclick="document.getElementById('reportFishboneOverlay').style.display='none'"
                  style="position:absolute; top:1.25rem; right:1.25rem; background:var(--bg-surface); border:1px solid var(--border-color); color:var(--text-primary); width:36px; height:36px; border-radius:50%; font-size:1.1rem; cursor:pointer; display:flex; align-items:center; justify-content:center;" title="Close">
            ✕
          </button>
          ${window.renderFishboneModalContent(analysis, report._id)}
          <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:1.5rem; border-top:1px solid var(--border-color); padding-top:1rem;">
            <button onclick="document.getElementById('reportFishboneOverlay').style.display='none'" class="btn btn-secondary btn-sm">
              Close
            </button>
            <button onclick="document.getElementById('reportFishboneOverlay').style.display='none'; shareReport('${report._id}');" class="btn btn-primary btn-sm">
              <i class="fas fa-share-nodes"></i> Share Report
            </button>
          </div>
        </div>
      `;
    } else {
      overlay.innerHTML = `
        <div style="background:var(--bg-card); border:1.5px solid var(--border-color); border-radius:18px; max-width:600px; width:100%; padding:2.5rem; text-align:center;">
          <div style="font-size:2.5rem; margin-bottom:1rem;">🔍</div>
          <h3 style="color:var(--text-primary); margin:0 0 0.5rem;">Causal Analysis in Progress</h3>
          <p style="color:var(--text-muted); font-size:0.9rem; margin-bottom:1.5rem;">The AI causal engine is evaluating report factors and community context.</p>
          <div style="display:flex; justify-content:center; gap:10px;">
            <button onclick="reanalyzeReportRootCause('${reportId}')" class="btn btn-primary btn-sm"><i class="fas fa-play"></i> Generate Analysis Now</button>
            <button onclick="document.getElementById('reportFishboneOverlay').style.display='none'" class="btn btn-secondary btn-sm">Close</button>
          </div>
        </div>
      `;
    }
  } catch (err) {
    console.error("Failed to load fishbone analysis:", err);
    overlay.innerHTML = `
      <div style="background:var(--bg-card); border:1.5px solid var(--border-color); border-radius:18px; max-width:600px; width:100%; padding:2.5rem; text-align:center;">
        <div style="font-size:2.5rem; margin-bottom:0.75rem;">⚠️</div>
        <h3 style="color:var(--text-primary); margin:0 0 0.5rem;">Could Not Load Analysis</h3>
        <p style="color:var(--text-muted); font-size:0.9rem; margin-bottom:1.5rem;">A network error occurred while connecting to the causal engine.</p>
        <div style="display:flex; justify-content:center; gap:10px;">
          <button onclick="openReportFishbone('${reportId}')" class="btn btn-primary btn-sm"><i class="fas fa-rotate-right"></i> Try Again</button>
          <button onclick="document.getElementById('reportFishboneOverlay').style.display='none'" class="btn btn-secondary btn-sm">Close</button>
        </div>
      </div>
    `;
  }
}

async function reanalyzeReportRootCause(reportId) {
  const btn = document.getElementById('btnReanalyzeModal');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Analyzing...';
  }

  try {
    const apiKey = (typeof localStorage !== 'undefined' && localStorage.getItem('ecovoice_gemini_key')) || '';
    const res = await fetch(`/api/ai/root-cause/reanalyze/${reportId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-gemini-key': apiKey } : {})
      },
      body: JSON.stringify({ apiKey })
    });
    const data = await res.json();
    if (data.success && data.analysis) {
      const rep = (window.allReports || []).find(r => r._id === reportId);
      if (rep) rep.aiAnalysis = data.analysis;
      showToast('✅ Root cause analysis updated with newest community evidence');
      openReportFishbone(reportId);
    } else {
      showToast('⚠️ Could not update analysis: ' + (data.error || 'Server error'));
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-sync-alt"></i> Re-Analyze';
      }
    }
  } catch (err) {
    showToast('❌ Network error refreshing analysis');
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-sync-alt"></i> Re-Analyze';
    }
  }
}

// ---- Remediation Fund Release Modal ----
async function openFundModal(reportId) {
  const report = (window.allReports || []).find(r => r._id === reportId);
  if (!report) {
    showToast('⚠️ Report not found.');
    return;
  }

  let overlay = document.getElementById('reportFundOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'reportFundOverlay';
    overlay.style.cssText = `
      position:fixed; inset:0; background:rgba(18,60,47,0.45); backdrop-filter:blur(8px);
      z-index:999999; display:flex; align-items:center; justify-content:center; padding:1.5rem;
    `;
    document.body.appendChild(overlay);
  }
  overlay.style.display = 'flex';

  const existingRequest = report.fundRequest && report.fundRequest.requested ? report.fundRequest : null;

  if (existingRequest) {
    const statusColor = existingRequest.status === 'approved' ? '#22c55e' : (existingRequest.status === 'rejected' ? '#ef4444' : '#fbbf24');
    overlay.innerHTML = `
      <div style="background:var(--bg-card); border:1.5px solid rgba(103,126,234,0.4); border-radius:20px; max-width:580px; width:100%; padding:2rem; box-shadow:0 25px 60px rgba(0,0,0,0.8); position:relative;">
        <button onclick="document.getElementById('reportFundOverlay').style.display='none'"
                style="position:absolute; top:1.25rem; right:1.25rem; background:rgba(255,255,255,0.08); border:none; color:var(--text-muted); width:36px; height:36px; border-radius:50%; font-size:1.1rem; cursor:pointer; display:flex; align-items:center; justify-content:center;">
          ✕
        </button>
        <div style="display:flex; align-items:center; gap:10px; margin-bottom:1rem;">
          <span style="font-size:2rem;">🏛️</span>
          <div>
            <h3 style="margin:0; font-size:1.25rem; color:var(--text-primary);">Municipal Remediation Fund Status</h3>
            <span style="font-size:0.8rem; color:var(--text-muted);">Report ID: ${escapeHtml(report._id)}</span>
          </div>
        </div>
        <div style="background:rgba(255,255,255,0.03); border:1px solid var(--border-color); border-radius:12px; padding:1.2rem; margin-bottom:1.25rem;">
          <div style="display:flex; justify-content:space-between; margin-bottom:0.75rem; font-size:0.9rem;">
            <span style="color:var(--text-secondary);">Fund Status:</span>
            <span style="font-weight:700; color:${statusColor}; text-transform:uppercase;">● ${escapeHtml(existingRequest.status || 'Pending')}</span>
          </div>
          <div style="display:flex; justify-content:space-between; margin-bottom:0.75rem; font-size:0.9rem;">
            <span style="color:var(--text-secondary);">Requested Amount:</span>
            <strong style="color:var(--green-400); font-size:1.1rem;">₹${Number(existingRequest.estimatedAmount || 0).toLocaleString('en-IN')}</strong>
          </div>
          <div style="display:flex; justify-content:space-between; margin-bottom:0.75rem; font-size:0.85rem;">
            <span style="color:var(--text-secondary);">Applicant:</span>
            <span style="color:var(--text-primary);">${escapeHtml(existingRequest.requestedBy || 'Citizen Squad')} (${escapeHtml(existingRequest.requestedByRole || 'citizen')})</span>
          </div>
          <div style="margin-top:0.75rem; font-size:0.85rem; border-top:1px solid rgba(255,255,255,0.08); padding-top:0.75rem;">
            <span style="color:var(--text-secondary); display:block; margin-bottom:4px; font-weight:600;">Justification:</span>
            <p style="margin:0; color:var(--text-primary); line-height:1.4;">${escapeHtml(existingRequest.justification || 'No justification provided.')}</p>
          </div>
        </div>
        <div style="display:flex; justify-content:flex-end;">
          <button onclick="document.getElementById('reportFundOverlay').style.display='none'" class="btn btn-primary btn-sm">Close</button>
        </div>
      </div>
    `;
    return;
  }

  overlay.innerHTML = `
    <div style="background:var(--bg-card); border:1.5px solid rgba(103,126,234,0.4); border-radius:20px; max-width:600px; width:100%; padding:2rem; box-shadow:0 25px 60px rgba(0,0,0,0.8); position:relative;">
      <button onclick="document.getElementById('reportFundOverlay').style.display='none'"
              style="position:absolute; top:1.25rem; right:1.25rem; background:rgba(255,255,255,0.08); border:none; color:var(--text-muted); width:36px; height:36px; border-radius:50%; font-size:1.1rem; cursor:pointer; display:flex; align-items:center; justify-content:center;">
        ✕
      </button>

      <div style="display:flex; align-items:center; gap:12px; margin-bottom:1rem;">
        <span style="font-size:2rem;">💰</span>
        <div>
          <h3 style="margin:0; font-size:1.25rem; color:var(--text-primary);">Request Municipal Remediation Funds</h3>
          <p style="margin:3px 0 0; font-size:0.82rem; color:var(--text-muted);">
            This issue reached <strong style="color:var(--green-400);">${report.votes || 0} citizen votes</strong> and qualifies for formal municipal budget release.
          </p>
        </div>
      </div>

      <div style="background:rgba(255,255,255,0.02); border:1px solid var(--border-color); border-radius:10px; padding:0.85rem 1rem; margin-bottom:1.25rem;">
        <div style="font-size:0.88rem; font-weight:700; color:var(--text-primary); margin-bottom:2px;">
          ${escapeHtml(report.title)}
        </div>
        <div style="font-size:0.78rem; color:var(--text-muted);">
          📍 ${escapeHtml(report.locality || '')}, ${escapeHtml(report.city || 'Pune')}
        </div>
      </div>

      <form id="fundRequestForm" onsubmit="submitFundRequest(event, '${report._id}')">
        <div style="margin-bottom:1rem;">
          <label style="display:block; font-size:0.8rem; font-weight:700; color:var(--text-secondary); margin-bottom:0.4rem; text-transform:uppercase;">
            Estimated Budget Required (₹ INR)
          </label>
          <input type="number" id="fundEstimatedAmount" min="1000" step="500" value="50000" required class="eco-input" style="width:100%; font-size:0.95rem; font-weight:600;"/>
          <span style="font-size:0.75rem; color:var(--text-muted);">Typical costs: Waste transport ₹15,000–₹40,000; Heavy machinery ₹50,000–₹1,50,000</span>
        </div>

        <div style="margin-bottom:1.25rem;">
          <label style="display:block; font-size:0.8rem; font-weight:700; color:var(--text-secondary); margin-bottom:0.4rem; text-transform:uppercase;">
            Remediation Justification & Line Items
          </label>
          <textarea id="fundJustification" rows="3" required class="eco-input" style="width:100%; font-size:0.88rem; resize:vertical;" placeholder="E.g., High-capacity suction trucks required for sludge clearance, safety PPE for cleanup squad, hazardous waste transfer to certified landfill..."></textarea>
        </div>

        <div id="fundSubmitMsg" style="margin-bottom:1rem; display:none;"></div>

        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" onclick="document.getElementById('reportFundOverlay').style.display='none'" class="btn btn-secondary btn-sm">
            Cancel
          </button>
          <button type="submit" id="btnSubmitFund" class="btn btn-sm" style="background:linear-gradient(135deg,#667eea,#764ba2); color:white; font-weight:700;">
            <i class="fas fa-paper-plane"></i> Submit Formal Request
          </button>
        </div>
      </form>
    </div>
  `;
}

async function submitFundRequest(e, reportId) {
  e.preventDefault();
  const btn = document.getElementById('btnSubmitFund');
  const msgDiv = document.getElementById('fundSubmitMsg');
  const amount = document.getElementById('fundEstimatedAmount').value;
  const justification = document.getElementById('fundJustification').value;

  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting...';

  try {
    const res = await fetch(`/report/${reportId}/fund-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requesterEmail: localStorage.getItem('userEmail') || 'citizen@ecovoice.org',
        requesterRole: localStorage.getItem('userRole') || 'citizen',
        justification: justification,
        estimatedAmount: Number(amount)
      })
    });
    const data = await res.json();
    if (res.ok) {
      msgDiv.style.display = 'block';
      msgDiv.innerHTML = `<div style="background:rgba(34,197,94,0.15); border:1px solid rgba(34,197,94,0.4); color:var(--green-400); padding:0.75rem; border-radius:8px; font-size:0.85rem;">
        ✅ ${data.message}
      </div>`;
      showToast('🎉 Fund request registered with Municipal Authority!');
      const rep = (window.allReports || []).find(r => r._id === reportId);
      if (rep) {
        rep.fundRequest = data.fundRequest || { requested: true, status: 'pending', estimatedAmount: amount };
      }
      setTimeout(() => {
        const overlay = document.getElementById('reportFundOverlay');
        if (overlay) overlay.style.display = 'none';
        if (typeof loadComplaints === 'function') loadComplaints();
      }, 1500);
    } else {
      msgDiv.style.display = 'block';
      msgDiv.innerHTML = `<div style="background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.4); color:var(--red-400); padding:0.75rem; border-radius:8px; font-size:0.85rem;">
        ❌ ${data.message || 'Submission failed'}
      </div>`;
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-paper-plane"></i> Submit Formal Request';
    }
  } catch (err) {
    msgDiv.style.display = 'block';
    msgDiv.innerHTML = `<div style="background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.4); color:var(--red-400); padding:0.75rem; border-radius:8px; font-size:0.85rem;">
      ❌ Connection error: ${err.message}
    </div>`;
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-paper-plane"></i> Submit Formal Request';
  }
}

// ---- Utilities ----
function getContainer() {
  return document.getElementById('postsContainer') ||
         document.getElementById('complaint-container') ||
         document.querySelector('.main-content');
}

function getTimeAgo(dateStr) {
  if (!dateStr) return 'Recently';
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function showError(msg) {
  const container = getContainer();
  if (container) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <h3>Something went wrong</h3>
        <p>${msg}</p>
        <button onclick="loadComplaints()" class="btn btn-primary" style="margin-top:1rem;">
          <i class="fas fa-rotate-right"></i> Try Again
        </button>
      </div>
    `;
  }
}

function showToast(msg) {
  const toast = document.createElement('div');
  toast.style.cssText = `
    position:fixed; bottom:2rem; right:2rem;
    background:var(--bg-card); border:1.5px solid var(--border-color);
    color:var(--text-primary); padding:0.875rem 1.25rem;
    border-radius:12px; font-size:0.9rem; font-weight:600;
    box-shadow:var(--shadow-lg); z-index:99999;
    animation:slideUp 0.3s ease;
    max-width:400px; display:flex; align-items:center; gap:8px;
  `;
  toast.innerHTML = msg;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 4500);
}

// ---- Auto Init on DOM Load ----
document.addEventListener('DOMContentLoaded', () => {
  if (getContainer()) {
    loadComplaints();
  }

  const searchBtn   = document.getElementById('searchBtn');
  const searchInput = document.getElementById('sidebarSearchInput');
  if (searchBtn && searchInput) {
    searchBtn.addEventListener('click', () => searchReports(searchInput.value));
    searchInput.addEventListener('keypress', e => {
      if (e.key === 'Enter') searchReports(searchInput.value);
    });
  }
});

// ---- Global Exports ----
if (typeof window !== 'undefined') {
  window.loadComplaints     = loadComplaints;
  window.displayComplaints  = displayComplaints;
  window.filterReports      = filterReports;
  window.openReportFishbone = openReportFishbone;
  window.voteOnReport       = voteOnReport;
  window.toggleComments     = toggleComments;
  window.addComment         = addComment;
  window.shareReport        = shareReport;
  window.searchReports      = searchReports;
  window.takeComplaint      = takeComplaint;
  window.updateStatus       = updateStatus;
  window.deleteComplaint    = deleteComplaint;
  window.renderSeverityRadar = renderSeverityRadar;
  window.highlightReport    = highlightReport;
  window.openFundModal      = openFundModal;
  window.submitFundRequest  = submitFundRequest;
  window.reanalyzeReportRootCause = reanalyzeReportRootCause;
}
