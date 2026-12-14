const {readRows,adminOnly} = require("../_lib");
module.exports = async function handler(req,res) {
  if (req.method !== "GET") return res.status(405).json({error:"Method not allowed"});
  if (!adminOnly(req,res)) return;
  try {
    const rows = await readRows();
    const orders = rows.slice(1).map((r,i)=>({
      row_number:i+2,order_id:r[0]||"",customer_name:r[1]||"",mobile:r[2]||"",
      address:r[3]||"",pin_code:r[4]||"",products:r[5]||"",quantity:r[6]||"",
      total_inr:r[7]||"",meesho_order_id:r[8]||"",delivery_status:r[9]||"Pending",
      payment_status:r[10]||"Pending",purchase_event_status:r[11]||"Not sent",order_date:r[12]||"",order_status:r[13]||"New",created_at:r[14]||""
    })).reverse();
    return res.status(200).json({orders});
  } catch(error) {
    console.error("Admin order listing failed:",error);
    return res.status(500).json({error:"Could not load orders."});
  }
};
