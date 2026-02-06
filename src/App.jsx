import { useState, useCallback, useMemo, useEffect } from "react";

const DB_NAME = 'fifo_stock_db';
const STORE_NAME = 'app_state';

const openDB = () => new Promise((resolve, reject) => {
  const req = indexedDB.open(DB_NAME, 1);
  req.onerror = () => reject(req.error);
  req.onsuccess = () => resolve(req.result);
  req.onupgradeneeded = (e) => {
    const db = e.target.result;
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME);
    }
  };
});

const saveToIDB = async (data) => {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(data, 'state');
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
  } catch (e) { console.warn('IDB save failed:', e); }
};

const loadFromIDB = async () => {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get('state');
    return new Promise((res) => { req.onsuccess = () => res(req.result || null); req.onerror = () => res(null); });
  } catch (e) { console.warn('IDB load failed:', e); return null; }
};

const clearIDB = async () => {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
  } catch (e) { console.warn('IDB clear failed:', e); }
};

const MONTHS_TH = ['','ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];

const REQUIRED_FIELDS = {
  stock_in: { label:'สินค้าซื้อเข้า (Stock In)', icon:'📥', color:'#10b981',
    desc:'รายการซื้อสินค้าเข้าทั้งหมดในงวดนี้ — ระบบจะสร้าง "ล็อต" จากแต่ละรายการซื้อเพื่อใช้ตัด FIFO',
    keywords:[['วันที่','รับ'],['เลขที่','เอกสาร'],['รหัส','สินค้า'],['ชื่อ','สินค้า'],['จำนวน','รับ'],['ราคา','หน่วย']],
    fieldLabels:['วันที่รับสินค้า','เลขที่เอกสารซื้อ','รหัสสินค้า','ชื่อสินค้า','จำนวนรับ','ราคาต่อหน่วย'] },
  stock_out: { label:'สินค้าขายออก (Stock Out)', icon:'📤', color:'#f59e0b',
    desc:'รายการขายสินค้าออกทั้งหมดในงวดนี้ — ระบบจะตัดสต็อกจากล็อตเก่าสุด (FIFO) แล้วคำนวณ COGS',
    keywords:[['วันที่','ขาย'],['เลขที่','บิล'],['รหัส','สินค้า'],['ชื่อ','สินค้า'],['จำนวน','ขาย']],
    fieldLabels:['วันที่ขาย','เลขที่บิลขาย','รหัสสินค้า','ชื่อสินค้า','จำนวนขาย'] },
  beginning_balance: { label:'ยอดยกมา (Beginning Balance)', icon:'📋', color:'#6366f1',
    desc:'สินค้าคงเหลือจากงวดก่อนหน้า — ใส่เฉพาะเมื่อข้อมูลซื้อเข้าไม่ครอบคลุมทั้งปี (เช่น เริ่มจากกลางปี)',
    hint:'⚠️ ถ้า Stock In มีข้อมูลตั้งแต่ต้นปีครบแล้ว ไม่ต้องใส่ไฟล์นี้ (มิฉะนั้นจะนับซ้ำ!)',
    keywords:[['รหัส','สินค้า'],['ชื่อ','สินค้า'],['ล็อต'],['วันที่','ซื้อ'],['จำนวน','คงเหลือ'],['ต้นทุน','หน่วย']],
    fieldLabels:['รหัสสินค้า','ชื่อสินค้า','ล็อตที่','วันที่ซื้อเข้าล็อต','จำนวนคงเหลือ','ต้นทุนต่อหน่วย'] },
  adjustments: { label:'ปรับปรุงสต็อก (Adjustments)', icon:'🔧', color:'#ef4444',
    desc:'รายการปรับสต็อกที่ไม่ใช่ซื้อ/ขาย เช่น ส่งเคลม, รับคืน, โอนออก, ปรับเพิ่ม/ลด — ระบบจะเพิ่มหรือหักล็อตตามประเภท',
    keywords:[['วันที่'],['เลขที่','เอกสาร'],['ประเภท','รายการ'],['รหัส','สินค้า'],['จำนวน'],['เหตุผล']],
    fieldLabels:['วันที่','เลขที่เอกสาร','ประเภทรายการ','รหัสสินค้า','จำนวน','เหตุผล/หมายเหตุ'] }
};

function findCol(cols, kws) {
  return cols.find(c => { const n = c.replace(/[\s\n\r*()\/]/g,'').toLowerCase(); return kws.every(k => n.includes(k.toLowerCase())); });
}
function findMatchedField(cols, kwSets) {
  return kwSets.map(ks => cols.some(c => { const n = c.replace(/[\s\n\r*()\/]/g,'').toLowerCase(); return ks.every(k => n.includes(k.toLowerCase())); }));
}
function fmt(n, d=2) { return n==null||isNaN(n)?'-':Number(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}); }
function parseDate(d) {
  if (!d) return '0000-00-00';
  // Handle JS Date objects (from SheetJS cellDates:true)
  if (d instanceof Date) {
    const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0');
    return `${y}-${m}-${day}`;
  }
  const s = String(d).trim();
  // Handle Thai date: "25 ตุลาคม 2567 (00:00:00)" or "25 ตุลาคม 2567"
  const thMonths = {'มกราคม':1,'กุมภาพันธ์':2,'มีนาคม':3,'เมษายน':4,'พฤษภาคม':5,'มิถุนายน':6,'กรกฎาคม':7,'สิงหาคม':8,'กันยายน':9,'ตุลาคม':10,'พฤศจิกายน':11,'ธันวาคม':12};
  const thm = s.match(/(\d{1,2})\s+([\u0E00-\u0E7F]+)\s+(\d{4})/);
  if (thm && thMonths[thm[2]]) {
    const y = +thm[3] > 2500 ? +thm[3]-543 : +thm[3];
    return `${y}-${String(thMonths[thm[2]]).padStart(2,'0')}-${thm[1].padStart(2,'0')}`;
  }
  // Handle dd/mm/yyyy or dd-mm-yyyy (Thai format: day/month/year)
  const m = s.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m) { const y = +m[3] > 2500 ? +m[3]-543 : +m[3]; return `${y}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`; }
  // Handle yyyy-mm-dd (already ISO)
  const iso = s.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (iso) { const y = +iso[1] > 2500 ? +iso[1]-543 : +iso[1]; return `${y}-${iso[2].padStart(2,'0')}-${iso[3].padStart(2,'0')}`; }
  return s;
}

// ============ FIFO ENGINE ============
function runFIFO(bb, si, so, adj) {
  const lots = {}, names = {}, groups = {};
  const addLot = (sku, name, date, doc, qty, cost, src, grp) => {
    if (!sku || qty <= 0) return;
    if (!lots[sku]) lots[sku] = [];
    names[sku] = name || names[sku] || sku;
    if (grp) groups[sku] = grp;
    lots[sku].push({ date: parseDate(date), dateRaw: date, doc: doc||'N/A', qty, remaining: qty, cost: +cost||0, source: src });
  };

  // Data quality checks
  const dq = []; // { type, severity, sku, doc, date, message }
  const checkRow = (r, skuC, qtyC, costC, dateC, src) => {
    const sku = r[skuC], qty = +r[qtyC], cost = costC ? +r[costC] : null, date = r[dateC];
    if (!sku) dq.push({ type:'SKU_EMPTY', severity:'error', sku:'(ว่าง)', doc:'', date, message:`รหัสสินค้าว่าง [${src}]` });
    if (sku && (isNaN(qty) || qty <= 0)) dq.push({ type:'QTY_INVALID', severity:'error', sku, doc:'', date, message:`จำนวน <= 0 (${qty}) [${src}]` });
    if ((src === 'IN' || src === 'BB') && cost !== null && cost <= 0 && sku)
      dq.push({ type:'COST_ZERO', severity:'warning', sku, doc:'', date, message:`ต้นทุน = 0 (อาจเป็นของแถม?) [${src}]` });
    if (sku && date && typeof date === 'string' && !/\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}/.test(date) && !/\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}/.test(date) && !['มกรา','กุมภา','มีนา','เมษา','พฤษภา','มิถุนา','กรกฎา','สิงหา','กันยา','ตุลา','พฤศจิ','ธันวา'].some(m => date.includes(m)))
      dq.push({ type:'DATE_FORMAT', severity:'warning', sku, doc:'', date, message:`รูปแบบวันที่อาจไม่ถูกต้อง: ${date} [${src}]` });
  };

  // Beginning Balance
  if (bb?.length) {
    const c = Object.keys(bb[0]);
    const [sk,nm,dt,dc,qt,ct] = [findCol(c,['รหัส','สินค้า'])||findCol(c,['รหัส']), findCol(c,['ชื่อ','สินค้า'])||findCol(c,['ชื่อ']),
      findCol(c,['วันที่','ซื้อ'])||findCol(c,['วันที่']), findCol(c,['เลขที่']), findCol(c,['จำนวน','คงเหลือ'])||findCol(c,['จำนวน']),
      findCol(c,['ต้นทุน','หน่วย'])||findCol(c,['ต้นทุน'])||findCol(c,['ราคา'])];
    const gc = findCol(c,['กลุ่ม']) || findCol(c,['หมวด']);
    bb.forEach(r => { checkRow(r,sk,qt,ct,dt,'BB'); addLot(r[sk], r[nm], r[dt], r[dc]||'ยอดยกมา', +r[qt], r[ct], 'ยอดยกมา', gc?r[gc]:null); });
  }
  // Stock In
  if (si?.length) {
    const c = Object.keys(si[0]);
    const [sk,nm,dt,dc,qt,ct] = [findCol(c,['รหัส','สินค้า'])||findCol(c,['รหัส']), findCol(c,['ชื่อ','สินค้า'])||findCol(c,['ชื่อ']),
      findCol(c,['วันที่','รับ'])||findCol(c,['วันที่']), findCol(c,['เลขที่','เอกสาร'])||findCol(c,['เลขที่']),
      findCol(c,['จำนวน','รับ'])||findCol(c,['จำนวน']), findCol(c,['ราคา','หน่วย'])||findCol(c,['ราคา'])||findCol(c,['ต้นทุน'])];
    const gc = findCol(c,['กลุ่ม']) || findCol(c,['หมวด']);
    si.forEach(r => { checkRow(r,sk,qt,ct,dt,'IN'); addLot(r[sk], r[nm], r[dt], r[dc], +r[qt], r[ct], 'ซื้อเข้า', gc?r[gc]:null); });
  }
  Object.values(lots).forEach(arr => arr.sort((a,b) => a.date.localeCompare(b.date)));

  // Process Adjustments
  const adjEvents = [];
  if (adj?.length) {
    const c = Object.keys(adj[0]);
    const [sk,dt,dc,qt,ct,tp,rs] = [findCol(c,['รหัส','สินค้า'])||findCol(c,['รหัส']), findCol(c,['วันที่']),
      findCol(c,['เลขที่']), findCol(c,['จำนวน']), findCol(c,['ต้นทุน'])||findCol(c,['ราคา']),
      findCol(c,['ประเภท']), findCol(c,['เหตุผล'])||findCol(c,['หมายเหตุ'])];
    adj.forEach(r => {
      const sku = r[sk]; if (!sku) return;
      const qty = +r[qt] || 0, typ = r[tp] || '', reason = r[rs] || '';
      const isIncrease = ['เพิ่ม','รับคืน','รับคืนจาก','receive','return','increase'].some(k => typ.toLowerCase().includes(k));
      const isDecrease = ['ลด','ส่งเคลม','โอนออก','decrease','claim','transfer'].some(k => typ.toLowerCase().includes(k));
      const finalIsIncrease = isIncrease || (!isDecrease && qty > 0); // default to increase if unknown type with positive qty
      adjEvents.push({ sku, name: names[sku]||sku, date: r[dt], dateSort: parseDate(r[dt]), doc: r[dc]||'', type: typ, qty, cost: +r[ct]||0, isIncrease: finalIsIncrease, reason });
      // Add to lots (increase) or deduct from lots (decrease)
      if (finalIsIncrease && qty > 0) {
        if (!lots[sku]) lots[sku] = [];
        lots[sku].push({ date: parseDate(r[dt]), dateRaw: r[dt], doc: r[dc]||typ, qty, remaining: qty, cost: +r[ct]||0, source: 'ปรับปรุง' });
        lots[sku].sort((a,b) => a.date.localeCompare(b.date));
      } else if (!finalIsIncrease && qty > 0) {
        // ADJ decrease: deduct from lots FIFO
        let remain = qty;
        for (const lot of (lots[sku]||[])) {
          if (remain <= 0) break;
          if (lot.remaining <= 0) continue;
          const take = Math.min(lot.remaining, remain);
          lot.remaining -= take;
          remain -= take;
        }
      }
    });
  }

  // Process Sales (FIFO) + build stock movement
  const cogs = [], errors = [], movement = [];
  // Add IN events to movement
  Object.entries(lots).forEach(([sku, arr]) => {
    arr.forEach(l => {
      movement.push({ date: l.date, dateRaw: l.dateRaw || l.date, type: l.source === 'ยอดยกมา' ? 'BF' : l.source === 'ปรับปรุง' ? 'ADJ+' : 'IN',
        doc: l.doc, sku, name: names[sku], qtyIn: l.qty, qtyOut: 0, cost: l.cost, value: l.qty * l.cost, lotRef: l.doc, note: l.source });
    });
  });

  if (so?.length) {
    const c = Object.keys(so[0]);
    const [sk,dt,dc,qt,sp] = [findCol(c,['รหัส','สินค้า'])||findCol(c,['รหัส']), findCol(c,['วันที่','ขาย'])||findCol(c,['วันที่']),
      findCol(c,['เลขที่','บิล'])||findCol(c,['เลขที่']), findCol(c,['จำนวน','ขาย'])||findCol(c,['จำนวน']),
      findCol(c,['ราคา','ขาย'])||findCol(c,['ราคา'])];
    const noteC = findCol(c,['หมายเหตุ']) || findCol(c,['โปรโมชั่น']) || findCol(c,['ของแถม']);
    const sorted = [...so].sort((a,b) => parseDate(a[dt]).localeCompare(parseDate(b[dt])));
    sorted.forEach(r => {
      checkRow(r, sk, qt, null, dt, 'OUT');
      const sku = r[sk]; if (!sku) return;
      let need = +r[qt]||0; if (need<=0) return;
      const sell = +r[sp]||0, allocs = [];
      let tc = 0;
      const isFreebie = sell === 0 || 
        (noteC && ['แถม','free','promo','โปร'].some(k => String(r[noteC]||'').toLowerCase().includes(k))) ||
        (['แถม','free','freebie','ของแถม'].some(k => String(r[dc]||'').toLowerCase().includes(k)));
      for (const lot of (lots[sku]||[])) {
        if (need<=0) break; if (lot.remaining<=0) continue;
        const take = Math.min(lot.remaining, need);
        lot.remaining -= take; need -= take; tc += take*lot.cost;
        allocs.push({ lotDoc:lot.doc, lotDate:lot.date, lotCost:lot.cost, qty:take, sub:take*lot.cost });
      }
      let shortageReason = '';
      if (need>0) {
        // Determine likely reason
        const hasAnyLot = (lots[sku]||[]).length > 0;
        shortageReason = !hasAnyLot ? 'ไม่มีรายการซื้อเข้า/ยอดยกมาสำหรับ SKU นี้' :
          'สต็อกคงเหลือไม่เพียงพอ — ตรวจสอบว่ามีรายการซื้อที่ยังไม่ได้บันทึกหรือไม่';
        errors.push({ sku, name:names[sku], doc:r[dc], date:r[dt], shortage:need, reason: shortageReason });
      }
      const origQ = +r[qt]||0;
      cogs.push({ date:r[dt], doc:r[dc]||'', sku, name:names[sku]||sku, qtySold:origQ, sellPrice:sell,
        sellTotal:origQ*sell, cogs:tc, gp:origQ*sell-tc, allocs, shortage:need>0?need:0,
        isFreebie, purchaseRefs: allocs.map(a=>a.lotDoc).join(', '),
        purchaseDates: allocs.map(a=>a.lotDate).join(', '), fifoLayers: allocs.length });
      // Add OUT to movement
      movement.push({ date: parseDate(r[dt]), dateRaw: r[dt], type: isFreebie ? 'OUT(แถม)' : 'OUT',
        doc: r[dc]||'', sku, name: names[sku]||sku, qtyIn: 0, qtyOut: origQ, cost: origQ>0?tc/origQ:0, value: tc,
        lotRef: allocs.map(a=>`${a.lotDoc}(${a.qty})`).join('+'), note: isFreebie?'ของแถม ราคาขาย 0':'' });
    });
  }

  // Add ADJ decrease events to movement
  adjEvents.filter(a => !a.isIncrease).forEach(a => {
    movement.push({ date: parseDate(a.date), dateRaw: a.date, type: 'ADJ-', doc: a.doc, sku: a.sku, name: a.name,
      qtyIn: 0, qtyOut: a.qty, cost: a.cost, value: a.qty*a.cost, lotRef: '', note: `${a.type}: ${a.reason}` });
  });

  // Sort movement by date then by type priority (BF first, then IN, then OUT)
  const typePri = { 'BF':0, 'IN':1, 'ADJ+':2, 'OUT':3, 'OUT(แถม)':3, 'ADJ-':4 };
  movement.sort((a,b) => a.date.localeCompare(b.date) || (typePri[a.type]||5) - (typePri[b.type]||5));

  // Calculate running balance per SKU in movement
  const runBal = {};
  movement.forEach(m => {
    if (!runBal[m.sku]) runBal[m.sku] = 0;
    runBal[m.sku] += m.qtyIn - m.qtyOut;
    m.runningBalance = runBal[m.sku];
  });

  // Ending Balance
  const eb = {};
  let [bQ,bV,iQ,iV,oQ,oC] = [0,0,0,0,0,0], endQ=0, endV=0, adjInQ=0, adjInV=0, adjOutQ=0, adjOutV=0;
  Object.entries(lots).forEach(([sku,arr]) => {
    const rem = arr.filter(l=>l.remaining>0);
    if (rem.length) {
      eb[sku] = { name:names[sku], group: groups[sku]||'', lots:rem.map(l=>({doc:l.doc,date:l.date,remaining:l.remaining,cost:l.cost,value:l.remaining*l.cost,source:l.source})),
        tQ:rem.reduce((s,l)=>s+l.remaining,0), tV:rem.reduce((s,l)=>s+l.remaining*l.cost,0) };
      endQ+=eb[sku].tQ; endV+=eb[sku].tV;
    }
    arr.forEach(l=>{
      if(l.source==='ยอดยกมา'){bQ+=l.qty;bV+=l.qty*l.cost;}
      else if(l.source==='ซื้อเข้า'){iQ+=l.qty;iV+=l.qty*l.cost;}
      else if(l.source==='ปรับปรุง'){adjInQ+=l.qty;adjInV+=l.qty*l.cost;}
    });
  });
  adjEvents.filter(a=>!a.isIncrease).forEach(a=>{adjOutQ+=a.qty;adjOutV+=a.qty*a.cost;});
  cogs.forEach(c=>{oQ+=c.qtySold;oC+=c.cogs;});
  const tSales=cogs.reduce((s,c)=>s+c.sellTotal,0), tGP=cogs.reduce((s,c)=>s+c.gp,0);
  const freebieCount = cogs.filter(c=>c.isFreebie).length;
  const freebieCOGS = cogs.filter(c=>c.isFreebie).reduce((s,c)=>s+c.cogs,0);

  return { cogs, eb, errors, names, movement, dq, adjEvents,
    sum:{bQ,bV,iQ,iV,oQ,oC,endQ,endV,tSales,tGP,freebieCount,freebieCOGS,
      adjInQ,adjInV,adjOutQ,adjOutV,
      skuCount: Object.keys(lots).length, errorCount: errors.length, dqCount: dq.length} };
}

export default function App() {
  const [isLoaded, setIsLoaded] = useState(false);
  const [tab, setTab] = useState('import');
  const [mo, setMo] = useState(12);
  const [yr, setYr] = useState(2568);
  const [imp, setImp] = useState({});
  const [val, setVal] = useState({});
  const [res, setRes] = useState(null);
  const [running, setRunning] = useState(false);
  const [search, setSearch] = useState('');
  const [dragO, setDragO] = useState(null);
  const [prev, setPrev] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [subTab, setSubTab] = useState('cogs');

  useEffect(() => {
    loadFromIDB().then(data => {
      if (data) {
        if (data.imp) setImp(data.imp);
        if (data.val) setVal(data.val);
        if (data.res) setRes(data.res);
        if (data.mo) setMo(data.mo);
        if (data.yr) setYr(data.yr);
        if (data.tab) setTab(data.tab);
      }
      setIsLoaded(true);
    });
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    saveToIDB({ imp, val, res, mo, yr, tab });
  }, [isLoaded, imp, val, res, mo, yr, tab]);

  const handleClearData = useCallback(() => {
    if (confirm('ยืนยันล้างข้อมูลทั้งหมด?\n\nข้อมูลที่ import และผลลัพธ์ FIFO จะถูกลบ')) {
      clearIDB();
      setImp({});
      setVal({});
      setRes(null);
      setTab('import');
      setSearch('');
      setPrev(null);
    }
  }, []);

  const handleFile = useCallback(async (file, type) => {
    try {
      const X = await import('https://cdn.sheetjs.com/xlsx-0.20.0/package/xlsx.mjs');
      const wb = X.read(await file.arrayBuffer(), {type:'array',cellDates:true});
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = X.utils.sheet_to_json(ws, {defval:'',header:1});
      let hIdx=0, hMax=0;
      const hk=['รหัส','วันที่','จำนวน','ชื่อ','เลขที่','ราคา','ต้นทุน','หน่วย','ล็อต','ประเภท'];
      for (let i=0;i<Math.min(10,raw.length);i++) {
        if (!Array.isArray(raw[i])) continue;
        const sc = raw[i].reduce((s,c)=>s+hk.filter(k=>String(c||'').includes(k)).length,0);
        if (sc>hMax){hMax=sc;hIdx=i;}
      }
      const json = X.utils.sheet_to_json(ws,{defval:'',range:hIdx});
      const sk=['รวม','สรุป','ทั้งหมด','total'];
      const clean = json.filter(r=>{const v=Object.values(r),ne=v.filter(x=>x!==''&&x!=null&&x!==0);
        if(ne.length<3)return false; if(sk.some(k=>v.some(x=>String(x||'').toLowerCase().includes(k))))return false; return true;});
      const cols=clean.length?Object.keys(clean[0]):[];
      const cfg=REQUIRED_FIELDS[type], match=findMatchedField(cols,cfg.keywords), miss=cfg.fieldLabels.filter((_,i)=>!match[i]);
      const w=miss.length>0?[`อาจขาดคอลัมน์: ${miss.join(', ')}`]:[];
      setImp(p=>({...p,[type]:{fileName:file.name,data:clean,rowCount:clean.length,columns:cols}}));
      setVal(p=>({...p,[type]:{status:w.length?'warning':'success',warnings:w,errors:[]}}));
      setRes(null);
    } catch(e) { setVal(p=>({...p,[type]:{status:'error',errors:[e.message],warnings:[]}})); }
  },[]);

  const canRun = imp.stock_out && (imp.stock_in || imp.beginning_balance);
  const handleRun = useCallback(()=>{
    setRunning(true);
    setTimeout(()=>{
      setRes(runFIFO(imp.beginning_balance?.data, imp.stock_in?.data, imp.stock_out?.data, imp.adjustments?.data));
      setRunning(false); setTab('result');
    },400);
  },[imp]);

  const handleExport = useCallback(async()=>{
    if(!res) return; setExporting(true);
    try {
      const X = await import('https://cdn.sheetjs.com/xlsx-0.20.0/package/xlsx.mjs');
      const wb = X.utils.book_new();

      // Sheet 1: COGS Detail
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(res.cogs.map(c=>({
        'วันที่':c.date,'บิล':c.doc,'SKU':c.sku,'ชื่อ':c.name,'จน.':c.qtySold,
        'ราคาขาย':c.sellPrice,'ยอดขาย':c.sellTotal,'COGS':c.cogs,'GP':c.gp,
        'แถม':c.isFreebie?'Y':null,'ล็อต':c.fifoLayers,'ขาด':c.shortage||null
      }))), 'COGS Detail');

      // Sheet 2: Stock Movement — grouped by SKU
      const mvRows = [];
      const mvBySku = {};
      res.movement.forEach(m => { if (!mvBySku[m.sku]) mvBySku[m.sku] = []; mvBySku[m.sku].push(m); });
      const sortedSkus = Object.keys(mvBySku).sort();
      const typeLabel = {'BF':'ยกมา','IN':'ซื้อ','OUT':'ขาย','OUT(แถม)':'ขาย(แถม)','ADJ+':'ปรับ+','ADJ-':'ปรับ-'};
      sortedSkus.forEach(sku => {
        const items = mvBySku[sku];
        const name = items[0]?.name || sku;
        const pri = {'BF':0,'IN':1,'ADJ+':2,'OUT':3,'OUT(แถม)':3,'ADJ-':4};
        items.sort((a,b) => a.date.localeCompare(b.date) || (pri[a.type]||5)-(pri[b.type]||5));
        mvRows.push({'#':'▶ '+sku,'วันที่':name,'ประเภท':null,'เอกสาร':null,'เข้า':null,'ออก':null,'คงเหลือ':null,'ต้นทุน':null,'มูลค่า':null});
        let bal = 0;
        items.forEach((m,i) => {
          bal += m.qtyIn - m.qtyOut;
          mvRows.push({
            '#':i+1, 'วันที่':m.dateRaw||m.date, 'ประเภท':typeLabel[m.type]||m.type,
            'เอกสาร':m.doc, 'เข้า':m.qtyIn||null, 'ออก':m.qtyOut||null, 'คงเหลือ':bal,
            'ต้นทุน':m.cost, 'มูลค่า':m.value
          });
        });
      });
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(mvRows), 'Stock Movement');

      // Sheet 3: Ending Balance
      const ebRows=[]; Object.entries(res.eb).forEach(([sku,info])=>info.lots.forEach((l,i)=>ebRows.push({
        'รหัสสินค้า':sku,'ชื่อสินค้า':info.name,'กลุ่มสินค้า':info.group||'','ล็อตที่':i+1,'เอกสารซื้อ':l.doc,'วันที่ล็อต':l.date,
        'แหล่งที่มา':l.source,'จำนวนคงเหลือ':l.remaining,'ต้นทุน/หน่วย':l.cost,'มูลค่า':l.value
      })));
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(ebRows), 'Ending Balance');

      // Sheet 4: Summary (enriched with freebie policy)
      const s=res.sum;
      const crossCheck = s.bQ + s.iQ + s.adjInQ - s.oQ - s.adjOutQ;
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([
        ['สรุปสินค้าคงเหลือและต้นทุนขาย (FIFO) — บริษัท วีนิก กรุ๊ป จำกัด'],
        [`งวด ${MONTHS_TH[mo]} ${yr}`],[],
        ['รายการ','จำนวน (ชิ้น)','มูลค่า (บาท)'],
        ['ยอดยกมา (Beginning Balance)',s.bQ,s.bV],
        ['ซื้อเข้า (Stock In)',s.iQ,s.iV],
        ['ปรับเพิ่ม (ADJ Increase)',s.adjInQ,s.adjInV],
        ['ขายออก — ต้นทุนขาย (COGS)',s.oQ,s.oC],
        ['ปรับลด (ADJ Decrease)',s.adjOutQ,s.adjOutV],
        ['คงเหลือ (Ending Balance)',s.endQ,s.endV],
        [],
        ['--- Cross-check (ยอดยกมา+ซื้อ+ปรับเพิ่ม-ขาย-ปรับลด = คงเหลือ) ---'],
        ['คำนวณ: '+s.bQ+'+'+s.iQ+'+'+s.adjInQ+'-'+s.oQ+'-'+s.adjOutQ+' = '+crossCheck, crossCheck===s.endQ?'✅ ตรง':'❌ ไม่ตรง! ('+s.endQ+')'],
        [],
        ['ยอดขายรวม','',s.tSales],['ต้นทุนขาย (COGS)','',s.oC],['กำไรขั้นต้น','',s.tGP],
        ['อัตรากำไรขั้นต้น','',s.tSales?((s.tGP/s.tSales)*100).toFixed(1)+'%':'N/A'],
        [],
        ['--- ข้อมูลเพิ่มเติม ---'],
        ['จำนวน SKU ทั้งหมด',s.skuCount],
        ['รายการของแถม/โปรโมชั่น (ราคาขาย 0 บาท)',s.freebieCount,'รายการ'],
        ['ต้นทุนของแถมที่ตัด FIFO',s.freebieCOGS,'บาท'],
        ['รายการสต็อกไม่พอตัด (Shortage)',s.errorCount,'รายการ'],
        ['ปัญหาคุณภาพข้อมูล (Data Quality)',s.dqCount,'รายการ'],
        [],
        ['--- นโยบายบัญชีเรื่องของแถม (Freebie Policy) ---'],
        ['รายการขายราคา 0 บาท (ของแถม/โปรโมชั่น) ยังคงตัดต้นทุนตาม FIFO ตามปกติ'],
        ['สะท้อนเป็นต้นทุนขาย/ค่าใช้จ่ายทางการตลาดตามหลักบัญชี'],
        ['สินค้าที่ได้รับฟรีจาก Supplier (ต้นทุน 0) จะไม่กระทบ COGS เมื่อขายออก'],
        [],
        ['--- วิธีการตัดสต็อก ---'],
        ['ใช้วิธี FIFO (First-In, First-Out) — ตัดสต็อกจากล็อตที่ซื้อเข้าเก่าที่สุดก่อนเสมอ'],
        ['ต้นทุนขายต่อชิ้น = ราคาต้นทุนของล็อตที่ถูกตัดออก (ไม่ใช่ถัวเฉลี่ย)'],
      ]), 'Summary');

      // Sheet 5: Stock Shortage (enriched with reasons)
      if (res.errors.length) X.utils.book_append_sheet(wb, X.utils.json_to_sheet(res.errors.map(e=>({
        'รหัสสินค้า':e.sku,'ชื่อสินค้า':e.name,'บิลขาย':e.doc,'วันที่':e.date,
        'จำนวนที่ขาด':e.shortage,'สาเหตุที่เป็นไปได้':e.reason
      }))), 'Stock Shortage');

      // Sheet 6: Data Quality (NEW)
      if (res.dq.length) X.utils.book_append_sheet(wb, X.utils.json_to_sheet(res.dq.map(d=>({
        'ประเภท':d.type,'ระดับ':d.severity,'รหัสสินค้า':d.sku,'วันที่':d.date,'ข้อความ':d.message
      }))), 'Data Quality');

      X.writeFile(wb, `FIFO_Report_${yr}_${mo}.xlsx`, {compression:true});
    } catch(e){console.error(e);alert('เกิดข้อผิดพลาด: '+e.message);} finally { setExporting(false); }
  },[res,yr,mo]);

  const ready = useMemo(()=>{let s=0;['stock_in','stock_out','beginning_balance','adjustments'].forEach(t=>{if(imp[t]&&val[t]?.status!=='error')s++;});return s;},[imp,val]);
  const tabs = [
    {id:'import',label:'1. Import ข้อมูล',icon:'📥'},
    {id:'fifo',label:'2. Run FIFO',icon:'⚙️',off:!canRun},
    {id:'result',label:'3. ผลลัพธ์ & Stock Card',icon:'📊',off:!res},
    {id:'export',label:'4. Export รายงาน',icon:'📤',off:!res},
  ];

  return (
    <div style={{minHeight:'100vh',background:'linear-gradient(135deg,#0c0c1d,#111827,#0c1222)',color:'#e2e8f0',fontFamily:"'Noto Sans Thai',-apple-system,sans-serif"}}>
      <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet"/>
      {/* Header */}
      <div style={{background:'linear-gradient(to right,rgba(59,130,246,0.08),rgba(139,92,246,0.08))',borderBottom:'1px solid rgba(148,163,184,0.1)',padding:'14px 32px'}}>
        <div style={{maxWidth:1280,margin:'0 auto',display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:12}}>
          <div>
            <div style={{fontSize:10,color:'#64748b',letterSpacing:2,textTransform:'uppercase'}}>FIFO Stock Management System</div>
            <h1 style={{fontSize:20,fontWeight:700,color:'#f1f5f9',margin:0}}>ระบบตัดสต็อก FIFO & คำนวณต้นทุนขาย</h1>
            <div style={{fontSize:12,color:'#64748b'}}>บริษัท วีนิก กรุ๊ป จำกัด</div>
          </div>
          <div style={{display:'flex',gap:8,alignItems:'center'}}>
            <div style={{background:'rgba(30,41,59,0.8)',borderRadius:8,padding:'6px 12px',border:'1px solid rgba(148,163,184,0.15)',display:'flex',gap:6,alignItems:'center'}}>
              <span style={{fontSize:11,color:'#94a3b8'}}>งวด:</span>
              <select value={mo} onChange={e=>setMo(+e.target.value)} style={{background:'transparent',border:'none',color:'#f1f5f9',fontSize:13,fontWeight:600,cursor:'pointer',outline:'none'}}>{MONTHS_TH.slice(1).map((m,i)=><option key={i} value={i+1} style={{background:'#1e293b'}}>{m}</option>)}</select>
              <select value={yr} onChange={e=>setYr(+e.target.value)} style={{background:'transparent',border:'none',color:'#f1f5f9',fontSize:13,fontWeight:600,cursor:'pointer',outline:'none'}}>{Array.from({length:10},(_,i)=>2566+i).map(y=><option key={y} value={y} style={{background:'#1e293b'}}>{y}</option>)}</select>
            </div>
            <button onClick={handleClearData} style={{background:'rgba(239,68,68,0.1)',border:'1px solid rgba(239,68,68,0.25)',borderRadius:8,padding:'6px 12px',color:'#fca5a5',fontSize:11,fontWeight:500,cursor:'pointer',fontFamily:'inherit',display:'flex',alignItems:'center',gap:4}}>
              🗑️ ล้างข้อมูล
            </button>
            <Bd l="ข้อมูล" v={`${ready}/4`} c={ready===4?'#10b981':'#f59e0b'}/>{res&&<Bd l="FIFO" v="✓" c="#10b981"/>}
          </div>
        </div>
      </div>
      {/* Tabs */}
      <div style={{maxWidth:1280,margin:'0 auto',padding:'0 32px'}}>
        <div style={{display:'flex',gap:4,marginTop:16,marginBottom:20}}>
          {tabs.map(t=><button key={t.id} onClick={()=>!t.off&&setTab(t.id)} style={{padding:'8px 18px',fontSize:12,fontWeight:tab===t.id?600:400,background:tab===t.id?'rgba(59,130,246,0.15)':'transparent',border:tab===t.id?'1px solid rgba(59,130,246,0.3)':'1px solid transparent',borderRadius:8,color:t.off?'#334155':tab===t.id?'#60a5fa':'#94a3b8',cursor:t.off?'not-allowed':'pointer',fontFamily:'inherit',opacity:t.off?0.5:1}}>{t.icon} {t.label}</button>)}
        </div>

        {/* TAB 1: IMPORT */}
        {tab==='import'&&<div>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:14,marginBottom:20}}>
            {Object.entries(REQUIRED_FIELDS).map(([t,cfg])=><ImpCard key={t} t={t} cfg={cfg} d={imp[t]} v={val[t]} drag={dragO===t}
              onFile={f=>handleFile(f,t)} onDO={()=>setDragO(t)} onDL={()=>setDragO(null)} onPrev={()=>setPrev(prev===t?null:t)} sp={prev===t}/>)}
          </div>

          {/* Help Guide */}
          <div style={{background:'rgba(30,41,59,0.4)',borderRadius:12,border:'1px solid rgba(148,163,184,0.08)',padding:16,marginBottom:16}}>
            <div style={{fontSize:13,fontWeight:600,color:'#f1f5f9',marginBottom:10}}>📖 คู่มือการใช้งาน — ต้องอัปโหลดไฟล์อะไรบ้าง?</div>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
              <div style={{background:'rgba(16,185,129,0.05)',borderRadius:8,padding:12,border:'1px solid rgba(16,185,129,0.12)'}}>
                <div style={{fontSize:11,fontWeight:600,color:'#10b981',marginBottom:6}}>✅ ต้องมี (จำเป็น)</div>
                <div style={{fontSize:10,color:'#94a3b8',lineHeight:1.7}}>
                  <strong style={{color:'#6ee7b7'}}>📥 Stock In</strong> — รายการซื้อทั้งหมดในงวด เช่น mockup_stock_in.xlsx<br/>
                  <strong style={{color:'#fcd34d'}}>📤 Stock Out</strong> — รายการขายทั้งหมดในงวด เช่น mockup_stock_out.xlsx
                </div>
              </div>
              <div style={{background:'rgba(99,102,241,0.05)',borderRadius:8,padding:12,border:'1px solid rgba(99,102,241,0.12)'}}>
                <div style={{fontSize:11,fontWeight:600,color:'#a5b4fc',marginBottom:6}}>📋 ใส่ตามกรณี (ไม่บังคับ)</div>
                <div style={{fontSize:10,color:'#94a3b8',lineHeight:1.7}}>
                  <strong style={{color:'#a5b4fc'}}>📋 Beginning Balance</strong> — ใส่<strong style={{color:'#fbbf24'}}>เฉพาะเมื่อ</strong>ข้อมูล Stock In ไม่ครอบคลุมตั้งแต่ต้นปี เช่น เริ่มรันจากกลางปี ต้องยกยอดเก่ามา<br/>
                  <span style={{color:'#fbbf24'}}>⚠️ ถ้า Stock In มีตั้งแต่ต้นปี → อย่าใส่ BB มิฉะนั้นจะนับซ้ำ!</span><br/>
                  <strong style={{color:'#fca5a5'}}>🔧 Adjustments</strong> — ใส่เมื่อมีรายการปรับสต็อก เช่น ส่งเคลม, รับคืน, โอนออก, ปรับเพิ่ม/ลด
                </div>
              </div>
            </div>
            <div style={{marginTop:10,padding:8,background:'rgba(251,191,36,0.06)',borderRadius:6,border:'1px solid rgba(251,191,36,0.1)'}}>
              <div style={{fontSize:10,color:'#fbbf24',fontWeight:600,marginBottom:3}}>💡 ตัวอย่าง: ไฟล์รายงานสินค้าคงเหลือ 31.12.2567</div>
              <div style={{fontSize:10,color:'#94a3b8',lineHeight:1.6}}>
                ไฟล์นี้มีข้อมูลทั้งปี 2567 (ซื้อ+ขาย+ปรับปรุง ครบ) → ใส่แค่ <span style={{color:'#6ee7b7'}}>Stock In</span> + <span style={{color:'#fcd34d'}}>Stock Out</span> + <span style={{color:'#fca5a5'}}>Adjustments</span> ก็พอ<br/>
                ส่วน Beginning Balance (ยอดคงเหลือ ณ 31 ธ.ค. 67) เอาไว้ใช้เป็น <strong style={{color:'#a5b4fc'}}>ยอดยกมาของงวดถัดไป (ม.ค. 2568)</strong> ไม่ต้องใส่ตอนรันปี 2567
              </div>
            </div>
          </div>

          {canRun&&<div style={{textAlign:'center',padding:20}}>
            <button onClick={handleRun} style={{padding:'14px 48px',fontSize:16,fontWeight:700,background:'linear-gradient(135deg,#3b82f6,#8b5cf6)',border:'none',borderRadius:12,color:'#fff',cursor:'pointer',fontFamily:'inherit',boxShadow:'0 4px 20px rgba(59,130,246,0.3)'}}>⚡ Run FIFO Simulation</button>
            <div style={{fontSize:12,color:'#64748b',marginTop:8}}>ประมวลผลตัดสต็อก FIFO + คำนวณต้นทุนขาย + สร้าง Stock Card</div>
          </div>}
        </div>}

        {/* TAB 2: FIFO */}
        {tab==='fifo'&&<div style={{textAlign:'center',padding:'50px 20px'}}>
          <div style={{fontSize:56,marginBottom:12}}>⚙️</div>
          <h2 style={{fontSize:20,fontWeight:700,color:'#f1f5f9',marginBottom:10}}>FIFO Simulation Engine</h2>
          <p style={{fontSize:13,color:'#94a3b8',maxWidth:580,margin:'0 auto 6px',lineHeight:1.7}}>
            ระบบนำ <strong style={{color:'#10b981'}}>ยอดยกมา + ซื้อเข้า</strong> เรียงตามวันที่ (ล็อตเก่าก่อน)
            → จับคู่กับ <strong style={{color:'#f59e0b'}}>รายการขาย</strong> → ตัดสต็อกจากล็อตเก่าสุด (FIFO)
            → คำนวณ <strong style={{color:'#fbbf24'}}>ต้นทุนขาย (COGS)</strong> ต่อบิล → สร้าง <strong style={{color:'#60a5fa'}}>Stock Card</strong>
          </p>
          <div style={{display:'flex',justifyContent:'center',gap:8,margin:'20px 0',fontSize:24}}>
            {['📋','→','📥','→','⚡','→','📊','→','📤'].map((x,i)=><span key={i} style={{color:i%2?'#334155':'#e2e8f0'}}>{x}</span>)}
          </div>
          <div style={{display:'flex',justifyContent:'center',gap:8,margin:'6px 0 24px',fontSize:10,color:'#64748b'}}>
            {['ยอดยกมา','','ซื้อเข้า','','FIFO ตัดสต็อก','','Stock Card','','Export'].map((x,i)=><span key={i} style={{minWidth:i%2?10:70}}>{x}</span>)}
          </div>
          <div style={{display:'flex',justifyContent:'center',gap:16,margin:'0 0 28px',flexWrap:'wrap'}}>
            {[{icon:'📋',l:'ยอดยกมา',n:imp.beginning_balance?.rowCount||0,u:'ล็อต'},{icon:'📥',l:'ซื้อเข้า',n:imp.stock_in?.rowCount||0,u:'รายการ'},{icon:'📤',l:'ขายออก',n:imp.stock_out?.rowCount||0,u:'รายการ'}].map((d,i)=>
              <div key={i} style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:'12px 22px',border:'1px solid rgba(148,163,184,0.1)',textAlign:'center',minWidth:110}}>
                <div style={{fontSize:26}}>{d.icon}</div><div style={{fontSize:11,color:'#94a3b8'}}>{d.l}</div>
                <div style={{fontSize:20,fontWeight:700,color:'#f1f5f9'}}>{d.n.toLocaleString()}</div><div style={{fontSize:10,color:'#475569'}}>{d.u}</div>
              </div>)}
          </div>
          <button onClick={handleRun} disabled={running||!canRun} style={{padding:'16px 56px',fontSize:18,fontWeight:700,background:running?'#475569':'linear-gradient(135deg,#10b981,#059669)',border:'none',borderRadius:12,color:'#fff',cursor:running?'wait':'pointer',fontFamily:'inherit',boxShadow:'0 4px 24px rgba(16,185,129,0.3)'}}>
            {running?'⏳ กำลังประมวลผล...':'▶ เริ่ม FIFO Simulation'}
          </button>
          {res&&<div style={{marginTop:20,padding:14,background:'rgba(16,185,129,0.08)',borderRadius:10,border:'1px solid rgba(16,185,129,0.2)',color:'#6ee7b7',fontSize:14}}>✅ ประมวลผลเสร็จแล้ว! คลิกแท็บ "3. ผลลัพธ์ & Stock Card"</div>}
        </div>}

        {/* TAB 3: RESULTS */}
        {tab==='result'&&res&&<div>
          <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr) auto repeat(2,1fr)',gap:10,marginBottom:16}}>
            <SC l="ยอดยกมา" q={res.sum.bQ} v={res.sum.bV} c="#6366f1"/>
            <SC l="ซื้อเข้า" q={res.sum.iQ} v={res.sum.iV} c="#10b981"/>
            <SC l="ปรับเพิ่ม (ADJ+)" q={res.sum.adjInQ} v={res.sum.adjInV} c="#93c5fd"/>
            <div style={{display:'flex',alignItems:'center',color:'#334155',fontSize:18}}>→</div>
            <SC l="ขายออก (COGS)" q={res.sum.oQ} v={res.sum.oC} c="#f59e0b"/>
            <SC l="คงเหลือ (Ending)" q={res.sum.endQ} v={res.sum.endV} c="#3b82f6"/>
          </div>
          <div style={{display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:10,marginBottom:16}}>
            <div style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:12,border:'1px solid rgba(148,163,184,0.1)',textAlign:'center'}}>
              <div style={{fontSize:10,color:'#94a3b8'}}>ยอดขายรวม</div><div style={{fontSize:18,fontWeight:700,color:'#60a5fa'}}>{fmt(res.sum.tSales)}</div>
            </div>
            <div style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:12,border:'1px solid rgba(148,163,184,0.1)',textAlign:'center'}}>
              <div style={{fontSize:10,color:'#94a3b8'}}>กำไรขั้นต้น</div><div style={{fontSize:18,fontWeight:700,color:res.sum.tGP>=0?'#10b981':'#ef4444'}}>{fmt(res.sum.tGP)}</div>
            </div>
            <div style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:12,border:'1px solid rgba(148,163,184,0.1)',textAlign:'center'}}>
              <div style={{fontSize:10,color:'#94a3b8'}}>อัตรากำไร</div><div style={{fontSize:18,fontWeight:700,color:'#fbbf24'}}>{res.sum.tSales?((res.sum.tGP/res.sum.tSales)*100).toFixed(1)+'%':'N/A'}</div>
            </div>
            <div style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:12,border:'1px solid rgba(245,158,11,0.15)',textAlign:'center'}}>
              <div style={{fontSize:10,color:'#fbbf24'}}>🎁 ของแถม</div><div style={{fontSize:18,fontWeight:700,color:'#fbbf24'}}>{res.sum.freebieCount}</div>
              <div style={{fontSize:9,color:'#64748b'}}>COGS: {fmt(res.sum.freebieCOGS)}</div>
            </div>
            <div style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:12,border:`1px solid ${res.sum.errorCount>0?'rgba(239,68,68,0.2)':'rgba(16,185,129,0.2)'}`,textAlign:'center'}}>
              <div style={{fontSize:10,color:res.sum.errorCount?'#fca5a5':'#6ee7b7'}}>{res.sum.errorCount?'⚠️ Shortage':'✅ สต็อกครบ'}</div>
              <div style={{fontSize:18,fontWeight:700,color:res.sum.errorCount?'#ef4444':'#10b981'}}>{res.sum.errorCount}</div>
            </div>
          </div>

          {/* Data Quality */}
          {res.dq.length>0&&<div style={{background:'rgba(245,158,11,0.06)',borderRadius:10,padding:10,border:'1px solid rgba(245,158,11,0.15)',marginBottom:12,fontSize:11}}>
            <strong style={{color:'#fcd34d'}}>🔍 Data Quality: พบ {res.dq.length} ประเด็น</strong>
            <div style={{maxHeight:80,overflowY:'auto',marginTop:4}}>{res.dq.slice(0,8).map((d,i)=><div key={i} style={{color:d.severity==='error'?'#fca5a5':'#fcd34d',padding:'1px 0'}}>{d.severity==='error'?'❌':'⚠️'} {d.sku}: {d.message}</div>)}</div>
          </div>}

          {/* Errors */}
          {res.errors.length>0&&<div style={{background:'rgba(239,68,68,0.08)',borderRadius:10,padding:10,border:'1px solid rgba(239,68,68,0.2)',marginBottom:12,fontSize:11}}>
            <strong style={{color:'#fca5a5'}}>⚠️ Stock Shortage: {res.errors.length} รายการ (พร้อมสาเหตุ)</strong>
            <div style={{maxHeight:100,overflowY:'auto',marginTop:4}}>{res.errors.slice(0,8).map((e,i)=><div key={i} style={{color:'#fca5a5',padding:'1px 0',display:'flex',gap:8}}>
              <span style={{minWidth:200}}>{e.date} | {e.sku} | บิล {e.doc} | ขาด {e.shortage}</span>
              <span style={{color:'#94a3b8',fontStyle:'italic'}}>→ {e.reason}</span>
            </div>)}</div>
          </div>}

          {/* Sub-tabs for results */}
          <div style={{display:'flex',gap:4,marginBottom:12}}>
            {[{id:'cogs',label:'💰 COGS Detail'},{id:'movement',label:'📋 Stock Movement'},{id:'ending',label:'📦 Ending Balance'}].map(st=>
              <button key={st.id} onClick={()=>setSubTab(st.id)} style={{padding:'6px 14px',fontSize:11,fontWeight:subTab===st.id?600:400,
                background:subTab===st.id?'rgba(59,130,246,0.12)':'transparent',border:subTab===st.id?'1px solid rgba(59,130,246,0.25)':'1px solid transparent',
                borderRadius:6,color:subTab===st.id?'#60a5fa':'#94a3b8',cursor:'pointer',fontFamily:'inherit'}}>{st.label}</button>)}
            <div style={{flex:1}}/>
            <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="🔍 ค้นหา SKU..." style={{background:'rgba(15,23,42,0.6)',border:'1px solid rgba(148,163,184,0.15)',borderRadius:6,padding:'4px 10px',color:'#e2e8f0',fontSize:11,width:200,outline:'none',fontFamily:'inherit'}}/>
          </div>

          {/* COGS Table */}
          {subTab==='cogs'&&<div style={{background:'rgba(30,41,59,0.6)',borderRadius:12,border:'1px solid rgba(148,163,184,0.1)',marginBottom:16,overflow:'hidden'}}>
            <div style={{maxHeight:400,overflowY:'auto',overflowX:'auto'}}>
              <table style={{width:'100%',borderCollapse:'collapse',fontSize:11,minWidth:1100}}>
                <thead><tr style={{position:'sticky',top:0,background:'#1e293b',zIndex:1}}>
                  {['วันที่','บิลขาย','รหัส','ชื่อสินค้า','จน.','ราคาขาย','ยอดขาย','COGS','กำไร','🎁','Layers','📌 ตัดจากล็อต'].map((h,i)=>
                    <th key={i} style={{padding:'6px 6px',color:'#94a3b8',fontWeight:500,textAlign:i>=4&&i<9?'right':'left',borderBottom:'2px solid #334155',whiteSpace:'nowrap',fontSize:10}}>{h}</th>)}
                </tr></thead>
                <tbody>{res.cogs.filter(c=>!search||c.sku.toLowerCase().includes(search.toLowerCase())||c.name.toLowerCase().includes(search.toLowerCase())).slice(0,300).map((c,i)=>
                  <tr key={i} style={{borderBottom:'1px solid rgba(148,163,184,0.04)',background:c.isFreebie?'rgba(251,191,36,0.04)':'transparent'}}>
                    <td style={{padding:'4px 6px',whiteSpace:'nowrap',color:'#94a3b8',fontSize:10}}>{c.date}</td>
                    <td style={{padding:'4px 6px',fontFamily:'JetBrains Mono',fontSize:9,color:'#cbd5e1'}}>{c.doc}</td>
                    <td style={{padding:'4px 6px',fontFamily:'JetBrains Mono',fontSize:9,color:'#60a5fa'}}>{c.sku}</td>
                    <td style={{padding:'4px 6px',color:'#e2e8f0',maxWidth:150,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{c.name}</td>
                    <td style={{padding:'4px 6px',textAlign:'right'}}>{c.qtySold}</td>
                    <td style={{padding:'4px 6px',textAlign:'right',color:c.isFreebie?'#fbbf24':'#94a3b8'}}>{c.isFreebie?'0 (แถม)':fmt(c.sellPrice)}</td>
                    <td style={{padding:'4px 6px',textAlign:'right'}}>{fmt(c.sellTotal)}</td>
                    <td style={{padding:'4px 6px',textAlign:'right',color:'#fbbf24',fontWeight:600}}>{fmt(c.cogs)}</td>
                    <td style={{padding:'4px 6px',textAlign:'right',color:c.gp>=0?'#10b981':'#ef4444',fontWeight:600}}>{fmt(c.gp)}</td>
                    <td style={{padding:'4px 6px',textAlign:'center'}}>{c.isFreebie&&<span style={{fontSize:8,padding:'1px 4px',borderRadius:3,background:'rgba(251,191,36,0.15)',color:'#fbbf24'}}>🎁</span>}</td>
                    <td style={{padding:'4px 6px',textAlign:'center',color:'#94a3b8',fontSize:10}}>{c.fifoLayers}</td>
                    <td style={{padding:'4px 6px',fontSize:9}}>{c.allocs.map((a,j)=>
                      <span key={j} style={{display:'inline-block',background:'rgba(59,130,246,0.1)',borderRadius:3,padding:'1px 3px',margin:'1px 1px',border:'1px solid rgba(59,130,246,0.15)',color:'#93c5fd',fontSize:8}}>
                        {String(a.lotDoc??'').substring(0,12)} ×{a.qty} @{fmt(a.lotCost,0)}
                      </span>)}{c.shortage>0&&<span style={{color:'#ef4444',fontWeight:700}}> ❌-{c.shortage}</span>}
                    </td>
                  </tr>)}</tbody>
              </table>
            </div>
          </div>}

          {/* Stock Movement — Grouped by SKU */}
          {subTab==='movement'&&<div style={{background:'rgba(30,41,59,0.6)',borderRadius:12,border:'1px solid rgba(148,163,184,0.1)',marginBottom:16,overflow:'hidden'}}>
            <div style={{padding:'10px 14px',borderBottom:'1px solid rgba(148,163,184,0.06)',display:'flex',justifyContent:'space-between',alignItems:'center'}}>
              <div>
                <div style={{fontSize:12,color:'#f1f5f9',fontWeight:600}}>📋 Stock Movement / Stock Card — จัดกลุ่มตามรหัสสินค้า</div>
                <div style={{fontSize:10,color:'#64748b'}}>BF=ยอดยกมา, IN=ซื้อเข้า, OUT=ขายออก, ADJ±=ปรับปรุง | คงเหลือ = Running Balance ต่อ SKU</div>
              </div>
              <div style={{fontSize:11,color:'#64748b'}}>{Object.keys((() => { const g={}; res.movement.forEach(m=>{if(!g[m.sku])g[m.sku]=true;}); return g; })()).length} SKU | {res.movement.length} รายการ</div>
            </div>
            <div style={{maxHeight:500,overflowY:'auto',overflowX:'auto'}}>
              {(() => {
                // Group by SKU
                const grp = {};
                res.movement.forEach(m => { if (!grp[m.sku]) grp[m.sku] = { name: m.name, items: [] }; grp[m.sku].items.push(m); });
                const filteredSkus = Object.keys(grp).filter(sku => !search || sku.toLowerCase().includes(search.toLowerCase()) || grp[sku].name?.toLowerCase().includes(search.toLowerCase())).sort();
                const tc = {BF:'#a5b4fc',IN:'#6ee7b7',OUT:'#fca5a5','OUT(แถม)':'#fbbf24','ADJ+':'#93c5fd','ADJ-':'#f9a8d4'};
                const tl = {BF:'ยกมา',IN:'ซื้อเข้า',OUT:'ขายออก','OUT(แถม)':'ขายออก(แถม)','ADJ+':'ปรับเพิ่ม','ADJ-':'ปรับลด'};
                const pri = {'BF':0,'IN':1,'ADJ+':2,'OUT':3,'OUT(แถม)':3,'ADJ-':4};
                return filteredSkus.slice(0, 50).map(sku => {
                  const info = grp[sku];
                  const items = [...info.items].sort((a,b) => a.date.localeCompare(b.date) || (pri[a.type]||5)-(pri[b.type]||5));
                  let bal = 0;
                  const totalIn = items.reduce((s,m)=>s+m.qtyIn,0);
                  const totalOut = items.reduce((s,m)=>s+m.qtyOut,0);
                  return <div key={sku} style={{marginBottom:2}}>
                    {/* SKU Group Header */}
                    <div style={{padding:'7px 12px',background:'rgba(59,130,246,0.06)',borderBottom:'1px solid rgba(59,130,246,0.12)',display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                      <div style={{display:'flex',alignItems:'center',gap:8}}>
                        <span style={{fontFamily:'JetBrains Mono',fontSize:11,color:'#60a5fa',fontWeight:600}}>{sku}</span>
                        <span style={{fontSize:11,color:'#94a3b8'}}>— {info.name}</span>
                      </div>
                      <div style={{display:'flex',gap:12,fontSize:10,color:'#64748b'}}>
                        <span>เข้า: <span style={{color:'#10b981',fontWeight:600}}>{totalIn}</span></span>
                        <span>ออก: <span style={{color:'#ef4444',fontWeight:600}}>{totalOut}</span></span>
                        <span>คงเหลือ: <span style={{color:'#f1f5f9',fontWeight:700}}>{totalIn-totalOut}</span></span>
                        <span style={{color:'#475569'}}>({items.length} รายการ)</span>
                      </div>
                    </div>
                    {/* Movement rows for this SKU */}
                    <table style={{width:'100%',borderCollapse:'collapse',fontSize:10}}>
                      <thead><tr style={{background:'#1e293b'}}>
                        {['Item','วันที่เอกสาร','ประเภทบิล','ID เอกสาร','เลขที่บิล','จำนวนเข้า','จำนวนออก','คงเหลือ','รหัสสินค้า','จน.เงินต่อหน่วยก่อน VAT','รวมเงินก่อน VAT'].map((h,i)=>
                          <th key={i} style={{padding:'3px 6px',color:'#64748b',fontWeight:500,textAlign:i>=5&&i<=10?'right':'left',fontSize:9,borderBottom:'1px solid #334155',whiteSpace:'nowrap'}}>{h}</th>)}
                      </tr></thead>
                      <tbody>{items.map((m,i) => {
                        bal += m.qtyIn - m.qtyOut;
                        return <tr key={i} style={{borderBottom:'1px solid rgba(148,163,184,0.03)'}}>
                          <td style={{padding:'2px 6px',color:'#475569',fontSize:9,textAlign:'center'}}>{i+1}</td>
                          <td style={{padding:'2px 6px',color:'#94a3b8',whiteSpace:'nowrap'}}>{m.dateRaw||m.date}</td>
                          <td style={{padding:'2px 6px'}}><span style={{fontSize:9,padding:'1px 4px',borderRadius:3,background:`${tc[m.type]||'#94a3b8'}22`,color:tc[m.type]||'#94a3b8',fontWeight:600}}>{tl[m.type]||m.type}</span></td>
                          <td style={{padding:'2px 6px',fontFamily:'JetBrains Mono',fontSize:9,color:'#cbd5e1'}}>{m.doc}</td>
                          <td style={{padding:'2px 6px',fontFamily:'JetBrains Mono',fontSize:9,color:'#cbd5e1'}}>{m.lotRef||''}</td>
                          <td style={{padding:'2px 6px',textAlign:'right',color:'#10b981',fontWeight:m.qtyIn?600:400}}>{m.qtyIn||''}</td>
                          <td style={{padding:'2px 6px',textAlign:'right',color:'#ef4444',fontWeight:m.qtyOut?600:400}}>{m.qtyOut||''}</td>
                          <td style={{padding:'2px 6px',textAlign:'right',fontWeight:700,color:bal<0?'#ef4444':'#f1f5f9'}}>{bal}</td>
                          <td style={{padding:'2px 6px',fontFamily:'JetBrains Mono',fontSize:9,color:'#60a5fa'}}>{m.sku}</td>
                          <td style={{padding:'2px 6px',textAlign:'right',color:'#94a3b8'}}>{fmt(m.cost)}</td>
                          <td style={{padding:'2px 6px',textAlign:'right'}}>{fmt(m.value)}</td>
                        </tr>})}</tbody>
                    </table>
                  </div>;
                });
              })()}
              {!search && Object.keys((() => { const g={}; res.movement.forEach(m=>{g[m.sku]=true;}); return g; })()).length > 50 &&
                <div style={{padding:12,textAlign:'center',color:'#64748b',fontSize:11}}>⚠️ แสดง 50 SKU แรก — ใช้ช่องค้นหาเพื่อดู SKU ที่ต้องการ หรือ Export Excel เพื่อดูครบ</div>}
            </div>
          </div>}

          {/* Ending Balance */}
          {subTab==='ending'&&<div style={{background:'rgba(30,41,59,0.6)',borderRadius:12,border:'1px solid rgba(148,163,184,0.1)',overflow:'hidden'}}>
            <div style={{padding:'10px 14px',borderBottom:'1px solid rgba(148,163,184,0.06)'}}>
              <div style={{fontSize:12,color:'#f1f5f9',fontWeight:600}}>📦 สินค้าคงเหลือ (Ending Balance) — แยกรายล็อต</div>
              <div style={{fontSize:10,color:'#64748b'}}>แสดงว่าสินค้าที่เหลือแต่ละชิ้นมาจากล็อตไหน ซื้อเมื่อไหร่ ราคาเท่าไหร่ — สำหรับ Auditor พิสูจน์มูลค่า</div>
            </div>
            <div style={{maxHeight:350,overflowY:'auto'}}>
              <table style={{width:'100%',borderCollapse:'collapse',fontSize:11}}>
                <thead><tr style={{position:'sticky',top:0,background:'#1e293b',zIndex:1}}>
                  {['รหัสสินค้า','ชื่อสินค้า','ล็อต','เอกสารซื้อ','วันที่ล็อต','ที่มา','คงเหลือ','ต้นทุน/หน่วย','มูลค่ารวม'].map((h,i)=>
                    <th key={i} style={{padding:'6px 6px',color:'#94a3b8',fontWeight:500,textAlign:i>=6?'right':'left',borderBottom:'2px solid #334155',whiteSpace:'nowrap',fontSize:10}}>{h}</th>)}
                </tr></thead>
                <tbody>{Object.entries(res.eb).filter(([sku,info])=>!search||sku.toLowerCase().includes(search.toLowerCase())||info.name.toLowerCase().includes(search.toLowerCase()))
                  .flatMap(([sku,info])=>info.lots.map((l,i)=>
                    <tr key={`${sku}-${i}`} style={{borderBottom:'1px solid rgba(148,163,184,0.04)',background:i===0?'rgba(59,130,246,0.03)':'transparent'}}>
                      <td style={{padding:'4px 6px',fontFamily:'JetBrains Mono',fontSize:9,color:'#60a5fa'}}>{i===0?sku:''}</td>
                      <td style={{padding:'4px 6px',color:'#e2e8f0'}}>{i===0?info.name:''}</td>
                      <td style={{padding:'4px 6px',textAlign:'center',color:'#94a3b8'}}>{i+1}</td>
                      <td style={{padding:'4px 6px',fontFamily:'JetBrains Mono',fontSize:9,color:'#cbd5e1'}}>{l.doc}</td>
                      <td style={{padding:'4px 6px',color:'#94a3b8',fontSize:10}}>{l.date}</td>
                      <td style={{padding:'4px 6px'}}><span style={{fontSize:9,padding:'1px 5px',borderRadius:4,background:l.source==='ยอดยกมา'?'rgba(99,102,241,0.15)':l.source==='ปรับปรุง'?'rgba(245,158,11,0.15)':'rgba(16,185,129,0.15)',color:l.source==='ยอดยกมา'?'#a5b4fc':l.source==='ปรับปรุง'?'#fcd34d':'#6ee7b7'}}>{l.source}</span></td>
                      <td style={{padding:'4px 6px',textAlign:'right',fontWeight:600}}>{l.remaining}</td>
                      <td style={{padding:'4px 6px',textAlign:'right',color:'#fbbf24'}}>{fmt(l.cost)}</td>
                      <td style={{padding:'4px 6px',textAlign:'right',fontWeight:600}}>{fmt(l.value)}</td>
                    </tr>))}</tbody>
              </table>
            </div>
          </div>}
        </div>}

        {/* TAB 4: EXPORT */}
        {tab==='export'&&res&&<div style={{textAlign:'center',padding:'40px 20px'}}>
          <div style={{fontSize:56,marginBottom:12}}>📤</div>
          <h2 style={{fontSize:20,fontWeight:700,color:'#f1f5f9',marginBottom:6}}>Export รายงานสำหรับ Audit</h2>
          <p style={{fontSize:12,color:'#94a3b8',maxWidth:500,margin:'0 auto 24px'}}>ดาวน์โหลดไฟล์ Excel 6 sheets ครบทุกรายงาน พร้อมส่ง Auditor ได้ทันที</p>
          <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:10,maxWidth:780,margin:'0 auto 24px'}}>
            {[{s:'COGS Detail',d:'ทุกบิลขาย + COGS + ล็อตที่ตัด + Freebie Flag + FIFO Layers',i:'💰',n:res.cogs.length},
              {s:'Stock Movement',d:'Ledger เคลื่อนไหว IN/OUT/ADJ + Running Balance ต่อ SKU',i:'📋',n:res.movement.length},
              {s:'Ending Balance',d:'คงเหลือแยกล็อต + ต้นทุน + วันที่ + แหล่งที่มา',i:'📦',n:Object.values(res.eb).reduce((s,e)=>s+e.lots.length,0)},
              {s:'Summary',d:'สรุป BF→In→Out→End + กำไร + Freebie Policy',i:'📊',n:1},
              {s:'Stock Shortage',d:'สต็อกไม่พอตัด + สาเหตุที่เป็นไปได้',i:'⚠️',n:res.errors.length},
              {s:'Data Quality',d:'SKU ว่าง / Qty ≤ 0 / Cost = 0 / วันที่ผิด',i:'🔍',n:res.dq.length}
            ].map((x,i)=><div key={i} style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:12,border:'1px solid rgba(148,163,184,0.1)',textAlign:'left'}}>
              <div style={{display:'flex',justifyContent:'space-between',marginBottom:3}}><span style={{fontSize:12,fontWeight:600,color:'#f1f5f9'}}>{x.i} {x.s}</span><span style={{fontSize:10,color:'#64748b'}}>{x.n} แถว</span></div>
              <div style={{fontSize:10,color:'#94a3b8',lineHeight:1.4}}>{x.d}</div>
            </div>)}
          </div>
          <button onClick={handleExport} disabled={exporting} style={{padding:'16px 48px',fontSize:16,fontWeight:700,background:exporting?'#475569':'linear-gradient(135deg,#10b981,#059669)',border:'none',borderRadius:12,color:'#fff',cursor:exporting?'wait':'pointer',fontFamily:'inherit',boxShadow:'0 4px 24px rgba(16,185,129,0.3)'}}>
            {exporting?'⏳ กำลังสร้างไฟล์...':'⬇ ดาวน์โหลด FIFO_Report_'+yr+'_'+mo+'.xlsx'}
          </button>
        </div>}
        <div style={{height:60}}/>
      </div>
    </div>
  );
}

function Bd({l,v,c}){return<div style={{background:`${c}15`,border:`1px solid ${c}33`,borderRadius:8,padding:'4px 10px',textAlign:'center'}}><div style={{fontSize:9,color:'#64748b'}}>{l}</div><div style={{fontSize:13,fontWeight:700,color:c}}>{v}</div></div>}
function SC({l,q,v,c}){return<div style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:14,border:`1px solid ${c}22`}}><div style={{fontSize:11,color:'#94a3b8',marginBottom:4}}>{l}</div><div style={{fontSize:20,fontWeight:700,color:c}}>{fmt(v)}</div><div style={{fontSize:11,color:'#64748b'}}>{fmt(q,0)} ชิ้น</div></div>}
function ImpCard({t,cfg,d,v,drag,onFile,onDO,onDL,onPrev,sp}){const id=`f-${t}`;return(
  <div style={{background:'rgba(30,41,59,0.6)',borderRadius:12,border:drag?`2px dashed ${cfg.color}`:d?`1px solid ${cfg.color}44`:'1px solid rgba(148,163,184,0.1)',overflow:'hidden'}}>
    <div style={{padding:'10px 14px',display:'flex',justifyContent:'space-between',alignItems:'center',borderBottom:'1px solid rgba(148,163,184,0.06)'}}>
      <div style={{display:'flex',alignItems:'center',gap:8}}><span style={{fontSize:18}}>{cfg.icon}</span><div><div style={{fontSize:13,fontWeight:600,color:'#f1f5f9'}}>{cfg.label}</div><div style={{fontSize:10,color:'#64748b'}}>ฟิลด์: {cfg.fieldLabels.length} คอลัมน์</div></div></div>
      {d&&<span style={{fontSize:10,padding:'2px 8px',borderRadius:10,background:v?.status==='success'?'rgba(16,185,129,0.15)':v?.status==='warning'?'rgba(245,158,11,0.15)':'rgba(239,68,68,0.15)',color:v?.status==='success'?'#6ee7b7':v?.status==='warning'?'#fcd34d':'#fca5a5'}}>{v?.status==='success'?'✅ ผ่าน':v?.status==='warning'?'⚠️ คำเตือน':'❌ ปัญหา'}</span>}
    </div>
    {cfg.desc&&!d&&<div style={{padding:'4px 14px 0',fontSize:10,color:'#94a3b8',lineHeight:1.5}}>{cfg.desc}</div>}
    {cfg.hint&&!d&&<div style={{padding:'3px 14px 0',fontSize:10,color:'#fbbf24',lineHeight:1.5}}>{cfg.hint}</div>}
    <div onDragOver={e=>{e.preventDefault();onDO();}} onDragLeave={onDL} onDrop={e=>{e.preventDefault();onDL();const f=e.dataTransfer.files[0];if(f)onFile(f);}}
      onClick={()=>!d&&document.getElementById(id)?.click()} style={{padding:d?'8px 14px':'20px 14px',textAlign:'center',cursor:d?'default':'pointer',minHeight:d?'auto':70,display:'flex',flexDirection:'column',justifyContent:'center',alignItems:'center'}}>
      <input type="file" id={id} accept=".xlsx,.xls,.csv" onChange={e=>{const f=e.target.files[0];if(f)onFile(f);}} style={{display:'none'}}/>
      {d?<div style={{width:'100%'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:4}}>
          <span style={{fontSize:11,color:'#94a3b8'}}>📄 {d.fileName}</span>
          <div style={{display:'flex',gap:4}}>
            <button onClick={e=>{e.stopPropagation();onPrev();}} style={{fontSize:10,padding:'2px 7px',background:'rgba(59,130,246,0.1)',border:'1px solid rgba(59,130,246,0.2)',borderRadius:5,color:'#60a5fa',cursor:'pointer',fontFamily:'inherit'}}>{sp?'🔽 ซ่อน':'👁 ดู'}</button>
            <button onClick={e=>{e.stopPropagation();document.getElementById(id)?.click();}} style={{fontSize:10,padding:'2px 7px',background:'rgba(148,163,184,0.1)',border:'1px solid rgba(148,163,184,0.15)',borderRadius:5,color:'#94a3b8',cursor:'pointer',fontFamily:'inherit'}}>🔄</button>
          </div></div>
        <div style={{fontSize:11,color:'#64748b'}}>📊 {d.rowCount.toLocaleString()} แถว | 📋 {d.columns.length} คอลัมน์</div>
        {sp&&d.data.length>0&&<div style={{marginTop:6,overflowX:'auto',maxHeight:140,borderRadius:6,border:'1px solid rgba(148,163,184,0.1)'}}>
          <table style={{width:'100%',borderCollapse:'collapse',fontSize:10}}>
            <thead><tr>{d.columns.slice(0,6).map((c,i)=><th key={i} style={{padding:'3px 5px',background:'#1e293b',color:'#94a3b8',textAlign:'left',whiteSpace:'nowrap',position:'sticky',top:0}}>{String(c).substring(0,16)}</th>)}</tr></thead>
            <tbody>{d.data.slice(0,3).map((r,ri)=><tr key={ri}>{d.columns.slice(0,6).map((c,ci)=><td key={ci} style={{padding:'2px 5px',borderBottom:'1px solid rgba(148,163,184,0.05)',whiteSpace:'nowrap',color:'#cbd5e1',maxWidth:100,overflow:'hidden',textOverflow:'ellipsis'}}>{String(r[c]??'').substring(0,18)}</td>)}</tr>)}</tbody>
          </table></div>}
        {cfg.hint&&<div style={{fontSize:10,color:'#fbbf24',marginTop:3}}>{cfg.hint}</div>}
        {v?.warnings?.map((w,i)=><div key={i} style={{fontSize:10,color:'#fcd34d',marginTop:3}}>⚠️ {w}</div>)}
        {v?.errors?.map((e,i)=><div key={i} style={{fontSize:10,color:'#fca5a5',marginTop:3}}>❌ {e}</div>)}
      </div>:<><div style={{fontSize:28,opacity:0.3,marginBottom:2}}>📁</div><div style={{fontSize:11,color:'#94a3b8'}}>ลากไฟล์มาวาง หรือ คลิก</div><div style={{fontSize:10,color:'#475569'}}>.xlsx, .xls, .csv</div></>}
    </div>
  </div>)}