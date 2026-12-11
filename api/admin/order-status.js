const {readRows,updateRow,adminOnly} = require("../_lib");
module.exports = async function handler(req,res) {
  if (req.method !== "POST") return res.status(405).json({error:"Method not allowed"});
  if (!adminOnly(req,res)) return;
  try {
    const {order_id,approval_status} = req.body || {};
    if (!order_id || !["Approved","Rejected"].includes(approval_status)) return res.status(400).json({error:"A valid order ID and approval status are required."});
    const rows = await readRows();
    const index = rows.findIndex((r,i)=>i>0 && r[0]===String(order_id));
    if (index<1) return res.status(404).json({error:"Order not found."});
    const row = rows[index].slice();
    if (row[11] === "Sent") return res.status(409).json({error:"This order already has a Purchase event and cannot be changed here."});
    while(row.length<14) row.push("");
    row[13] = approval_status;
    await updateRow(index+1,row);
    return res.status(200).json({ok:true,message:"Order "+approval_status.toLowerCase()+" successfully."});
  } catch(error) {
    console.error("Order approval update failed:",error);
    return res.status(500).json({error:"Could not update order status."});
  }
};