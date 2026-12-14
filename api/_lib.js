const { google } = require("googleapis");
const crypto = require("crypto");

const DEFAULT_GOOGLE_SHEET_ID = "1ln7R0AWOh2M2zNB0-fEzhQwCt04DZyt3pXg7QjKk_Kw";
const REQUIRED_HEADERS = [
  ["order id"],
  ["customer name"],
  ["mobile", "phone"],
  ["address"],
  ["pin code", "pincode"],
  ["products"],
  ["quantity"],
  ["total (inr)", "total inr", "total"],
  ["meesho order id"],
  ["delivery status"],
  ["payment status"],
  ["meta purchase status", "purchase event status", "purchase status"],
  ["order date"],
 ];

function config() {
  const required = ["GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY", "ADMIN_PASSWORD"];
  const missing = required.filter(k => !process.env[k]);
  if (missing.length) throw new Error("Server configuration is incomplete: " + missing.join(", "));
}
function sheetsClient() {
  config();
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"]
  });
  return google.sheets({version:"v4",auth});
}
function spreadsheetId() {
  // This project is intentionally connected to the spreadsheet supplied by the site owner.
  return DEFAULT_GOOGLE_SHEET_ID;
}
function adminOnly(req,res) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i,"");
  const supplied = Buffer.from(token);
  const expected = Buffer.from(process.env.ADMIN_PASSWORD || "");
  if (!expected.length || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    res.status(401).json({error:"Unauthorized"});
    return false;
  }
  return true;
}
function clean(value,max=500) {
  return String(value ?? "").trim().slice(0,max);
}
function orderId() {
  return "MST-" + Date.now().toString(36).toUpperCase() + "-" + crypto.randomBytes(3).toString("hex").toUpperCase();
}
function normalizeHeader(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}
async function ordersRange(sheets, cells) {
  let metadata;
  try {
    metadata = await sheets.spreadsheets.get({
      spreadsheetId:spreadsheetId(),
      fields:"sheets.properties(sheetId,title)"
    });
  } catch (error) {
    error.masfaStage = "spreadsheet_metadata_read";
    throw error;
  }
  const tabs = metadata.data.sheets || [];
  if (process.env.GOOGLE_SHEET_TAB) {
    const requested = normalizeHeader(process.env.GOOGLE_SHEET_TAB);
    const selected = tabs.find(s => normalizeHeader(s.properties && s.properties.title) === requested);
    if (!selected) {
      throw new Error("Google worksheet tab '" + process.env.GOOGLE_SHEET_TAB + "' was not found. Available tabs: " + tabs.map(s => s.properties && s.properties.title).filter(Boolean).join(", "));
    }
    const title = String(selected.properties.title).replace(/'/g, "''");
    return "'" + title + "'!" + cells;
  }

  // Identify the correct worksheet by its 13 column headings instead of relying on an old tab ID.
  for (const tab of tabs) {
    const title = String(tab.properties && tab.properties.title || "");
    if (!title) continue;
    const safeTitle = title.replace(/'/g, "''");
    let headerResponse;
    try {
      headerResponse = await sheets.spreadsheets.values.get({
        spreadsheetId:spreadsheetId(),
        range:"'" + safeTitle + "'!A1:M1"
      });
    } catch (error) {
      error.masfaStage = "worksheet_header_read";
      error.masfaTab = title;
      throw error;
    }
    const headers = (headerResponse.data.values && headerResponse.data.values[0] || []).map(normalizeHeader);
    const matches = REQUIRED_HEADERS.every((aliases, index) => aliases.includes(headers[index] || ""));
    if (matches) return "'" + safeTitle + "'!" + cells;
  }
  const error = new Error("No worksheet tab has the required 13 MASFA order headings in columns A:M. Check row 1 for the exact 13 headings. Available tabs: " + tabs.map(s => s.properties && s.properties.title).filter(Boolean).join(", "));
  error.masfaStage = "worksheet_header_mismatch";
  throw error;
}
async function readRows() {
  const sheets = sheetsClient();
  const range = await ordersRange(sheets, "A:M");
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId:spreadsheetId(), range
  });
  return response.data.values || [];
}
async function appendOrder(row) {
  if (!Array.isArray(row) || row.length !== 13) {
    throw new Error("Order row must contain exactly 13 values for columns A:M.");
  }
  const sheets = sheetsClient();
  const range = await ordersRange(sheets, "A:M");
  try {
    await sheets.spreadsheets.values.append({
      spreadsheetId:spreadsheetId(), range,
      valueInputOption:"USER_ENTERED", insertDataOption:"INSERT_ROWS",
      requestBody:{values:[row]}
    });
  } catch (error) {
    error.masfaStage = "append_order_row";
    throw error;
  }
}
async function updateRow(rowNumber,row) {
  if (!Array.isArray(row) || row.length !== 13) {
    throw new Error("Updated order row must contain exactly 13 values for columns A:M.");
  }
  const sheets = sheetsClient();
  const range = await ordersRange(sheets, "A"+rowNumber+":M"+rowNumber);
  await sheets.spreadsheets.values.update({
    spreadsheetId:spreadsheetId(), range,
    valueInputOption:"USER_ENTERED", requestBody:{values:[row]}
  });
}
function hash(value) {
  return crypto.createHash("sha256").update(String(value).trim().toLowerCase()).digest("hex");
}
async function deleteOrderRow(rowNumber) {
  const sheets = sheetsClient();
  const metadata = await sheets.spreadsheets.get({spreadsheetId:spreadsheetId(),fields:"sheets.properties(sheetId,title)"});
  for (const tab of (metadata.data.sheets || [])) {
    const title = String(tab.properties && tab.properties.title || ""); if (!title) continue;
    const safeTitle = title.replace(/'/g, "''");
    const response = await sheets.spreadsheets.values.get({spreadsheetId:spreadsheetId(),range:"'"+safeTitle+"'!A1:M1"});
    const headers = (response.data.values && response.data.values[0] || []).map(normalizeHeader);
    if (REQUIRED_HEADERS.every((aliases,index)=>aliases.includes(headers[index]||""))) {
      await sheets.spreadsheets.batchUpdate({spreadsheetId:spreadsheetId(),requestBody:{requests:[{deleteDimension:{range:{sheetId:tab.properties.sheetId,dimension:"ROWS",startIndex:rowNumber-1,endIndex:rowNumber}}}]}});
      return;
    }
  }
  throw new Error("Could not identify the 13-column MASFA worksheet for deletion.");
}
module.exports = {clean,orderId,readRows,appendOrder,updateRow,deleteOrderRow,adminOnly,hash};
