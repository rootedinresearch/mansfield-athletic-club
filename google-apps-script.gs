/**
 * Mansfield Athletic Club — Google Sheets signup receiver.
 * Paste into the spreadsheet's Extensions > Apps Script editor.
 * Run setup() once and authorize it BEFORE deploying as a Web app.
 * Deploy with Execute as: Me and Who has access: Anyone.
 * Keep the spreadsheet private; only the signup receiver is public.
 */

const ROSTER_HEADERS = [
  'Submitted At', 'Full Name', 'Mobile Number', 'Email Address',
  'Competitions & Workouts', 'UTM Source', 'UTM Campaign', 'Page URL',
  'Mile Proof Verified'
];

function setup() {
  // This active-file lookup is available in the editor, not in web-app requests.
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('Run setup from the spreadsheet-bound script editor.');
  PropertiesService.getScriptProperties().setProperty('ROSTER_SPREADSHEET_ID', spreadsheet.getId());
  getRosterSheet_(spreadsheet);
}

function getRosterSheet_(spreadsheet) {
  const sheet = spreadsheet.getSheetByName('Founding Roster') || spreadsheet.insertSheet('Founding Roster');
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(ROSTER_HEADERS);
    sheet.getRange(1, 1, 1, ROSTER_HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function textCell_(value, limit) {
  const text = String(value == null ? '' : value).trim().slice(0, limit);
  // Prevent submitted values from becoming spreadsheet formulas.
  return /^[=+@-]/.test(text) ? "'" + text : text;
}

function jsonResponse_(body) {
  return ContentService.createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw || raw.length > 20000) return jsonResponse_({ status: 'error', message: 'Invalid request.' });
    const payload = JSON.parse(raw);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return jsonResponse_({ status: 'error', message: 'Invalid request.' });
    }
    if (!['name', 'phone', 'email'].every(key => typeof payload[key] === 'string' && payload[key].trim())) {
      return jsonResponse_({ status: 'error', message: 'Name, phone, and email are required.' });
    }
    const spreadsheetId = PropertiesService.getScriptProperties().getProperty('ROSTER_SPREADSHEET_ID');
    if (!spreadsheetId) throw new Error('Run setup() before deploying.');
    lock.waitLock(10000);
    locked = true;
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const sheet = getRosterSheet_(spreadsheet);
    sheet.appendRow([
      new Date().toISOString(),
      textCell_(payload.name, 200),
      textCell_(payload.phone, 80),
      textCell_(payload.email, 320),
      textCell_(payload.competitions, 2000),
      textCell_(payload.utmSource || 'direct', 200),
      textCell_(payload.utmCampaign, 500),
      textCell_(payload.pageUrl, 2000),
      'Pending'
    ]);
    SpreadsheetApp.flush();
    return jsonResponse_({ status: 'ok' });
  } catch (err) {
    // Do not return spreadsheet details or submission data to public callers.
    return jsonResponse_({ status: 'error', message: 'Unable to save signup.' });
  } finally {
    if (locked) lock.releaseLock();
  }
}
