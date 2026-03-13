

var SHEET_NAME = 'Schedules';

// Column order in the sheet
var COLS = [
  'schedule_name', 'user_name',
  'mon_string', 'tue_string', 'wed_string', 'thur_string',
  'fri_string', 'sat_string', 'sun_string',
  'schedule_interval', 'schedule_start', 'schedule_end', 'schedule_duration',
];

// ============================================================
// ENTRY POINT
// ============================================================

function doGet() {
  return HtmlService
    .createHtmlOutputFromFile('Index')
    .setTitle('ScheduleSync')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ============================================================
// SHEET ACCESS
// ============================================================

function getSheet() {
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(COLS);
    sheet.getRange(1, 1, 1, COLS.length).setFontWeight('bold');
  }
  return sheet;
}

function readRows() {
  var sheet  = getSheet();
  var data   = sheet.getDataRange().getValues();
  var rows   = [];
  if (data.length < 2) return rows;
  for (var i = 1; i < data.length; i++) {
    var row = {};
    COLS.forEach(function(col, j) { row[col] = String(data[i][j] != null ? data[i][j] : ''); });
    rows.push(row);
  }
  return rows;
}

// ============================================================
// AUTHENTICATION
// ============================================================

// Change this password before deploying.
function adminLogin(password) {
  return password === 'admin123';
}

// ============================================================
// SCHEDULE MANAGEMENT
// ============================================================

function getSchedules() {
  var rows = readRows();
  var seen = {};
  for (var i = 0; i < rows.length; i++) {
    var name = rows[i].schedule_name.trim();
    if (!name || seen[name]) continue;
    seen[name] = {
      name:     name,
      interval: Number(rows[i].schedule_interval),
      start:    Number(rows[i].schedule_start),
      end:      Number(rows[i].schedule_end),
      duration: Number(rows[i].schedule_duration),
    };
  }
  return Object.values(seen);
}

function addSchedule(name, interval, start, end, duration) {
  if (!name || !interval || start == null || end == null || !duration) {
    return { success: false, message: 'Missing fields.' };
  }
  if (Number(end) <= Number(start)) {
    return { success: false, message: 'End must be after start.' };
  }

  var rows      = readRows();
  var nameLower = name.trim().toLowerCase();

  for (var i = 0; i < rows.length; i++) {
    if (rows[i].schedule_name.trim().toLowerCase() === nameLower) {
      return { success: false, message: 'A schedule with that name already exists.' };
    }
  }

  var slotCount = Math.floor((Number(end) - Number(start)) / Number(interval));
  if (slotCount < 1) {
    return { success: false, message: 'No slots exist in that time range with that interval.' };
  }

  // Append a meta row (empty user_name) to define the schedule
  getSheet().appendRow([
    name, '',
    '', '', '', '', '', '', '',
    interval, start, end, duration,
  ]);

  return { success: true, slots: slotCount };
}

// ============================================================
// USER DATA
// ============================================================

function getUserData(scheduleName, userName) {
  var rows      = readRows();
  var nameLower = scheduleName.trim().toLowerCase();
  var userLower = userName.trim().toLowerCase();
  var meta      = null;
  var userRow   = null;

  for (var i = 0; i < rows.length; i++) {
    if (rows[i].schedule_name.trim().toLowerCase() !== nameLower) continue;
    if (!meta) {
      meta = {
        interval: Number(rows[i].schedule_interval),
        start:    Number(rows[i].schedule_start),
        end:      Number(rows[i].schedule_end),
        duration: Number(rows[i].schedule_duration),
      };
    }
    if (rows[i].user_name.trim().toLowerCase() === userLower) {
      userRow = rows[i];
    }
  }

  if (!meta) {
    return { success: false, message: 'Schedule not found. Check the name and try again.' };
  }

  var slotCount = Math.floor((meta.end - meta.start) / meta.interval);
  var empty     = new Array(slotCount + 1).join('0');

  var userData = userRow
    ? {
        mon: userRow.mon_string, tue:  userRow.tue_string,
        wed: userRow.wed_string, thur: userRow.thur_string,
        fri: userRow.fri_string, sat:  userRow.sat_string,
        sun: userRow.sun_string,
      }
    : { mon: empty, tue: empty, wed: empty, thur: empty, fri: empty, sat: empty, sun: empty };

  return { success: true, scheduleInfo: meta, userData: userData, isNew: !userRow };
}

function saveUserData(scheduleName, userName, days) {
  var rows      = readRows();
  var sheet     = getSheet();
  var nameLower = scheduleName.trim().toLowerCase();
  var userLower = userName.trim().toLowerCase();
  var meta      = null;

  for (var i = 0; i < rows.length; i++) {
    if (rows[i].schedule_name.trim().toLowerCase() !== nameLower) continue;
    if (!meta) {
      meta = {
        interval: Number(rows[i].schedule_interval),
        start:    Number(rows[i].schedule_start),
        end:      Number(rows[i].schedule_end),
        duration: Number(rows[i].schedule_duration),
      };
    }
  }

  if (!meta) return { success: false, message: 'Schedule not found.' };

  var slotCount = Math.floor((meta.end - meta.start) / meta.interval);

  function sanitize(str) {
    return String(str || '').replace(/[^01]/g, '0').padEnd(slotCount, '0').slice(0, slotCount);
  }

  // Find existing user row index in the sheet (1-based, offset by header)
  var existingSheetRow = -1;
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].schedule_name.trim().toLowerCase() === nameLower &&
        rows[i].user_name.trim().toLowerCase()     === userLower) {
      existingSheetRow = i + 2; // +1 for header, +1 for 1-based index
    }
  }

  var newRow = [
    scheduleName, userName,
    sanitize(days.mon),  sanitize(days.tue),
    sanitize(days.wed),  sanitize(days.thur),
    sanitize(days.fri),  sanitize(days.sat),
    sanitize(days.sun),
    meta.interval, meta.start, meta.end, meta.duration,
  ];

  if (existingSheetRow === -1) {
    sheet.appendRow(newRow);
  } else {
    sheet.getRange(existingSheetRow, 1, 1, newRow.length).setValues([newRow]);
  }

  return { success: true };
}

// ============================================================
// MATRIX (admin view and heatmap)
// ============================================================

function getScheduleMatrix(scheduleName) {
  var rows      = readRows();
  var nameLower = scheduleName.trim().toLowerCase();
  var meta      = null;
  var users     = {};

  for (var i = 0; i < rows.length; i++) {
    if (rows[i].schedule_name.trim().toLowerCase() !== nameLower) continue;
    if (!meta) {
      meta = {
        interval: Number(rows[i].schedule_interval),
        start:    Number(rows[i].schedule_start),
        end:      Number(rows[i].schedule_end),
        duration: Number(rows[i].schedule_duration),
      };
    }
    var uname = rows[i].user_name.trim();
    if (!uname) continue;
    users[uname] = {
      mon:  rows[i].mon_string,  tue:  rows[i].tue_string,
      wed:  rows[i].wed_string,  thur: rows[i].thur_string,
      fri:  rows[i].fri_string,  sat:  rows[i].sat_string,
      sun:  rows[i].sun_string,
    };
  }

  if (!meta) return { success: false, message: 'Schedule not found.' };
  return { success: true, scheduleInfo: meta, users: users };
}