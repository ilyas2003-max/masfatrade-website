module.exports = async function handler(req,res) {
  if (req.method !== "POST") return res.status(405).json({error:"Method not allowed"});
  return res.status(409).json({
    error:"Approve/Reject is not available with the 13-column Google Sheet. Use the Meesho delivery and payment confirmation action instead."
  });
};
