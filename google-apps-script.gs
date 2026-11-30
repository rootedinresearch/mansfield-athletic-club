/**
 * Google Apps Script — Mansfield Athletic Club (76063) Founding Roster Lead Capture
 *
 * Setup:
 * 1. Create a new Google Sheet and open Extensions -> Apps Script.
 * 2. Paste this entire file into Code.gs and click Save.
 * 3. Click Deploy -> New deployment -> Select type: Web app.
 * 4. Set "Execute as: Me" and "Who has access: Anyone", then click Deploy.
 * 5. Copy the Web App URL and paste it into GOOGLE_SHEET_WEBHOOK_URL inside index.html.
 */

function doPost(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName('Founding Roster') || ss.insertSheet('Founding Roster');

    if (sheet.getLastRow() === 0) {
      sheet.appendRow([
        'Submitted At',
        'Full Name',
        'Mobile Number',
        'Email Address',
        'Competitions & Workouts',
        'UTM Source',
        'UTM Campaign',
        'Page URL',
        'Mile Proof Verified'
      ]);
      sheet.getRange(1, 1, 1, 9).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }

    const payload = JSON.parse(e.postData.contents || '{}');
    sheet.appendRow([
      payload.submittedAt || new Date().toISOString(),
      payload.name || '',
      payload.phone || '',
      payload.email || '',
      payload.competitions || '',
      payload.utmSource || 'direct',
      payload.utmCampaign || '',
      payload.pageUrl || '',
      'Pending'
    ]);

    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'error', message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
