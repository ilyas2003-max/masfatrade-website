const {readRows,updateRow,adminOnly} = require("../_lib");
module.exports = async function handler(req,res) {
  if (req.method !== "POST") return res.status(405).json({error:"Method not allowed"});
  if (!adminOnly(req,res)) return;
  try {
    const orderId=String((req.body||{}).order_id||"").trim();
    const status=String((req.body||{}).status||"").trim();
    if (!orderId || !["Approved","Rejected"].includes(status)) return res.status(400).json({error:"A valid order ID and Approved or Rejected status are required."});
    const rows=await readRows();
    const index=rows.findIndex((row,i)=>i>0 && String(row[0]||"").trim()===orderId);
    if(index<1) return res.status(404).json({error:"Order not found."});
    const row=(rows[index]||[]).slice(0,13); while(row.length<13) row.push("");
    const current=String(row[9]||"Pending").trim();
    if(["Approved","Rejected","Delivered"].includes(current) || String(row[11]||"").trim().toLowerCase()==="sent") return res.status(409).json({error:"This order has already moved beyond pending approval and cannot be changed here."});
    row[9]=status;
    await updateRow(index+1,row);
    return res.status(200).json({ok:true,message:"Order "+status.toLowerCase()+" successfully."});
  } catch(error) { console.error("Order approval/rejection failed:",error); return res.status(500).json({error:"Could not update order status."}); }
}