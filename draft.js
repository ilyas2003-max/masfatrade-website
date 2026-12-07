/* Keeps admin changes in this browser so the catalogue shows them at once (when opened from this computer). */
const Draft = (() => {
  /* Joins the older separate text fields into the single "desc" field. */
  const merge = data => {
    for (const p of data.products) {
      if (p.desc === undefined) {
        const block = (title, rows) => rows && rows.length ? title + "\n" + rows.join("\n") : "";
        p.desc = [
          p.short,
          block("Features", (p.points || []).map(t => "• " + t)),
          block("Product details", (p.specs || []).map(([k, v]) => v ? k + ": " + v : k)),
          block("Ideal for", p.uses ? [p.uses] : []),
          block("How to use", (p.steps || []).map((t, i) => (i + 1) + ". " + t))
        ].filter(Boolean).join("\n\n");
      }
      for (const k of ["short", "points", "specs", "uses", "steps"]) delete p[k];
    }
    return data;
  };
  const run = (mode, fn) => new Promise((ok, fail) => {
    const open = indexedDB.open("masfaCatalogue", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("s");
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction("s", mode), req = fn(tx.objectStore("s"));
      tx.oncomplete = () => { db.close(); ok(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); fail(tx.error); };
    };
  });
  return {
    put: d => run("readwrite", s => s.put(d, "data")),
    async latest(fileData) {
      if (location.protocol !== "file:") return merge(fileData);
      try {
        const d = await run("readonly", s => s.get("data"));
        return merge(d && d.savedAt > (fileData.savedAt || 0) ? d : fileData);
      } catch { return merge(fileData); }
    }
  };
})();
