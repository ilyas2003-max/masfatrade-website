const {readRows,updateRow,adminOnly,hash} = require("../_lib");
const crypto = require("crypto");

module.exports = async function handler(req,res) {
  if (req.method !== "POST") return res.status(405).json({error:"Method not allowed"});
  if (!adminOnly(req,res)) return;
  try {
    const {order_id,meesho_order_id} = req.body || {};
    if (!order_id || !meesho_order_id) return res.status(400).json({error:"Order ID and Meesho Order ID are required."});
    if (!process.env.META_ACCESS_TOKEN || !process.env.META_PIXEL_ID) {
      return res.status(503).json({error:"Meta Conversions API is not configured yet."});
    }
    const rows = await readRows();
    const index = rows.findIndex((r,i)=>i>0 && r[0]===String(order_id));
    if (index<1) return res.status(404).json({error:"Order not found."});
    const row = (rows[index] || []).slice(0,15);
    while (row.length < 15) row.push("");
    if (String(row[11]).toLowerCase() === "sent") {
      return res.status(200).json({ok:true,message:"Purchase event was already sent for this order."});
    }

    // This admin action explicitly confirms that delivery and payment have both been verified.
    row[9] = "Delivered";
    row[13] = "Completed";
    row[10] = "Paid";
    row[8] = String(meesho_order_id).trim().slice(0,100);

    const eventId = "masfa_" + crypto.createHash("sha256").update(String(order_id)).digest("hex").slice(0,32);
    const phone = String(row[2]||"").replace(/\D/g,"");
    const userData = {ph:[hash(phone)],country:[hash("in")]};
    const event = {
      event_name:"Purchase",event_time:Math.floor(Date.now()/1000),event_id:eventId,
      action_source:"website",event_source_url:process.env.PUBLIC_SITE_URL || "https://masfatrade-website.vercel.app/",
      user_data:userData,
      custom_data:{currency:"INR",value:Number(row[7])||0,content_type:"product",content_name:String(row[5]||"MASFA Trade order")}
    };
    const response = await fetch("https://graph.facebook.com/v22.0/"+encodeURIComponent(process.env.META_PIXEL_ID)+"/events?access_token="+encodeURIComponent(process.env.META_ACCESS_TOKEN),{
      method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({data:[event]})
    });
    const result = await response.json();
    if (!response.ok || result.error) {
      console.error("Meta CAPI error:",result);
      return res.status(502).json({error:"Meta did not accept the Purchase event. The order remains unmarked as sent."});
    }
    row[11] = "Sent";
    await updateRow(index+1,row);
    return res.status(200).json({ok:true,message:"Order marked delivered and paid; Purchase event accepted by Meta.",meta_events_received:result.events_received});
  } catch(error) {
    console.error("Delivery confirmation failed:",error);
    return res.status(500).json({error:"Could not confirm this order."});
  }
};
