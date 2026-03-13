// ============================================================
// Node.js Server
// Serves index.html and handles API calls backed by a TSV file.
// Usage:
//   node server.js          (port 3000)
// ============================================================

'use strict';

const http = require('http');
const fs   = require('fs');
const path = require('path');
const url  = require('url');

const PORT = parseInt(process.argv[2]) || 3000;
const TSV  = path.join(__dirname, 'schedules.tsv');

// Column order for the TSV file
const COLS = [
  'schedule_name', 'user_name',
  'mon_string', 'tue_string', 'wed_string', 'thur_string',
  'fri_string', 'sat_string', 'sun_string',
  'schedule_interval', 'schedule_start', 'schedule_end', 'schedule_duration',
];

// ============================================================
// TSV STORAGE
// ============================================================

function readRows() {
  if (!fs.existsSync(TSV)) return [];
  const text  = fs.readFileSync(TSV, 'utf8');
  const lines = text.split('\n').filter(Boolean);
  if (lines.length < 2) return [];
  return lines.slice(1).map(line => {
    const cells = line.split('\t');
    const row   = {};
    COLS.forEach((col, i) => { row[col] = cells[i] != null ? cells[i] : ''; });
    return row;
  });
}

function writeRows(rows) {
  const lines = [COLS.join('\t')];
  for (const row of rows) {
    lines.push(COLS.map(col => String(row[col] != null ? row[col] : '')).join('\t'));
  }
  fs.writeFileSync(TSV, lines.join('\n') + '\n', 'utf8');
}

// ============================================================
// BUSINESS LOGIC
// ============================================================

function adminLogin({ password }) {
  // Change this password before deploying publicly.
  return password === 'admin123';
}

function getSchedules() {
  const rows = readRows();
  const seen = {};
  for (const row of rows) {
    const name = row.schedule_name.trim();
    if (!name || seen[name]) continue;
    seen[name] = {
      name,
      interval: Number(row.schedule_interval),
      start:    Number(row.schedule_start),
      end:      Number(row.schedule_end),
      duration: Number(row.schedule_duration),
    };
  }
  return Object.values(seen);
}

function addSchedule({ name, interval, start, end, duration }) {
  if (!name || !interval || start == null || end == null || !duration) {
    return { success: false, message: 'Missing fields.' };
  }
  if (Number(end) <= Number(start)) {
    return { success: false, message: 'End must be after start.' };
  }

  const rows  = readRows();
  const lower = name.toLowerCase();

  if (rows.some(r => r.schedule_name.trim().toLowerCase() === lower)) {
    return { success: false, message: 'A schedule with that name already exists.' };
  }

  const slotCount = Math.floor((Number(end) - Number(start)) / Number(interval));
  if (slotCount < 1) {
    return { success: false, message: 'No slots exist in that time range with that interval.' };
  }

  // Write a meta row (empty user_name) to store the schedule definition
  rows.push({
    schedule_name: name, user_name: '',
    mon_string: '', tue_string: '', wed_string: '',
    thur_string: '', fri_string: '', sat_string: '', sun_string: '',
    schedule_interval: interval, schedule_start: start,
    schedule_end: end, schedule_duration: duration,
  });
  writeRows(rows);

  return { success: true, slots: slotCount };
}

function getUserData({ scheduleName, userName }) {
  const rows = readRows();
  const nameLower = scheduleName.trim().toLowerCase();

  const meta = rows.find(r => r.schedule_name.trim().toLowerCase() === nameLower);
  if (!meta) {
    return { success: false, message: 'Schedule not found. Check the name and try again.' };
  }

  const info = {
    interval: Number(meta.schedule_interval),
    start:    Number(meta.schedule_start),
    end:      Number(meta.schedule_end),
    duration: Number(meta.schedule_duration),
  };

  const slotCount = Math.floor((info.end - info.start) / info.interval);
  const empty     = '0'.repeat(slotCount);
  const userLower = userName.trim().toLowerCase();

  const userRow = rows.find(r =>
    r.schedule_name.trim().toLowerCase() === nameLower &&
    r.user_name.trim().toLowerCase()     === userLower
  );

  const userData = userRow
    ? {
        mon:  userRow.mon_string,  tue:  userRow.tue_string,
        wed:  userRow.wed_string,  thur: userRow.thur_string,
        fri:  userRow.fri_string,  sat:  userRow.sat_string,
        sun:  userRow.sun_string,
      }
    : { mon: empty, tue: empty, wed: empty, thur: empty, fri: empty, sat: empty, sun: empty };

  return { success: true, scheduleInfo: info, userData, isNew: !userRow };
}

function saveUserData({ scheduleName, userName, days }) {
  const rows      = readRows();
  const nameLower = scheduleName.trim().toLowerCase();

  const meta = rows.find(r => r.schedule_name.trim().toLowerCase() === nameLower);
  if (!meta) {
    return { success: false, message: 'Schedule not found.' };
  }

  const info = {
    interval: Number(meta.schedule_interval),
    start:    Number(meta.schedule_start),
    end:      Number(meta.schedule_end),
    duration: Number(meta.schedule_duration),
  };

  const slotCount = Math.floor((info.end - info.start) / info.interval);

  // Sanitize: ensure correct length, only 0 and 1 characters
  function sanitize(str) {
    return String(str || '').replace(/[^01]/g, '0').padEnd(slotCount, '0').slice(0, slotCount);
  }

  const userLower = userName.trim().toLowerCase();
  const existingIndex = rows.findIndex(r =>
    r.schedule_name.trim().toLowerCase() === nameLower &&
    r.user_name.trim().toLowerCase()     === userLower
  );

  const newRow = {
    schedule_name: scheduleName, user_name: userName,
    mon_string:  sanitize(days.mon),  tue_string:  sanitize(days.tue),
    wed_string:  sanitize(days.wed),  thur_string: sanitize(days.thur),
    fri_string:  sanitize(days.fri),  sat_string:  sanitize(days.sat),
    sun_string:  sanitize(days.sun),
    schedule_interval: info.interval, schedule_start: info.start,
    schedule_end:      info.end,      schedule_duration: info.duration,
  };

  if (existingIndex === -1) rows.push(newRow);
  else                       rows[existingIndex] = newRow;

  writeRows(rows);
  return { success: true };
}

function getScheduleMatrix({ scheduleName }) {
  const rows      = readRows();
  const nameLower = scheduleName.trim().toLowerCase();

  const meta = rows.find(r => r.schedule_name.trim().toLowerCase() === nameLower);
  if (!meta) {
    return { success: false, message: 'Schedule not found.' };
  }

  const info = {
    interval: Number(meta.schedule_interval),
    start:    Number(meta.schedule_start),
    end:      Number(meta.schedule_end),
    duration: Number(meta.schedule_duration),
  };

  const users = {};
  for (const row of rows) {
    if (row.schedule_name.trim().toLowerCase() !== nameLower) continue;
    if (!row.user_name.trim()) continue;
    users[row.user_name.trim()] = {
      mon:  row.mon_string,  tue:  row.tue_string,
      wed:  row.wed_string,  thur: row.thur_string,
      fri:  row.fri_string,  sat:  row.sat_string,
      sun:  row.sun_string,
    };
  }

  return { success: true, scheduleInfo: info, users };
}

// ============================================================
// ROUTING
// ============================================================

const API_HANDLERS = {
  adminLogin,
  getSchedules,
  addSchedule,
  getUserData,
  saveUserData,
  getScheduleMatrix,
};

function sendJson(res, data, status) {
  const body = JSON.stringify(data);
  res.writeHead(status || 200, {
    'Content-Type':                'application/json',
    'Content-Length':              Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

function serveFile(res, filePath, mime) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404); res.end('Not found'); return;
  }
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(filePath).pipe(res);
}

// ============================================================
// SERVER
// ============================================================

const server = http.createServer((req, res) => {
  const { pathname } = url.parse(req.url);

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin':  '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  // Serve frontend
  if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
    return serveFile(res, path.join(__dirname, 'index.html'), 'text/html; charset=utf-8');
  }

  // API endpoint: POST /api/<methodName>
  if (req.method === 'POST' && pathname.startsWith('/api/')) {
    const methodName = pathname.slice(5);
    const handler    = API_HANDLERS[methodName];

    if (!handler) {
      return sendJson(res, { error: 'Unknown method: ' + methodName }, 404);
    }

    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const args   = body ? JSON.parse(body) : {};
        const result = handler(args);
        sendJson(res, result);
      } catch (err) {
        sendJson(res, { error: err.message }, 500);
      }
    });
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, () => {
  console.log('ScheduleSync is running.');
  console.log('  URL:  http://localhost:' + PORT);
  console.log('  Data: ' + TSV);
  console.log('');
  console.log('Press Ctrl+C to stop.');
});