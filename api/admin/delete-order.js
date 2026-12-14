const {readRows,deleteOrderRow,adminOnly} = require("../_lib");
module.exports = async function handler(req,res) {
  if(req.method!=="POST") return res.status(405).json({error:"Method not allowed"});
  if(!adminOnly(req,res)) return;
  try {
    const orderId=String((req.body||{}).order_id||"").trim();
    if(!orderId) return res.status(400).json({error:"Order ID is required."});
    const rows=await readRows();
    const index=rows.findIndex((row,i)=>i>0 && String(row[0]||"").trim()===orderId);
    if(index<1) return res.status(404).json({error:"Order not found."});
    const row=rows[index]||[];
    const status=String(row[9]||"Pending").trim();
    const purchase=String(row[11]||"").trim().toLowerCase();
    if(status==="Approved" || status==="Delivered" || purchase==="sent" || String(row[10]||"").trim().toLowerCase()==="paid") return res.status(409).json({error:"Approved, delivered, paid or Purchase-sent orders cannot be deleted."});
    await deleteOrderRow(index+1);
    return res.status(200).json({ok:true,message:"Order permanently deleted from Google Sheets."});
  } catch(error) { console.error("Order deletion failed:",error); return res.status(500).json({error:"Could not delete order."}); }
}