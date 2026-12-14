const {readRows,updateRow,adminOnly,hash} = require("../_lib");
const crypto = require("crypto");

function safeError(error) {
  const apiMessage = error && error.response && error.response.data &&
    error.response.data.error && error.response.data.error.message;
  return String(apiMessage || (error && error.message) || "Unknown server error").slice(0,500);
}

module.exports = async function handler(req,res) {
  if (req.method !== "POST") return res.status(405).json({error:"Method not allowed"});
  if (!adminOnly(req,res)) return;
  try {
    const {order_id,meesho_order_id,total_inr} = req.body || {};
    const orderId = String(order_id || "").trim();
    const meeshoId = String(meesho_order_id || "").trim();
    const purchaseValue = Number(total_inr);
    if (!orderId || !meeshoId) {
      return res.status(400).json({error:"Order ID and Meesho Order ID are required."});
    }
    if (!Number.isFinite(purchaseValue) || purchaseValue <= 0) {
      return res.status(400).json({error:"Enter the actual order total in INR. A valid amount is required before sending Meta Purchase."});
    }

    let rows;
    try {
      rows = await readRows();
    } catch (error) {
      console.error("MASFA confirm: Google Sheets read failed:", error);
      return res.status(502).json({error:"Could not read the 13-column Google Sheet: " + safeError(error)});
    }

    const index = rows.findIndex((r,i)=>i>0 && String(r[0] || "").trim() === orderId);
    if (index < 1) return res.status(404).json({error:"Order not found in the connected Google Sheet."});

    const row = (rows[index] || []).slice(0,13);
    while (row.length < 13) row.push("");
    if (String(row[9] || "").trim() !== "Approved") {
      return res.status(409).json({error:"Approve this order in the admin panel before confirming delivery and payment."});
    }

    if (String(row[11]).trim().toLowerCase() === "sent") {
      return res.status(200).json({ok:true,message:"Purchase event was already sent for this order."});
    }

    // Save the delivery/payment confirmation first. This writes only columns A:M.
    row[7] = purchaseValue.toFixed(2);
    row[8] = meeshoId.slice(0,100);
    row[9] = "Delivered";
    row[10] = "Paid";
    if (!row[11]) row[11] = "Pending";
    try {
      await updateRow(index+1,row);
    } catch (error) {
      console.error("MASFA confirm: Google Sheets update failed:", error);
      return res.status(502).json({error:"Could not update this order in Google Sheets (columns A:M): " + safeError(error)});
    }

    // Keep the verified delivery/payment status even if Meta is temporarily unavailable.
    if (!process.env.META_ACCESS_TOKEN || !process.env.META_PIXEL_ID) {
      return res.status(503).json({
        error:"Delivery and payment were saved in Google Sheets. Meta Purchase is still pending because META_ACCESS_TOKEN or META_PIXEL_ID is missing from Vercel Production environment variables."
      });
    }

    const eventId = "masfa_" + crypto.createHash("sha256").update(orderId).digest("hex").slice(0,32);
    const phone = String(row[2] || "").replace(/\D/g,"");
    const userData = {country:[hash("in")]};
    const userAgent = String(req.headers["user-agent"] || "").trim();
    if (userAgent) userData.client_user_agent = userAgent;
    const forwardedFor = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    if (forwardedFor) userData.client_ip_address = forwardedFor;
    if (phone) userData.ph = [hash(phone)];
    const event = {
      event_name:"Purchase",
      event_time:Math.floor(Date.now()/1000),
      event_id:eventId,
      action_source:"website",
      event_source_url:process.env.PUBLIC_SITE_URL || "https://masfatrade-website.vercel.app/",
      user_data:userData,
      custom_data:{
        currency:"INR",
        value:purchaseValue,
        content_type:"product",
        content_name:String(row[5] || "MASFA Trade order")
      }
    };

    let result;
    try {
      const payload = {data:[event]};
      // Set META_TEST_EVENT_CODE only while running a controlled Test Events check.
      if (process.env.META_TEST_EVENT_CODE) payload.test_event_code = process.env.META_TEST_EVENT_CODE;
      const response = await fetch(
        "https://graph.facebook.com/v22.0/" + encodeURIComponent(process.env.META_PIXEL_ID) +
        "/events?access_token=" + encodeURIComponent(process.env.META_ACCESS_TOKEN),
        {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)}
      );
      result = await response.json();
      if (!response.ok || result.error) {
        console.error("MASFA confirm: Meta CAPI rejected event:", result);
        return res.status(502).json({
          error:"Delivery and payment are saved in Google Sheets, but Meta rejected the Purchase event: " +
            String(result.error && result.error.message || "Check the Meta Pixel ID, access token and Events Manager diagnostics.").slice(0,400)
        });
      }
    } catch (error) {
      console.error("MASFA confirm: Meta request failed:", error);
      return res.status(502).json({
        error:"Delivery and payment are saved in Google Sheets, but the Meta Purchase request failed: " + safeError(error)
      });
    }

    row[11] = "Sent";
    try {
      await updateRow(index+1,row);
    } catch (error) {
      console.error("MASFA confirm: Purchase accepted but sheet status update failed:", error);
      return res.status(502).json({
        error:"Meta accepted the Purchase event, but Google Sheets could not update column L to Sent. Retrying uses the same event ID to help Meta deduplicate it. Sheets error: " + safeError(error)
      });
    }

    return res.status(200).json({
      ok:true,
      message:"Order marked delivered and paid; Purchase event accepted by Meta.",
      meta_events_received:result.events_received
    });
  } catch(error) {
    console.error("MASFA delivery confirmation unexpected failure:",error);
    return res.status(500).json({error:"Delivery/payment confirmation failed: " + safeError(error)});
  }
};
