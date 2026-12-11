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
async function readRows() {
  const sheets = sheetsClient();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId:process.env.GOOGLE_SHEET_ID, range:"A:M"
  });
  return response.data.values || [];
}
async function appendOrder(row) {
  const sheets = sheetsClient();
  await sheets.spreadsheets.values.append({
    spreadsheetId:process.env.GOOGLE_SHEET_ID, range:"A:M",
    valueInputOption:"USER_ENTERED", insertDataOption:"INSERT_ROWS",
    requestBody:{values:[row]}
  });
}
async function updateRow(rowNumber,row) {
  const sheets = sheetsClient();
  await sheets.spreadsheets.values.update({
    spreadsheetId:process.env.GOOGLE_SHEET_ID, range:"A"+rowNumber+":M"+rowNumber,
    valueInputOption:"USER_ENTERED", requestBody:{values:[row]}
  });
}
function hash(value) {
  return crypto.createHash("sha256").update(String(value).trim().toLowerCase()).digest("hex");
}
module.exports = {clean,orderId,readRows,appendOrder,updateRow,adminOnly,hash};
