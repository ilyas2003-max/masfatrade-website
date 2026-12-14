const { google } = require("googleapis");
const crypto = require("crypto");

function config() {
  const required = ["GOOGLE_SERVICE_ACCOUNT_EMAIL","GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY","GOOGLE_SHEET_ID","ADMIN_PASSWORD"];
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
function adminOnly(req,res) {
  const token = (req.headers.authorization || "").replace(/^Bearer\\s+/i,"");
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
const ORDERS_TAB_ID = 675340174;
async function ordersRange(sheets, cells) {
  let metadata;
  try {
    metadata = await sheets.spreadsheets.get({
      spreadsheetId:process.env.GOOGLE_SHEET_ID,
      fields:"sheets.properties(sheetId,title)"
    });
  } catch (error) {
    error.masfaStage = "spreadsheet_metadata_read";
    throw error;
  }
  const tabs = metadata.data.sheets || [];
  const tab = tabs.find(s => Number(s.properties && s.properties.sheetId) === ORDERS_TAB_ID);
  if (!tab || !tab.properties || !tab.properties.title) {
    const available = tabs.map(s => String(s.properties && s.properties.title || "")).filter(Boolean);
    throw new Error("Orders worksheet tab gid " + ORDERS_TAB_ID + " was not found. Available tabs: " + available.join(", "));
  }
  const title = String(tab.properties.title).replace(/'/g, "''");
  return "'" + title + "'!" + cells;
}
async function readRows() {
  const sheets = sheetsClient();
  const range = await ordersRange(sheets, "A:M");
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId:process.env.GOOGLE_SHEET_ID, range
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
      spreadsheetId:process.env.GOOGLE_SHEET_ID, range,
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
    spreadsheetId:process.env.GOOGLE_SHEET_ID, range,
    valueInputOption:"USER_ENTERED", requestBody:{values:[row]}
  });
}
function hash(value) {
  return crypto.createHash("sha256").update(String(value).trim().toLowerCase()).digest("hex");
}
module.exports = {clean,orderId,readRows,appendOrder,updateRow,adminOnly,hash};
