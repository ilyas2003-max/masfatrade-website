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
    if (!name || !/^[0-9+ ]{10,15}$/.test(phone) || !address || !/^\d{6}$/.test(pin) || !items.length || items.length > 30) {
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
    const createdAt = new Date().toISOString();
    const row = [
      id,name,phone,address,pin,products,
      safeItems.reduce((sum,x)=>sum+x.quantity,0),total,"",
      "Pending","Pending","Not sent",createdAt,"Pending",createdAt
    ];
    if (row.length !== 15) throw new Error("Internal order row must contain exactly 15 columns.");
    await appendOrder(row);
    return res.status(201).json({ok:true,order_id:id,message:"Your order has been submitted successfully."});
  } catch (error) {
    // Detailed diagnostics stay in Vercel Function Logs; never return secrets or customer data.
    console.error("Order submission failed:", {
      stage: error && error.masfaStage || "before_or_during_sheet_write",
      message: error && error.message,
      code: error && (error.code || error.status),
      googleError: error && error.response && error.response.data && error.response.data.error
        ? {
            code: error.response.data.error.code,
            status: error.response.data.error.status,
            message: error.response.data.error.message
          }
        : undefined
    });
    const message = String(error && error.message || "");
    const code = Number(error && (error.code || error.status || (error.response && error.response.status))) || 0;
    let userMessage = "Order could not be saved. Please try again later.";
    if (message.includes("Server configuration is incomplete")) {
      userMessage = message;
    } else if (message.includes("Orders worksheet tab gid")) {
      userMessage = message;
    } else if (code === 404) {
      userMessage = "Google could not find this spreadsheet. In Vercel, check that GOOGLE_SHEET_ID contains only the ID from the URL (not the full URL), and that the sheet is shared with the service-account email.";
    } else if (/DECODER|PEM|private key|invalid.*key/i.test(message)) {
      userMessage = "Google service-account private key is not in a valid format. Check GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY in Vercel.";
    } else if (code === 403 || /permission|not have permission|forbidden/i.test(message)) {
      const stage = error && error.masfaStage;
      userMessage = stage === "spreadsheet_metadata_read"
        ? "Google denied access while reading the spreadsheet. Verify GOOGLE_SHEET_ID and that the exact service-account email in Vercel has Editor access."
        : stage === "append_order_row"
          ? "Google allowed the spreadsheet lookup but denied writing the order. Check that the exact service-account email in Vercel has Editor access to this spreadsheet."
          : "Google Sheets denied access. Check the service-account identity and spreadsheet sharing.";
    } else if (code === 404 || /not found/i.test(message)) {
      userMessage = "Google spreadsheet or sheet tab was not found. Check GOOGLE_SHEET_ID and the spreadsheet tab.";
    } else if (code === 400) {
      userMessage = "Google Sheets rejected the order data or range. Check the spreadsheet tab and its column layout.";
    }
    return res.status(500).json({error:userMessage});
  }
};
