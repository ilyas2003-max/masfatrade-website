const {clean,orderId,appendOrder} = require("./_lib");

module.exports = async function handler(req,res) {
  if (req.method !== "POST") return res.status(405).json({error:"Method not allowed"});
  try {
    const body = req.body || {};
    const customer = body.customer || {};
    const items = Array.isArray(body.items) ? body.items : [];
    const name = clean(customer.name,100);
    const phone = clean(customer.phone,20);
    const address = clean(customer.address,500);
    const pin = clean(customer.pin,6);
    if (!name || !/^[0-9+ ]{10,15}$/.test(phone) || !address || !/^\\d{6}$/.test(pin) || !items.length || items.length > 30) {
      return res.status(400).json({error:"Please provide valid customer details and order items."});
    }
    const safeItems = items.map(item => ({
      product_name:clean(item.product_name,120),
      quantity:Math.max(1,Math.min(99,Number.parseInt(item.quantity,10)||1)),
      unit_price:Number.isFinite(Number(item.unit_price)) && Number(item.unit_price)>0 ? Number(item.unit_price) : null
    })).filter(item => item.product_name);
    if (!safeItems.length) return res.status(400).json({error:"No valid products in this order."});
    const total = safeItems.every(x => x.unit_price !== null)
      ? safeItems.reduce((sum,x)=>sum+x.quantity*x.unit_price,0) : "";
    const id = orderId();
    const products = safeItems.map(x=>x.product_name+" x "+x.quantity).join("; ");
    const row = [
      id,name,phone,address,pin,products,
      safeItems.reduce((sum,x)=>sum+x.quantity,0),total,"",
      "Pending","Pending","Not sent",new Date().toISOString(),"Pending"
    ];
    await appendOrder(row);
    return res.status(201).json({ok:true,order_id:id,message:"Your order has been submitted successfully."});
  } catch (error) {
    console.error("Order submission failed:",error);
    return res.status(500).json({error:"We could not submit your order. Please try again later."});
  }
};
